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
  FolderKanban,
  Activity,
  ChartPie,
  Search,
  X,
  Plus,
  Lock,
  FolderTree,
  ListChecks,
  ShieldExclamationPoint,
  TriangleExclamationPoint,
  Calendar,
  User,
  Users,
  FileText,
  Coins,
  ArrowUpDown,
  Check,
  ChevronRight,
  Building,
  ChevronDown,
  Pencil,
  Trash2,
  Layers,
  ClipboardCheck,
} from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { usePermissionStore } from '../../store/permissionStore';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import {
  fetchPortfolioMetrics,
  fetchProjectMetadata,
  fetchProjectTemplates,
  fetchProjects,
  createProjectApi,
  PortfolioMetricsData,
  ProjectItem,
  ProjectMetadataUser,
  ProjectTemplateItem,
} from '../../api/projectApi';
import {
  PortfolioOverviewCards,
  ProjectDeleteModal,
  ProjectTemplateModal,
} from '../../components/projects/ProjectPortfolioHeader';
import { WorkspaceProjectEditModal } from '../../components/projects/ProjectWorkspaceModalsAndPanels';
import { useAuthStore } from '../../store/authStore';
import { fetchCompanies, switchCompanyApi, CompanyItem } from '../../api/masterApi';

type CreateTab = 'basic' | 'finance' | 'notes_details';
type CreateDropdownKey = 'priority' | 'visibility' | 'owner' | 'sponsor' | 'currency' | null;

const PRIORITY_OPTIONS: { value: 'low' | 'medium' | 'high' | 'urgent'; label: string }[] = [
  { value: 'low', label: 'Low Priority' },
  { value: 'medium', label: 'Medium Priority' },
  { value: 'high', label: 'High Priority' },
  { value: 'urgent', label: 'Urgent' },
];

const VISIBILITY_OPTIONS: { value: 'public' | 'private'; label: string }[] = [
  { value: 'public', label: 'Public (All Org Users)' },
  { value: 'private', label: 'Private (Members Only)' },
];

const CURRENCY_OPTIONS: { value: string; label: string; symbol: string }[] = [
  { value: 'INR', label: 'INR (₹)', symbol: '₹' },
  { value: 'USD', label: 'USD ($)', symbol: '$' },
  { value: 'EUR', label: 'EUR (€)', symbol: '€' },
  { value: 'GBP', label: 'GBP (£)', symbol: '£' },
  { value: 'CAD', label: 'CAD ($)', symbol: '$' },
  { value: 'AUD', label: 'AUD ($)', symbol: '$' },
];

type SortBy = 'none' | 'status' | 'priority';

const SORT_OPTIONS: { key: SortBy; label: string }[] = [
  { key: 'none', label: 'Default' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
];

const getStatusStyle = (status?: string) => {
  switch (status?.toLowerCase()) {
    case 'active':
      return { bg: '#ECFDF5', text: '#15803D', border: '#BBF7D0', label: 'Active' };
    case 'completed':
      return { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE', label: 'Completed' };
    case 'planning':
      return { bg: '#FFFBEB', text: '#B45309', border: '#FDE68A', label: 'Planning' };
    case 'on_hold':
      return { bg: '#FAF5FF', text: '#7E22CE', border: '#E9D5FF', label: 'On Hold' };
    case 'archived':
      return { bg: '#F1F5F9', text: '#64748B', border: '#E2E8F0', label: 'Archived' };
    default:
      return { bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0', label: status || 'Unknown' };
  }
};

const getPriorityStyle = (priority?: string) => {
  switch (priority?.toLowerCase()) {
    case 'urgent':
      return { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA', label: 'Urgent' };
    case 'high':
      return { bg: '#FFFBEB', text: '#B45309', border: '#FDE68A', label: 'High' };
    case 'medium':
      return { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE', label: 'Medium' };
    case 'low':
      return { bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0', label: 'Low' };
    default:
      return { bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0', label: priority || 'Medium' };
  }
};

const formatDate = (dateStr?: string): string => {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString();
  } catch {
    return dateStr;
  }
};

export const ProjectsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { activeCompanyId, activeCompany, user, switchCompany: storeSwitchCompany } = useAuthStore();
  const { hasPermission, isAdmin } = usePermissionStore();

  const canReadProjects = hasPermission('projects', 'read');

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [portfolioMetrics, setPortfolioMetrics] = useState<PortfolioMetricsData | null>(null);
  const [templates, setTemplates] = useState<ProjectTemplateItem[]>([]);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<ProjectItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('none');
  const [isSortModalOpen, setIsSortModalOpen] = useState(false);

  // Active Workspace / Company Selection State
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(
    activeCompanyId || user?.company_id || 1
  );

  // Detail Modal
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);

  // Create Project Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createTab, setCreateTab] = useState<CreateTab>('basic');
  const [openCreateDropdown, setOpenCreateDropdown] = useState<CreateDropdownKey>(null);
  const [metadataUsers, setMetadataUsers] = useState<ProjectMetadataUser[]>([]);

  // Edit Project Modal State
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);

  // Sync currentCompanyId when activeCompanyId changes externally
  useEffect(() => {
    if (activeCompanyId && activeCompanyId !== currentCompanyId) {
      setCurrentCompanyId(activeCompanyId);
    }
  }, [activeCompanyId]);

  const currentCompanyObj = useMemo(() => {
    return (
      companies.find((c) => c.id === currentCompanyId) ||
      user?.companies?.find((c) => c.id === currentCompanyId) ||
      activeCompany ||
      null
    );
  }, [companies, currentCompanyId, user?.companies, activeCompany]);

  useEffect(() => {
    if (route.params?.openCreate) {
      setCreateModalOpen(true);
      navigation.setParams({ openCreate: undefined });
    }
  }, [route.params?.openCreate, navigation]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [ownerId, setOwnerId] = useState<number | null>(null);
  const [sponsorId, setSponsorId] = useState<number | null>(null);
  const [currency, setCurrency] = useState<string>('INR');
  const [estimatedBudget, setEstimatedBudget] = useState('');
  const [approvedBudget, setApprovedBudget] = useState('');
  const [isBudgetApproved, setIsBudgetApproved] = useState(false);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [notes, setNotes] = useState('');
  const [keyDeliverables, setKeyDeliverables] = useState('');
  const [risksConstraints, setRisksConstraints] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (targetCompanyId?: number) => {
    const compId = targetCompanyId || currentCompanyId || activeCompanyId || user?.company_id || 1;
    try {
      setLoading(true);
      const [projectsRes, portfolioRes, compRes, metaRes, tplRes] = await Promise.all([
        fetchProjects(undefined, compId).catch(() => null),
        fetchPortfolioMetrics(compId).catch(() => null),
        fetchCompanies().catch(() => null),
        fetchProjectMetadata(compId).catch(() => null),
        fetchProjectTemplates(compId).catch(() => null),
      ]);

      if (portfolioRes?.success && portfolioRes.data) {
        setPortfolioMetrics(portfolioRes.data);
      } else {
        setPortfolioMetrics(null);
      }

      if (tplRes?.success && Array.isArray(tplRes.data)) {
        setTemplates(tplRes.data);
      }

      if (metaRes?.success && Array.isArray(metaRes.data?.users)) {
        setMetadataUsers(metaRes.data.users);
      } else {
        setMetadataUsers([]);
      }

      if (compRes?.success && Array.isArray((compRes as any).companies)) {
        setCompanies((compRes as any).companies);
      } else if (compRes?.success && Array.isArray((compRes as any).data)) {
        setCompanies((compRes as any).data);
      } else if (Array.isArray(compRes)) {
        setCompanies(compRes as any);
      }

      let rawList: ProjectItem[] = [];
      if (projectsRes && projectsRes.success) {
        rawList = Array.isArray(projectsRes.data)
          ? projectsRes.data
          : (projectsRes as unknown as { projects?: ProjectItem[] }).projects || [];
      }

      // Intelligent fallback: if current company has 0 projects and compId !== 1, check company 1
      if (rawList.length === 0 && compId !== 1) {
        const fallbackRes = await fetchProjects(undefined, 1).catch(() => null);
        if (fallbackRes && fallbackRes.success) {
          const fbList = Array.isArray(fallbackRes.data)
            ? fallbackRes.data
            : (fallbackRes as unknown as { projects?: ProjectItem[] }).projects || [];
          if (fbList.length > 0) {
            setCurrentCompanyId(1);
            await storeSwitchCompany(1).catch(() => null);
            setProjects(fbList);
            return;
          }
        }
      }

      setProjects(rawList);
    } catch (err) {
      console.error('Failed to load project portfolio:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentCompanyId, activeCompanyId, user?.company_id, storeSwitchCompany]);

  useEffect(() => {
    loadData(currentCompanyId);
  }, [loadData, currentCompanyId]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData(currentCompanyId);
  };

  const handleSelectCompany = async (comp: CompanyItem) => {
    try {
      setCurrentCompanyId(comp.id);
      setIsCompanyModalOpen(false);
      await switchCompanyApi(comp.id).catch(() => null);
      await storeSwitchCompany(comp.id).catch(() => null);
      loadData(comp.id);
    } catch (err) {
      console.error('Failed to switch workspace in projects:', err);
    }
  };

  // Auto-generate project code suggestion when typing name
  const handleNameChange = (val: string) => {
    setName(val);
    if (!code || code.startsWith('PRJ-')) {
      const clean = val.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
      if (clean) {
        setCode(`PRJ-${clean}`);
      }
    }
  };

  const resetCreateForm = () => {
    setCreateTab('basic');
    setOpenCreateDropdown(null);
    setName('');
    setCode('');
    setDescription('');
    setPriority('medium');
    setVisibility('public');
    setOwnerId(null);
    setSponsorId(null);
    setCurrency('INR');
    setEstimatedBudget('');
    setApprovedBudget('');
    setIsBudgetApproved(false);
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate('');
    setSelectedMemberIds([]);
    setMemberSearch('');
    setNotes('');
    setKeyDeliverables('');
    setRisksConstraints('');
  };

  const toggleCreateMember = (uid: number) => {
    setSelectedMemberIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const filteredCreateMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return metadataUsers;
    return metadataUsers.filter(
      (u) =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
    );
  }, [metadataUsers, memberSearch]);

  // Handle Create Project
  const handleCreateProject = async () => {
    if (!name.trim()) {
      setCreateTab('basic');
      Alert.alert('Required Field', 'Project name is required.');
      return;
    }

    try {
      setSubmitting(true);
      const est = Number(estimatedBudget) || 0;
      const app = isBudgetApproved
        ? Number(approvedBudget) || est
        : Number(approvedBudget) || 0;

      const noteSections: string[] = [];
      if (notes.trim()) noteSections.push(notes.trim());
      if (keyDeliverables.trim()) {
        noteSections.push(`Key Deliverables:\n${keyDeliverables.trim()}`);
      }
      if (risksConstraints.trim()) {
        noteSections.push(`Risks & Constraints:\n${risksConstraints.trim()}`);
      }
      const combinedNotes = noteSections.join('\n\n') || undefined;

      const res = await createProjectApi(
        {
          name: name.trim(),
          code: code.trim() || undefined,
          description: description.trim() || undefined,
          notes: combinedNotes,
          priority,
          visibility,
          owner_id: ownerId,
          sponsor_id: sponsorId,
          start_date: startDate.trim() || null,
          end_date: endDate.trim() || null,
          currency,
          estimated_budget: est,
          approved_budget: app,
          is_budget_approved: isBudgetApproved,
          members: selectedMemberIds,
        },
        currentCompanyId
      );

      if (res.success) {
        Alert.alert('Success', 'Project created successfully!');
        setCreateModalOpen(false);
        resetCreateForm();
        loadData(currentCompanyId);
      } else {
        Alert.alert('Error', res.message || 'Failed to create project.');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to create project.';
      Alert.alert('Error', message);
    } finally {
      setSubmitting(false);
    }
  };

  // Open Edit Modal with Project Data
  const handleOpenEditModal = (p: ProjectItem) => {
    setEditingProject(p);
    setEditModalOpen(true);
  };

  // Filtered & Sorted Projects
  const filteredProjects = useMemo(() => {
    let list = [...projects];

    // Search query
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (p) =>
          (p.name && p.name.toLowerCase().includes(q)) ||
          (p.code && p.code.toLowerCase().includes(q)) ||
          (p.description && p.description.toLowerCase().includes(q)) ||
          (p.owner_name && p.owner_name.toLowerCase().includes(q))
      );
    }

    // Sorting
    if (sortBy === 'status') {
      const statusOrder: Record<string, number> = {
        active: 0,
        planning: 1,
        on_hold: 2,
        completed: 3,
        archived: 4,
      };
      list.sort((a, b) => (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99));
    } else if (sortBy === 'priority') {
      const priorityOrder: Record<string, number> = {
        urgent: 0,
        high: 1,
        medium: 2,
        low: 3,
      };
      list.sort((a, b) => (priorityOrder[a.priority] ?? 99) - (priorityOrder[b.priority] ?? 99));
    }

    return list;
  }, [projects, search, sortBy]);

  // Render Project Card
  const renderProjectCard = ({ item }: { item: ProjectItem }) => {
    const progress = Math.min(Math.max(Number(item.progress_percentage) || 0, 0), 100);
    const approved = Number(item.approved_budget) || 0;
    const actual = Number(item.actual_cost) || 0;
    const currency = item.currency || '$';
    const isOverBudget = approved > 0 && actual > approved;
    const statusCfg = getStatusStyle(item.status);
    const priorityCfg = getPriorityStyle(item.priority);

    // Progress bar fill color
    const progressColor = progress >= 80 ? '#10B981' : progress >= 40 ? '#2878C7' : '#F59E0B';

    const handleOpenProject = () => {
      navigation.navigate('ProjectDetailScreen', {
        projectId: item.id,
        projectName: item.name,
      });
    };

    return (
      <TouchableOpacity
        style={styles.projectCard}
        activeOpacity={0.8}
        onPress={handleOpenProject}
      >
        {/* Top Header Row */}
        <View style={styles.cardHeaderRow}>
          <View style={styles.codeGroup}>
            <View style={styles.codeBadge}>
              <Text style={styles.codeText}>{item.code || `PRJ-${item.id}`}</Text>
            </View>
            {item.visibility === 'private' && (
              <View style={styles.privateBadge}>
                <Lock size={12} color="#64748B" />
              </View>
            )}
            {Boolean(item.subprojects_count && item.subprojects_count > 0) && (
              <View style={styles.subprojectBadge}>
                <FolderTree size={11} color="#2563EB" />
                <Text style={styles.subprojectText}>{item.subprojects_count}</Text>
              </View>
            )}
          </View>

          <View style={styles.badgesGroup}>
            <View
              style={[
                styles.badge,
                { backgroundColor: priorityCfg.bg, borderColor: priorityCfg.border },
              ]}
            >
              <Text style={[styles.badgeText, { color: priorityCfg.text }]}>
                {priorityCfg.label}
              </Text>
            </View>
            <View
              style={[
                styles.badge,
                { backgroundColor: statusCfg.bg, borderColor: statusCfg.border },
              ]}
            >
              <Text style={[styles.badgeText, { color: statusCfg.text }]}>
                {statusCfg.label}
              </Text>
            </View>
          </View>
        </View>

        {/* Project Title */}
        <Text style={styles.projectTitle} numberOfLines={1}>
          {item.name}
        </Text>

        {item.parent_project_name ? (
          <Text style={{ fontSize: 11, color: '#2878C7', fontWeight: '600', marginBottom: 4 }} numberOfLines={1}>
            Sub-project of: {item.parent_project_name}{item.parent_project_code ? ` (${item.parent_project_code})` : ''}
          </Text>
        ) : null}

        {/* Project Description */}
        <Text style={styles.projectDescription} numberOfLines={2}>
          {item.description || 'No description provided.'}
        </Text>

        {/* Project Timeline Date */}
        <View style={styles.timelineRow}>
          <View style={styles.timelineIconBox}>
            <Calendar size={13} color="#2878C7" />
          </View>
          <View style={styles.timelineTextCol}>
            <Text style={styles.timelineLabel}>Project Timeline</Text>
            <Text style={styles.timelineValue}>
              {formatDate(item.start_date)} → {formatDate(item.end_date)}
            </Text>
          </View>
        </View>

        {/* Progress Bar */}
        <View style={styles.progressContainer}>
          <View style={styles.progressLabelRow}>
            <Text style={styles.progressLabel}>Progress</Text>
            <Text style={styles.progressValue}>{progress}%</Text>
          </View>
          <View style={styles.progressBarTrack}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${progress}%`, backgroundColor: progressColor },
              ]}
            />
          </View>
        </View>

        {/* Budget Gauge (if approved budget exists) */}
        {approved > 0 && (
          <View style={styles.budgetGauge}>
            <View style={styles.budgetRow}>
              <Text style={styles.budgetLabel}>Budget Spent:</Text>
              <Text style={[styles.budgetValue, isOverBudget && styles.overBudgetText]}>
                {currency} {actual.toLocaleString()} / {currency} {approved.toLocaleString()}
              </Text>
            </View>
            {isOverBudget && (
              <View style={styles.overBudgetAlert}>
                <TriangleExclamationPoint size={12} color="#EF4444" />
                <Text style={styles.overBudgetAlertText}>Over approved budget</Text>
              </View>
            )}
          </View>
        )}

        {/* Card Footer: Lead, Tasks, and Risks */}
        <View style={styles.cardFooter}>
          {/* Owner info */}
          <View style={styles.ownerInfo}>
            <View style={styles.ownerAvatar}>
              <Text style={styles.ownerInitial}>
                {item.owner_name ? item.owner_name[0].toUpperCase() : 'U'}
              </Text>
            </View>
            <Text style={styles.ownerName} numberOfLines={1}>
              {item.owner_name || 'Unassigned'}
            </Text>
          </View>

          {/* Micro metrics */}
          <View style={styles.metricsGroup}>
            <View style={styles.metricItem}>
              <ListChecks size={13} color="#64748B" />
              <Text style={styles.metricText}>
                {item.completed_tasks_count || 0}/{item.tasks_count || 0}
              </Text>
            </View>
            {Boolean(item.open_risks_count && item.open_risks_count > 0) && (
              <View style={styles.riskBadge}>
                <ShieldExclamationPoint size={12} color="#D97706" />
                <Text style={styles.riskText}>{item.open_risks_count}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Card Actions Row: Edit, Delete (Admin/Owner) & View More */}
        <View style={styles.cardActionsRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              style={styles.cardEditBtn}
              onPress={() => handleOpenEditModal(item)}
              activeOpacity={0.8}
              accessibilityLabel="Edit Project"
            >
              <Pencil size={13} color="#2878C7" strokeWidth={2.2} />
              <Text style={styles.cardEditBtnText}>Edit</Text>
            </TouchableOpacity>
            {(isAdmin ||
              Number(item.owner_id) === Number(user?.id) ||
              Number(item.sponsor_id) === Number(user?.id)) ? (
              <TouchableOpacity
                style={[styles.cardEditBtn, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                onPress={() => setProjectToDelete(item)}
                activeOpacity={0.8}
                accessibilityLabel="Delete Project"
              >
                <Trash2 size={13} color="#DC2626" strokeWidth={2.2} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            style={styles.viewMoreBtn}
            onPress={handleOpenProject}
            activeOpacity={0.8}
          >
            <Text style={styles.viewMoreText}>View More</Text>
            <ChevronRight size={14} color="#17365D" strokeWidth={2.5} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  if (!canReadProjects) {
    return (
      <NoPermissionView
        moduleName="Projects & Portfolio"
        headerTitle="Projects"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper
      dark={false}
      edges={['right', 'bottom', 'left']}
      statusBarStyle="light-content"
    >
      {/* Curved Reusable AppHeader with Title "Project Management" */}
      <AppHeader
        title="Project Management"
        showBack={navigation.canGoBack()}
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          <TouchableOpacity
            style={styles.headerAddBtn}
            onPress={() => setCreateModalOpen(true)}
            activeOpacity={0.8}
            accessibilityLabel="Create Project"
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
          <Text style={styles.workspaceBannerText}>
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

      <View style={styles.container}>
        {/* Top Controls: Search Bar and Filter/Sort Row */}
        <View style={styles.searchSection}>
          <View style={styles.searchBar}>
            <Search size={16} color="#94A3B8" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search project name or code..."
              placeholderTextColor="#94A3B8"
              value={search}
              onChangeText={setSearch}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={styles.hitSlop10}>
                <X size={16} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[styles.sortButton, sortBy !== 'none' && styles.sortButtonActive]}
            onPress={() => setIsSortModalOpen(true)}
            activeOpacity={0.7}
          >
            <ArrowUpDown size={14} color={sortBy !== 'none' ? '#2878C7' : '#64748B'} />
            <Text style={[styles.sortButtonText, sortBy !== 'none' && styles.sortButtonTextActive]}>
              {sortBy === 'none'
                ? 'Sort'
                : sortBy === 'status'
                ? 'Status'
                : 'Priority'}
            </Text>
          </TouchableOpacity>

          {templates.length > 0 ? (
            <TouchableOpacity
              style={styles.sortButton}
              onPress={() => setTemplateModalOpen(true)}
              activeOpacity={0.7}
            >
              <Layers size={14} color="#17365D" />
              <Text style={styles.sortButtonText}>Template</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Main Content List */}
        {loading ? (
          <View style={styles.centerLoading}>
            <ActivityIndicator size="large" color="#17365D" />
            <Text style={styles.loadingText}>Loading project portfolio...</Text>
          </View>
        ) : (
          <FlatList
            data={filteredProjects}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderProjectCard}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={true}
            ListHeaderComponent={
              <PortfolioOverviewCards
                metrics={portfolioMetrics}
                onPressMilestone={(m) =>
                  navigation.navigate('ProjectDetailScreen', {
                    projectId: m.project_id,
                    projectName: m.project_name,
                    initialTab: 'milestones_risks',
                  })
                }
              />
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={['#17365D']}
                tintColor="#17365D"
              />
            }
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <View style={styles.emptyIconWrap}>
                  <FolderKanban size={36} color="#94A3B8" />
                </View>
                <Text style={styles.emptyTitle}>No Projects Found</Text>
                <Text style={styles.emptySubtitle}>
                  {search
                    ? 'No initiatives matched your current search.'
                    : "Launch your organization's first initiative with dedicated phases, budget tracking, and milestones."}
                </Text>
                <TouchableOpacity
                  style={styles.emptyActionBtn}
                  onPress={() => setCreateModalOpen(true)}
                  activeOpacity={0.8}
                >
                  <Plus size={16} color="#FFFFFF" strokeWidth={2.2} />
                  <Text style={styles.emptyActionText}>Create First Project</Text>
                </TouchableOpacity>
              </View>
            }
          />
        )}
      </View>

      {/* Sort Selection Modal */}
      <Modal
        visible={isSortModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSortModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsSortModalOpen(false)}
        >
          <View style={styles.sortModalSheet}>
            <View style={styles.sortModalHeader}>
              <Text style={styles.sortModalTitle}>View By / Sort</Text>
              <TouchableOpacity onPress={() => setIsSortModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {SORT_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.sortOptionRow,
                  sortBy === opt.key && styles.sortOptionRowSelected,
                ]}
                onPress={() => {
                  setSortBy(opt.key);
                  setIsSortModalOpen(false);
                }}
              >
                <Text
                  style={[
                    styles.sortOptionText,
                    sortBy === opt.key && styles.sortOptionTextSelected,
                  ]}
                >
                  {opt.label}
                </Text>
                {sortBy === opt.key && <Check size={16} color="#2878C7" />}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Project Details Modal */}
      <Modal
        visible={!!selectedProject}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedProject(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.detailModalSheet}>
            <View style={styles.detailModalHeader}>
              <View style={styles.detailCodeGroup}>
                <View style={styles.codeBadge}>
                  <Text style={styles.codeText}>{selectedProject?.code}</Text>
                </View>
                <Text style={styles.detailModalTitle} numberOfLines={1}>
                  {selectedProject?.name}
                </Text>
              </View>
              <View style={styles.detailHeaderActions}>
                <TouchableOpacity
                  style={styles.detailEditHeaderBtn}
                  onPress={() => {
                    const prj = selectedProject;
                    setSelectedProject(null);
                    if (prj) handleOpenEditModal(prj);
                  }}
                  activeOpacity={0.8}
                >
                  <Pencil size={13} color="#2878C7" strokeWidth={2.2} />
                  <Text style={styles.detailEditHeaderText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.modalCloseBtn}
                  onPress={() => setSelectedProject(null)}
                >
                  <X size={20} color="#64748B" />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView
              style={styles.detailModalScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.detailModalContent}
            >
              {/* Badges Row */}
              <View style={styles.detailBadgesRow}>
                {selectedProject && (
                  <>
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: getPriorityStyle(selectedProject.priority).bg,
                          borderColor: getPriorityStyle(selectedProject.priority).border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: getPriorityStyle(selectedProject.priority).text },
                        ]}
                      >
                        Priority: {getPriorityStyle(selectedProject.priority).label}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor: getStatusStyle(selectedProject.status).bg,
                          borderColor: getStatusStyle(selectedProject.status).border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: getStatusStyle(selectedProject.status).text },
                        ]}
                      >
                        Status: {getStatusStyle(selectedProject.status).label}
                      </Text>
                    </View>
                  </>
                )}
              </View>

              {/* Description */}
              <Text style={styles.detailSectionTitle}>Description</Text>
              <Text style={styles.detailDescription}>
                {selectedProject?.description || 'No description provided.'}
              </Text>

              {/* Timeline & Progress */}
              <Text style={styles.detailSectionTitle}>Timeline & Progress</Text>
              <View style={styles.detailInfoBox}>
                <View style={styles.detailInfoRow}>
                  <Calendar size={14} color="#64748B" />
                  <Text style={styles.detailInfoLabel}>Start Date:</Text>
                  <Text style={styles.detailInfoValue}>
                    {formatDate(selectedProject?.start_date)}
                  </Text>
                </View>
                <View style={styles.detailInfoRow}>
                  <Calendar size={14} color="#64748B" />
                  <Text style={styles.detailInfoLabel}>Target Date:</Text>
                  <Text style={styles.detailInfoValue}>
                    {formatDate(selectedProject?.end_date)}
                  </Text>
                </View>
                <View style={styles.detailInfoRow}>
                  <Activity size={14} color="#64748B" />
                  <Text style={styles.detailInfoLabel}>Progress:</Text>
                  <Text style={styles.detailInfoValue}>
                    {selectedProject?.progress_percentage || 0}%
                  </Text>
                </View>
              </View>

              {/* Financials */}
              <Text style={styles.detailSectionTitle}>Financials</Text>
              <View style={styles.detailInfoBox}>
                <View style={styles.detailInfoRow}>
                  <ChartPie size={14} color="#64748B" />
                  <Text style={styles.detailInfoLabel}>Approved Budget:</Text>
                  <Text style={styles.detailInfoValue}>
                    ${Number(selectedProject?.approved_budget || 0).toLocaleString()}
                  </Text>
                </View>
                <View style={styles.detailInfoRow}>
                  <ChartPie size={14} color="#64748B" />
                  <Text style={styles.detailInfoLabel}>Actual Cost:</Text>
                  <Text style={styles.detailInfoValue}>
                    ${Number(selectedProject?.actual_cost || 0).toLocaleString()}
                  </Text>
                </View>
              </View>

              {/* Project Lead */}
              <Text style={styles.detailSectionTitle}>Project Lead</Text>
              <View style={styles.detailInfoBox}>
                <View style={styles.detailInfoRow}>
                  <User size={14} color="#64748B" />
                  <Text style={styles.detailInfoLabel}>Lead:</Text>
                  <Text style={styles.detailInfoValue}>
                    {selectedProject?.owner_name || 'Unassigned'}
                  </Text>
                </View>
                {selectedProject?.owner_email && (
                  <View style={styles.detailInfoRow}>
                    <User size={14} color="#64748B" />
                    <Text style={styles.detailInfoLabel}>Email:</Text>
                    <Text style={styles.detailInfoValue}>
                      {selectedProject.owner_email}
                    </Text>
                  </View>
                )}
                {selectedProject?.sponsor_name && (
                  <View style={styles.detailInfoRow}>
                    <User size={14} color="#64748B" />
                    <Text style={styles.detailInfoLabel}>Sponsor:</Text>
                    <Text style={styles.detailInfoValue}>
                      {selectedProject.sponsor_name}
                    </Text>
                  </View>
                )}
              </View>

              {/* Metrics */}
              <Text style={styles.detailSectionTitle}>Tasks & Risks</Text>
              <View style={styles.detailMetricsGrid}>
                <View style={styles.detailMetricCard}>
                  <Text style={styles.detailMetricNum}>
                    {selectedProject?.tasks_count || 0}
                  </Text>
                  <Text style={styles.detailMetricLabel}>Total Tasks</Text>
                </View>
                <View style={styles.detailMetricCard}>
                  <Text style={styles.detailMetricNum}>
                    {selectedProject?.completed_tasks_count || 0}
                  </Text>
                  <Text style={styles.detailMetricLabel}>Completed</Text>
                </View>
                <View style={styles.detailMetricCard}>
                  <Text style={styles.detailMetricNum}>
                    {selectedProject?.open_risks_count || 0}
                  </Text>
                  <Text style={styles.detailMetricLabel}>Open Risks</Text>
                </View>
                <View style={styles.detailMetricCard}>
                  <Text style={styles.detailMetricNum}>
                    {selectedProject?.subprojects_count || 0}
                  </Text>
                  <Text style={styles.detailMetricLabel}>Sub-projects</Text>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Create Project Modal */}
      <Modal
        visible={createModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setOpenCreateDropdown(null);
          setCreateModalOpen(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.createModalSheet}>
            <View style={styles.createModalHeader}>
              <View style={styles.createHeaderIconWrap}>
                <FolderKanban size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.createModalTitle}>Create New Project</Text>
                <Text style={styles.createModalSubtitle}>
                  Define scope, governance, budget & team
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => {
                  setOpenCreateDropdown(null);
                  setCreateModalOpen(false);
                }}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* 3-Tab Step Strip */}
            <View style={styles.createTabBar}>
              {(
                [
                  { key: 'basic', label: '1. Basic Info' },
                  { key: 'finance', label: '2. Governance' },
                  { key: 'notes_details', label: '3. Details' },
                ] as { key: CreateTab; label: string }[]
              ).map((tab) => {
                const isActive = createTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.createTabItem, isActive && styles.createTabItemActive]}
                    onPress={() => {
                      setOpenCreateDropdown(null);
                      setCreateTab(tab.key);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.createTabText,
                        isActive && styles.createTabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView
              style={[styles.createModalScroll, { flexShrink: 1 }]}
              contentContainerStyle={[styles.createModalScrollContent, { paddingBottom: 24 }]}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {createTab === 'basic' && (
                <>
                  {/* Project Name */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>
                      Project Name <Text style={styles.requiredAsterisk}>*</Text>
                    </Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="e.g. NextGen Web Portal"
                      placeholderTextColor="#94A3B8"
                      value={name}
                      onChangeText={handleNameChange}
                    />
                  </View>

                  {/* Project Code */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Project Code</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="e.g. PRJ-NEXT"
                      placeholderTextColor="#94A3B8"
                      value={code}
                      onChangeText={setCode}
                      autoCapitalize="characters"
                    />
                  </View>

                  {/* Description */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Description</Text>
                    <TextInput
                      style={[styles.formInput, styles.formTextarea]}
                      placeholder="Project goals, deliverable scope, and objectives..."
                      placeholderTextColor="#94A3B8"
                      value={description}
                      onChangeText={setDescription}
                      multiline
                      numberOfLines={3}
                    />
                  </View>

                  {/* Priority Level Dropdown */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Priority Level</Text>
                    <TouchableOpacity
                      style={[
                        styles.dropdownTrigger,
                        openCreateDropdown === 'priority' && styles.dropdownTriggerActive,
                      ]}
                      onPress={() =>
                        setOpenCreateDropdown(
                          openCreateDropdown === 'priority' ? null : 'priority'
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <Text style={styles.dropdownTriggerText}>
                        {PRIORITY_OPTIONS.find((opt) => opt.value === priority)?.label ||
                          'Medium Priority'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {openCreateDropdown === 'priority' && (
                      <View style={styles.dropdownMenu}>
                        {PRIORITY_OPTIONS.map((opt) => {
                          const selected = priority === opt.value;
                          return (
                            <TouchableOpacity
                              key={opt.value}
                              style={[
                                styles.dropdownOption,
                                selected && styles.dropdownOptionSelected,
                              ]}
                              onPress={() => {
                                setPriority(opt.value);
                                setOpenCreateDropdown(null);
                              }}
                            >
                              <Text
                                style={[
                                  styles.dropdownOptionText,
                                  selected && styles.dropdownOptionTextSelected,
                                ]}
                              >
                                {opt.label}
                              </Text>
                              {selected && <Check size={15} color="#17365D" />}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>

                  {/* Visibility Dropdown */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Visibility</Text>
                    <TouchableOpacity
                      style={[
                        styles.dropdownTrigger,
                        openCreateDropdown === 'visibility' && styles.dropdownTriggerActive,
                      ]}
                      onPress={() =>
                        setOpenCreateDropdown(
                          openCreateDropdown === 'visibility' ? null : 'visibility'
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <Text style={styles.dropdownTriggerText}>
                        {VISIBILITY_OPTIONS.find((opt) => opt.value === visibility)?.label ||
                          'Public (All Org Users)'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {openCreateDropdown === 'visibility' && (
                      <View style={styles.dropdownMenu}>
                        {VISIBILITY_OPTIONS.map((opt) => {
                          const selected = visibility === opt.value;
                          return (
                            <TouchableOpacity
                              key={opt.value}
                              style={[
                                styles.dropdownOption,
                                selected && styles.dropdownOptionSelected,
                              ]}
                              onPress={() => {
                                setVisibility(opt.value);
                                setOpenCreateDropdown(null);
                              }}
                            >
                              <Text
                                style={[
                                  styles.dropdownOptionText,
                                  selected && styles.dropdownOptionTextSelected,
                                ]}
                              >
                                {opt.label}
                              </Text>
                              {selected && <Check size={15} color="#17365D" />}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>

                  {/* Dates */}
                  <View style={styles.formRow}>
                    <View style={[styles.formGroup, styles.formHalf]}>
                      <DateTimePickerField
                        label="Start Date"
                        labelStyle={styles.formLabel}
                        mode="date"
                        value={startDate}
                        onChange={setStartDate}
                        placeholder="YYYY-MM-DD"
                        containerStyle={{ marginBottom: 0 }}
                      />
                    </View>
                    <View style={[styles.formGroup, styles.formHalf]}>
                      <DateTimePickerField
                        label="End Date"
                        labelStyle={styles.formLabel}
                        mode="date"
                        value={endDate}
                        onChange={setEndDate}
                        placeholder="YYYY-MM-DD"
                        containerStyle={{ marginBottom: 0 }}
                      />
                    </View>
                  </View>
                </>
              )}

              {createTab === 'finance' && (
                <>
                  {/* Project Manager / Owner Dropdown */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Project Manager (Owner)</Text>
                    <TouchableOpacity
                      style={[
                        styles.dropdownTrigger,
                        openCreateDropdown === 'owner' && styles.dropdownTriggerActive,
                      ]}
                      onPress={() =>
                        setOpenCreateDropdown(openCreateDropdown === 'owner' ? null : 'owner')
                      }
                      activeOpacity={0.8}
                    >
                      <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                        {ownerId
                          ? metadataUsers.find((u) => u.id === ownerId)?.name ||
                            `User #${ownerId}`
                          : 'Unassigned'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {openCreateDropdown === 'owner' && (
                      <View style={styles.dropdownMenu}>
                        <ScrollView
                          style={styles.dropdownScroll}
                          nestedScrollEnabled
                          keyboardShouldPersistTaps="handled"
                        >
                          <TouchableOpacity
                            style={[
                              styles.dropdownOption,
                              ownerId === null && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setOwnerId(null);
                              setOpenCreateDropdown(null);
                            }}
                          >
                            <Text
                              style={[
                                styles.dropdownOptionText,
                                ownerId === null && styles.dropdownOptionTextSelected,
                              ]}
                            >
                              Unassigned
                            </Text>
                            {ownerId === null && <Check size={15} color="#17365D" />}
                          </TouchableOpacity>
                          {metadataUsers.map((u) => {
                            const selected = ownerId === u.id;
                            return (
                              <TouchableOpacity
                                key={u.id}
                                style={[
                                  styles.dropdownOption,
                                  selected && styles.dropdownOptionSelected,
                                ]}
                                onPress={() => {
                                  setOwnerId(u.id);
                                  setOpenCreateDropdown(null);
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={[
                                      styles.dropdownOptionText,
                                      selected && styles.dropdownOptionTextSelected,
                                    ]}
                                  >
                                    {u.name || u.username}
                                  </Text>
                                  {Boolean(u.role) && (
                                    <Text style={styles.dropdownOptionSub}>{u.role}</Text>
                                  )}
                                </View>
                                {selected && <Check size={15} color="#17365D" />}
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}
                  </View>

                  {/* Executive Sponsor Dropdown */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Executive Sponsor</Text>
                    <TouchableOpacity
                      style={[
                        styles.dropdownTrigger,
                        openCreateDropdown === 'sponsor' && styles.dropdownTriggerActive,
                      ]}
                      onPress={() =>
                        setOpenCreateDropdown(
                          openCreateDropdown === 'sponsor' ? null : 'sponsor'
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                        {sponsorId
                          ? metadataUsers.find((u) => u.id === sponsorId)?.name ||
                            `User #${sponsorId}`
                          : 'None'}
                      </Text>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {openCreateDropdown === 'sponsor' && (
                      <View style={styles.dropdownMenu}>
                        <ScrollView
                          style={styles.dropdownScroll}
                          nestedScrollEnabled
                          keyboardShouldPersistTaps="handled"
                        >
                          <TouchableOpacity
                            style={[
                              styles.dropdownOption,
                              sponsorId === null && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setSponsorId(null);
                              setOpenCreateDropdown(null);
                            }}
                          >
                            <Text
                              style={[
                                styles.dropdownOptionText,
                                sponsorId === null && styles.dropdownOptionTextSelected,
                              ]}
                            >
                              None
                            </Text>
                            {sponsorId === null && <Check size={15} color="#17365D" />}
                          </TouchableOpacity>
                          {metadataUsers.map((u) => {
                            const selected = sponsorId === u.id;
                            return (
                              <TouchableOpacity
                                key={u.id}
                                style={[
                                  styles.dropdownOption,
                                  selected && styles.dropdownOptionSelected,
                                ]}
                                onPress={() => {
                                  setSponsorId(u.id);
                                  setOpenCreateDropdown(null);
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text
                                    style={[
                                      styles.dropdownOptionText,
                                      selected && styles.dropdownOptionTextSelected,
                                    ]}
                                  >
                                    {u.name || u.username}
                                  </Text>
                                  {Boolean(u.role) && (
                                    <Text style={styles.dropdownOptionSub}>{u.role}</Text>
                                  )}
                                </View>
                                {selected && <Check size={15} color="#17365D" />}
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </View>
                    )}
                  </View>

                  {/* Currency Dropdown */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Currency</Text>
                    <TouchableOpacity
                      style={[
                        styles.dropdownTrigger,
                        openCreateDropdown === 'currency' && styles.dropdownTriggerActive,
                      ]}
                      onPress={() =>
                        setOpenCreateDropdown(
                          openCreateDropdown === 'currency' ? null : 'currency'
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Coins size={14} color="#64748B" />
                        <Text style={styles.dropdownTriggerText}>
                          {CURRENCY_OPTIONS.find((c) => c.value === currency)?.label ||
                            'INR (₹)'}
                        </Text>
                      </View>
                      <ChevronDown size={16} color="#64748B" />
                    </TouchableOpacity>
                    {openCreateDropdown === 'currency' && (
                      <View style={styles.dropdownMenu}>
                        {CURRENCY_OPTIONS.map((c) => {
                          const selected = currency === c.value;
                          return (
                            <TouchableOpacity
                              key={c.value}
                              style={[
                                styles.dropdownOption,
                                selected && styles.dropdownOptionSelected,
                              ]}
                              onPress={() => {
                                setCurrency(c.value);
                                setOpenCreateDropdown(null);
                              }}
                            >
                              <Text
                                style={[
                                  styles.dropdownOptionText,
                                  selected && styles.dropdownOptionTextSelected,
                                ]}
                              >
                                {c.label}
                              </Text>
                              {selected && <Check size={15} color="#17365D" />}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>

                  {/* Budget Inputs */}
                  <View style={styles.formRow}>
                    <View style={[styles.formGroup, styles.formHalf]}>
                      <Text style={styles.formLabel}>
                        Estimated Budget (
                        {CURRENCY_OPTIONS.find((c) => c.value === currency)?.symbol || '₹'})
                      </Text>
                      <TextInput
                        style={styles.formInput}
                        placeholder="e.g. 50000"
                        placeholderTextColor="#94A3B8"
                        value={estimatedBudget}
                        onChangeText={setEstimatedBudget}
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={[styles.formGroup, styles.formHalf]}>
                      <Text style={styles.formLabel}>
                        Approved Budget (
                        {CURRENCY_OPTIONS.find((c) => c.value === currency)?.symbol || '₹'})
                      </Text>
                      <TextInput
                        style={styles.formInput}
                        placeholder="e.g. 50000"
                        placeholderTextColor="#94A3B8"
                        value={approvedBudget}
                        onChangeText={setApprovedBudget}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>

                  {/* Budget Approved Toggle */}
                  <View style={styles.budgetApprovalRow}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.budgetApprovalTitle}>Budget Approved</Text>
                      <Text style={styles.budgetApprovalSub}>
                        Mark budget as officially approved
                      </Text>
                    </View>
                    <Switch
                      value={isBudgetApproved}
                      onValueChange={setIsBudgetApproved}
                      trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
                      thumbColor={isBudgetApproved ? '#17365D' : '#F8FAFC'}
                    />
                  </View>

                  {/* Included Team Members Multi-Select */}
                  <View style={styles.formGroup}>
                    <View style={styles.memberHeaderRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Users size={14} color="#334155" />
                        <Text style={[styles.formLabel, { marginBottom: 0 }]}>
                          Included Team Members
                        </Text>
                      </View>
                      <Text style={styles.memberCountBadge}>
                        {selectedMemberIds.length} selected
                      </Text>
                    </View>

                    <TextInput
                      style={[styles.formInput, { marginTop: 6, marginBottom: 8 }]}
                      placeholder="Search team members..."
                      placeholderTextColor="#94A3B8"
                      value={memberSearch}
                      onChangeText={setMemberSearch}
                    />

                    <View style={styles.memberListBox}>
                      {filteredCreateMembers.length === 0 ? (
                        <Text style={styles.memberEmptyText}>
                          {metadataUsers.length === 0
                            ? 'No workspace users loaded.'
                            : 'No matching team members.'}
                        </Text>
                      ) : (
                        <ScrollView
                          style={styles.memberListScroll}
                          nestedScrollEnabled
                          keyboardShouldPersistTaps="handled"
                        >
                          {filteredCreateMembers.map((u) => {
                            const checked = selectedMemberIds.includes(u.id);
                            return (
                              <TouchableOpacity
                                key={u.id}
                                style={[
                                  styles.memberRowItem,
                                  checked && styles.memberRowItemSelected,
                                ]}
                                onPress={() => toggleCreateMember(u.id)}
                                activeOpacity={0.75}
                              >
                                <View
                                  style={[
                                    styles.memberCheckbox,
                                    checked && styles.memberCheckboxChecked,
                                  ]}
                                >
                                  {checked && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.memberRowName} numberOfLines={1}>
                                    {u.name || u.username}
                                  </Text>
                                  <Text style={styles.memberRowMeta} numberOfLines={1}>
                                    {[u.role, u.email].filter(Boolean).join(' • ')}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      )}
                    </View>
                  </View>
                </>
              )}

              {createTab === 'notes_details' && (
                <>
                  {/* Project Notes & Operating Guidelines */}
                  <View style={styles.formGroup}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                      <FileText size={13} color="#334155" />
                      <Text style={[styles.formLabel, { marginBottom: 0 }]}>
                        Project Notes & Operating Guidelines
                      </Text>
                    </View>
                    <TextInput
                      style={[styles.formInput, styles.formTextarea]}
                      placeholder="Add context, general guidelines, operational instructions, or handover notes for the project team..."
                      placeholderTextColor="#94A3B8"
                      value={notes}
                      onChangeText={setNotes}
                      multiline
                      numberOfLines={3}
                    />
                  </View>

                  {/* Key Deliverables & Specific Scope Details */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>
                      Key Deliverables & Specific Scope Details
                    </Text>
                    <TextInput
                      style={[styles.formInput, styles.formTextarea]}
                      placeholder="Enumerate concrete milestones, deliverables, expected business outputs, and acceptance criteria..."
                      placeholderTextColor="#94A3B8"
                      value={keyDeliverables}
                      onChangeText={setKeyDeliverables}
                      multiline
                      numberOfLines={3}
                    />
                  </View>

                  {/* Known Risks, Assumptions & Dependencies */}
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>
                      Known Risks, Assumptions & Dependencies
                    </Text>
                    <TextInput
                      style={[styles.formInput, styles.formTextarea]}
                      placeholder="Note down critical risks, external vendor dependencies, budget constraints, or regulatory assumptions..."
                      placeholderTextColor="#94A3B8"
                      value={risksConstraints}
                      onChangeText={setRisksConstraints}
                      multiline
                      numberOfLines={3}
                    />
                  </View>

                  {/* Initiative Summary Preview (matches frontend ProjectCreateModal.jsx) */}
                  <View style={styles.summaryPreviewCard}>
                    <View style={styles.summaryPreviewHeader}>
                      <ClipboardCheck size={14} color="#2878C7" />
                      <Text style={styles.summaryPreviewTitle}>
                        INITIATIVE SUMMARY PREVIEW
                      </Text>
                    </View>
                    <View style={styles.summaryPreviewGrid}>
                      <View style={styles.summaryPreviewTile}>
                        <Text style={styles.summaryPreviewLabel}>CODE</Text>
                        <Text style={styles.summaryPreviewValue} numberOfLines={1}>
                          {code.trim() || 'Auto'}
                        </Text>
                      </View>
                      <View style={styles.summaryPreviewTile}>
                        <Text style={styles.summaryPreviewLabel}>PRIORITY</Text>
                        <Text
                          style={[
                            styles.summaryPreviewValue,
                            { textTransform: 'capitalize' },
                          ]}
                          numberOfLines={1}
                        >
                          {priority}
                        </Text>
                      </View>
                      <View style={styles.summaryPreviewTile}>
                        <Text style={styles.summaryPreviewLabel}>EST. BUDGET</Text>
                        <Text style={styles.summaryPreviewValue} numberOfLines={1}>
                          {currency} {Number(estimatedBudget || 0).toLocaleString()}
                        </Text>
                      </View>
                      <View style={styles.summaryPreviewTile}>
                        <Text style={styles.summaryPreviewLabel}>MEMBERS</Text>
                        <Text style={styles.summaryPreviewValue} numberOfLines={1}>
                          {selectedMemberIds.length} Assigned
                        </Text>
                      </View>
                    </View>
                  </View>
                </>
              )}
            </ScrollView>

            {/* Action Buttons */}
            <View style={[styles.createModalActions, { paddingBottom: Math.max(insets.bottom, 24) }]}>
              {createTab === 'basic' ? (
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => {
                    setOpenCreateDropdown(null);
                    setCreateModalOpen(false);
                  }}
                  disabled={submitting}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => {
                    setOpenCreateDropdown(null);
                    setCreateTab(createTab === 'notes_details' ? 'finance' : 'basic');
                  }}
                  disabled={submitting}
                >
                  <Text style={styles.cancelBtnText}>Back</Text>
                </TouchableOpacity>
              )}

              {createTab !== 'notes_details' ? (
                <TouchableOpacity
                  style={styles.submitBtn}
                  onPress={() => {
                    setOpenCreateDropdown(null);
                    setCreateTab(createTab === 'basic' ? 'finance' : 'notes_details');
                  }}
                  disabled={submitting}
                >
                  <Text style={styles.submitBtnText}>Next Step →</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.submitBtn}
                  onPress={handleCreateProject}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitBtnText}>Create Project</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ────────────────────────────────────────────────────────
          EDIT PROJECT MODAL
      ──────────────────────────────────────────────────────── */}
      <WorkspaceProjectEditModal
        visible={editModalOpen}
        project={editingProject}
        companyId={currentCompanyId}
        onClose={() => {
          setEditModalOpen(false);
          setEditingProject(null);
        }}
        onUpdated={() => loadData(currentCompanyId)}
      />

      {/* ────────────────────────────────────────────────────────
          COMPANY / WORKSPACE SELECTOR MODAL
      ──────────────────────────────────────────────────────── */}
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
                  Choose which company projects to view and manage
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
                      <View>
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

      <ProjectTemplateModal
        visible={templateModalOpen}
        templates={templates}
        users={metadataUsers}
        companyId={currentCompanyId}
        onClose={() => setTemplateModalOpen(false)}
        onCreated={() => loadData(currentCompanyId)}
      />

      <ProjectDeleteModal
        visible={projectToDelete !== null}
        project={projectToDelete}
        companyId={currentCompanyId}
        onClose={() => setProjectToDelete(null)}
        onDeleted={() => loadData(currentCompanyId)}
      />
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F6FD',
  },
  headerAddBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSection: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#17212F',
    paddingVertical: 0,
  },
  hitSlop10: {
    top: 10,
    bottom: 10,
    left: 10,
    right: 10,
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  sortButtonActive: {
    borderColor: '#2878C7',
    backgroundColor: '#EFF6FF',
  },
  sortButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  sortButtonTextActive: {
    color: '#2878C7',
  },
  statusFiltersWrapper: {
    paddingVertical: 10,
  },
  statusFiltersContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  statusTab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statusTabActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  statusTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  statusTabTextActive: {
    color: '#FFFFFF',
  },
  kpiContainer: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 10,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.03,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 1,
  },
  kpiHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  kpiLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#5B6573',
    letterSpacing: 0.4,
  },
  kpiIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blueIconWrap: {
    backgroundColor: '#EFF6FF',
  },
  greenIconWrap: {
    backgroundColor: '#ECFDF5',
  },
  purpleIconWrap: {
    backgroundColor: '#FAF5FF',
  },
  amberIconWrap: {
    backgroundColor: '#FFFBEB',
  },
  kpiNumber: {
    fontSize: 19,
    fontWeight: '800',
    color: '#17212F',
    marginTop: 2,
  },
  kpiSubtext: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  kpiSubtextBold: {
    fontWeight: '700',
    color: '#17212F',
  },
  healthPillRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  microPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  healthGreenPill: {
    backgroundColor: '#ECFDF5',
    borderColor: '#BBF7D0',
  },
  healthGreenText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#15803D',
  },
  healthAmberPill: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  healthAmberText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#B45309',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 12,
  },
  projectCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    shadowColor: '#000000',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  codeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codeBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  codeText: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#17365D',
  },
  privateBadge: {
    padding: 3,
  },
  subprojectBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  subprojectText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#2563EB',
  },
  badgesGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  projectTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 4,
  },
  projectDescription: {
    fontSize: 12,
    color: '#5B6573',
    lineHeight: 17,
    marginBottom: 12,
  },
  progressContainer: {
    marginBottom: 10,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  progressLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#5B6573',
  },
  progressValue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17212F',
  },
  progressBarTrack: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  budgetGauge: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#EDF2F7',
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  budgetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  budgetLabel: {
    fontSize: 11,
    color: '#5B6573',
  },
  budgetValue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17212F',
  },
  overBudgetText: {
    color: '#EF4444',
  },
  overBudgetAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  overBudgetAlertText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#EF4444',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    marginTop: 2,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: '#EDF2F7',
    gap: 8,
  },
  timelineIconBox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  timelineTextCol: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timelineLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  timelineValue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
  },
  viewMoreRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  viewMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 4,
  },
  viewMoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
  },
  ownerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  ownerAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerInitial: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ownerName: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#17212F',
    flexShrink: 1,
  },
  metricsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metricText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  riskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  riskText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#D97706',
  },
  centerLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 60,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    color: '#64748B',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  emptyActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sortModalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 16,
    paddingBottom: 32,
  },
  sortModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sortModalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
  },
  sortOptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  sortOptionRowSelected: {
    backgroundColor: '#EFF6FF',
  },
  sortOptionText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: '#17212F',
  },
  sortOptionTextSelected: {
    fontWeight: '700',
    color: '#2878C7',
  },
  detailModalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    paddingBottom: 24,
  },
  detailModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  detailCodeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 12,
  },
  detailModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17212F',
    flexShrink: 1,
  },
  modalCloseBtn: {
    padding: 4,
  },
  detailModalScroll: {
    paddingHorizontal: 16,
  },
  detailModalContent: {
    paddingVertical: 12,
  },
  detailBadgesRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  detailSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B6573',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 10,
    marginBottom: 6,
  },
  detailDescription: {
    fontSize: 13,
    color: '#17212F',
    lineHeight: 18,
    marginBottom: 8,
  },
  detailInfoBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#EDF2F7',
    borderRadius: 10,
    padding: 10,
    gap: 8,
    marginBottom: 8,
  },
  detailInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailInfoLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    minWidth: 90,
  },
  detailInfoValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
    flex: 1,
  },
  detailMetricsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  detailMetricCard: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#EDF2F7',
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
  },
  detailMetricNum: {
    fontSize: 16,
    fontWeight: '800',
    color: '#17365D',
  },
  detailMetricLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 2,
    textAlign: 'center',
  },
  createModalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
    width: '100%',
    overflow: 'hidden',
  },
  createModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  createHeaderIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  createModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17212F',
  },
  createModalSubtitle: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  createTabBar: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 6,
  },
  createTabItem: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    alignItems: 'center',
  },
  createTabItemActive: {
    borderBottomColor: '#17365D',
  },
  createTabText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  createTabTextActive: {
    color: '#17365D',
    fontWeight: '700',
  },
  createModalScroll: {
    paddingHorizontal: 16,
  },
  createModalScrollContent: {
    paddingVertical: 14,
  },
  formGroup: {
    marginBottom: 14,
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
    height: 72,
    textAlignVertical: 'top',
  },
  selectorRow: {
    flexDirection: 'row',
    gap: 8,
  },
  selectorPill: {
    flex: 1,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
  },
  selectorPillActive: {
    borderColor: '#17365D',
    backgroundColor: '#17365D',
  },
  selectorPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  selectorPillTextActive: {
    color: '#FFFFFF',
  },
  formRow: {
    flexDirection: 'row',
    gap: 10,
  },
  formHalf: {
    flex: 1,
  },
  createModalActions: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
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
    paddingVertical: 12,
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
  dropdownTriggerActive: {
    borderColor: '#17365D',
    backgroundColor: '#F8FAFC',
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
    maxHeight: 185,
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
    fontSize: 13,
    color: '#1E293B',
  },
  dropdownOptionTextSelected: {
    color: '#17365D',
    fontWeight: '700',
  },
  dropdownOptionSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  budgetApprovalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  budgetApprovalTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  budgetApprovalSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  memberHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  memberCountBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  memberListBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  memberListScroll: {
    maxHeight: 175,
  },
  memberEmptyText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    paddingVertical: 16,
  },
  memberRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  memberRowItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  memberCheckbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  memberCheckboxChecked: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  memberRowName: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#1E293B',
  },
  memberRowMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  summaryPreviewCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    gap: 8,
  },
  summaryPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  summaryPreviewTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
    letterSpacing: 0.4,
  },
  summaryPreviewGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  summaryPreviewTile: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 9,
  },
  summaryPreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  summaryPreviewLabel: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: '600',
    marginBottom: 2,
  },
  summaryPreviewValue: {
    fontSize: 12,
    color: '#17212F',
    fontWeight: '700',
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
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  cardEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    gap: 5,
  },
  cardEditBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2878C7',
  },
  detailHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailEditHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  detailEditHeaderText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2878C7',
  },
});
