import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  KeyboardAvoidingView,
} from 'react-native';
import {
  Folder,
  FolderPlus,
  Upload,
  Search,
  Grid3X3,
  List,
  Archive,
  Trash2,
  RotateCcw,
  SlidersHorizontal,
  Users,
  Building2,
  FolderKanban,
  User,
  ChevronRight,
  ChevronDown,
  Eye,
  HardDrive,
  Plus,
  X,
  FileSearch,
  Share2,
  ShieldCheck,
  KeyRound,
  Building,
  Check,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { pick, types, isErrorWithCode, errorCodes } from '@react-native-documents/picker';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { AppHeader } from '../../components/common/AppHeader';
import { usePermissionStore } from '../../store/permissionStore';
import { useAuthStore } from '../../store/authStore';
import { fetchCompanies, switchCompanyApi, CompanyItem } from '../../api/masterApi';
import {
  fetchDocumentOverview,
  fetchSharedWithMe,
  browseDocSpace,
  searchDocumentsApi,
  createDocFolderApi,
  renameDocFolderApi,
  deleteDocFolderApi,
  createDocumentTeamApi,
  uploadDocumentsBatchApi,
  archiveDocumentApi,
  trashDocumentApi,
  restoreDocumentApi,
  purgeDocumentApi,
  DocSpace,
  DocFolder,
  DocBreadcrumb,
  DocItem,
  DocQuotaSummary,
  DocCounts,
} from '../../api/documentApi';
import {
  CLASSIFICATION_META,
  PRIORITY_META,
  ClassificationBadge,
  PriorityBadge,
  ScanBadge,
  formatBytes,
  getFileVisual,
} from '../../components/documents/docTheme';
import { DocumentDetailModal } from '../../components/documents/DocumentDetailModal';
import {
  DocumentGovernanceModals,
  GovScreenType,
} from '../../components/documents/DocumentGovernanceModals';

type DocViewMode = 'active' | 'shared' | 'search_all' | 'archived' | 'trash';

interface PickedFile {
  uri: string;
  name: string;
  size: number;
  type: string;
}

const MIME_GROUP_OPTIONS = [
  { value: '', label: 'All Formats' },
  { value: 'pdf', label: 'PDF' },
  { value: 'image', label: 'Images' },
  { value: 'office', label: 'Office (DOCX/XLSX/PPTX)' },
  { value: 'unsupported', label: 'Unsupported Preview' },
];

export const DocumentCenterScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { activeCompanyId, activeCompany, user, switchCompany: storeSwitchCompany } = useAuthStore();
  const { hasPermission, isAdmin } = usePermissionStore();

  const canReadDocs = hasPermission('documents', 'read');
  const canWrite = hasPermission('documents', 'write');
  const canUpdate = hasPermission('documents', 'update');
  const canDelete = hasPermission('documents', 'delete');

  // Company switcher
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(
    activeCompanyId || user?.company_id || 1
  );

  // Overview & Browse State
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [spaces, setSpaces] = useState<DocSpace[]>([]);
  const [quota, setQuota] = useState<DocQuotaSummary | null>(null);
  const [counts, setCounts] = useState<DocCounts>({
    active_count: 0,
    archived_count: 0,
    trash_count: 0,
  });

  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<DocViewMode>('active');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');

  const [folders, setFolders] = useState<DocFolder[]>([]);
  const [documents, setDocuments] = useState<DocItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<DocBreadcrumb[]>([]);

  // Search & Faceted Filters
  const [searchText, setSearchText] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filterClassification, setFilterClassification] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterMimeGroup, setFilterMimeGroup] = useState('');
  const [filterLabel, setFilterLabel] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterDropdown, setFilterDropdown] = useState<
    'classification' | 'priority' | 'mime' | null
  >(null);

  // Upload Modal State (DOC-03)
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadDropdown, setUploadDropdown] = useState<'classification' | 'priority' | null>(null);
  const [uploadFiles, setUploadFiles] = useState<PickedFile[]>([]);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploadClassification, setUploadClassification] = useState('internal');
  const [uploadPriority, setUploadPriority] = useState('medium');
  const [uploadLabels, setUploadLabels] = useState('');
  const [uploadRevisionNotes, setUploadRevisionNotes] = useState('Initial upload');
  const [metaPairs, setMetaPairs] = useState<Array<{ key: string; value: string }>>([
    { key: '', value: '' },
  ]);
  const [uploading, setUploading] = useState(false);

  // Folder / Team Modals
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [renamingFolder, setRenamingFolder] = useState<DocFolder | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [savingFolderOrTeam, setSavingFolderOrTeam] = useState(false);

  // Detail Modal & Governance Screens
  const [detailDocId, setDetailDocId] = useState<number | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [govScreen, setGovScreen] = useState<GovScreenType>(null);

  useEffect(() => {
    if (activeCompanyId && activeCompanyId !== currentCompanyId) {
      setCurrentCompanyId(activeCompanyId);
    }
  }, [activeCompanyId, currentCompanyId]);

  useEffect(() => {
    if (route.params?.openUpload) {
      setUploadModalOpen(true);
      navigation.setParams({ openUpload: undefined });
    }
  }, [route.params?.openUpload, navigation]);

  const currentCompanyObj = useMemo(() => {
    return (
      companies.find((c) => c.id === currentCompanyId) ||
      user?.companies?.find((c) => c.id === currentCompanyId) ||
      activeCompany ||
      null
    );
  }, [companies, currentCompanyId, user?.companies, activeCompany]);

  const selectedSpace = useMemo(
    () => spaces.find((s) => Number(s.id) === Number(selectedSpaceId)) || null,
    [spaces, selectedSpaceId]
  );

  const hasActiveFilters = Boolean(
    searchText.trim() ||
      filterClassification ||
      filterPriority ||
      filterLabel.trim() ||
      filterMimeGroup ||
      dateFrom.trim() ||
      dateTo.trim()
  );

  const loadOverview = useCallback(
    async (compId: number, silent = false) => {
      if (!silent) setLoadingOverview(true);
      try {
        const [ovRes, compRes] = await Promise.all([
          fetchDocumentOverview(compId).catch(() => null),
          fetchCompanies().catch(() => null),
        ]);

        if (compRes?.success && Array.isArray((compRes as any).companies)) {
          setCompanies((compRes as any).companies);
        } else if (compRes?.success && Array.isArray((compRes as any).data)) {
          setCompanies((compRes as any).data);
        } else if (Array.isArray(compRes)) {
          setCompanies(compRes as any);
        }

        if (ovRes?.success) {
          const list = ovRes.spaces || [];
          setSpaces(list);
          setQuota(ovRes.quota || null);
          setCounts(ovRes.counts || { active_count: 0, archived_count: 0, trash_count: 0 });
          if (list.length > 0 && (!selectedSpaceId || !list.some((s) => s.id === selectedSpaceId))) {
            const personal = list.find((s) => s.space_type === 'personal') || list[0];
            setSelectedSpaceId(personal.id);
          }
        }
      } finally {
        setLoadingOverview(false);
      }
    },
    [selectedSpaceId]
  );

  const loadContents = useCallback(
    async (compId: number, silent = false) => {
      if (!selectedSpaceId && viewMode === 'active' && !hasActiveFilters) {
        setLoadingItems(false);
        setRefreshing(false);
        return;
      }

      if (!silent) setLoadingItems(true);
      setErrorMsg('');
      try {
        if (viewMode === 'shared') {
          const res = await fetchSharedWithMe(compId);
          setFolders([]);
          setDocuments(res.documents || []);
          setBreadcrumbs([]);
        } else if (
          viewMode === 'search_all' ||
          (hasActiveFilters &&
            (viewMode === 'archived' || viewMode === 'trash' || !selectedSpaceId))
        ) {
          const res = await searchDocumentsApi(
            {
              q: searchText.trim(),
              classification: filterClassification,
              priority: filterPriority,
              label: filterLabel.trim(),
              mimeGroup: filterMimeGroup,
              viewMode: viewMode === 'search_all' ? 'active' : viewMode,
              dateFrom: dateFrom.trim(),
              dateTo: dateTo.trim(),
            },
            compId
          );
          setFolders([]);
          setDocuments(res.documents || []);
          setBreadcrumbs([]);
        } else {
          const res = await browseDocSpace(
            viewMode === 'active' ? selectedSpaceId : null,
            {
              folderId: viewMode === 'active' ? currentFolderId : null,
              viewMode:
                viewMode === 'active' || viewMode === 'archived' || viewMode === 'trash'
                  ? viewMode
                  : 'active',
              q: searchText.trim(),
              classification: filterClassification,
              priority: filterPriority,
              label: filterLabel.trim(),
              mimeGroup: filterMimeGroup,
            },
            compId
          );
          if (res.success) {
            setFolders(res.folders || []);
            setDocuments(res.documents || []);
            setBreadcrumbs(res.breadcrumbs || []);
            if (res.quota) setQuota(res.quota);
          } else {
            setErrorMsg(res.message || 'Failed to load folder contents.');
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to load folder contents.';
        setErrorMsg(msg);
      } finally {
        setLoadingItems(false);
        setRefreshing(false);
      }
    },
    [
      selectedSpaceId,
      currentFolderId,
      viewMode,
      hasActiveFilters,
      searchText,
      filterClassification,
      filterPriority,
      filterLabel,
      filterMimeGroup,
      dateFrom,
      dateTo,
    ]
  );

  useEffect(() => {
    if (!canReadDocs) return;
    loadOverview(currentCompanyId);
  }, [canReadDocs, currentCompanyId, loadOverview]);

  useEffect(() => {
    if (!canReadDocs) return;
    const t = setTimeout(() => {
      loadContents(currentCompanyId);
    }, 150);
    return () => clearTimeout(t);
  }, [canReadDocs, currentCompanyId, loadContents]);

  const onRefresh = () => {
    setRefreshing(true);
    loadOverview(currentCompanyId, true);
    loadContents(currentCompanyId, true);
  };

  const handleSelectCompany = async (comp: CompanyItem) => {
    setCurrentCompanyId(comp.id);
    setSelectedSpaceId(null);
    setCurrentFolderId(null);
    setIsCompanyModalOpen(false);
    await switchCompanyApi(comp.id).catch(() => null);
    await storeSwitchCompany(comp.id).catch(() => null);
  };

  const handleSelectSpace = (spaceId: number) => {
    setViewMode('active');
    setSelectedSpaceId(spaceId);
    setCurrentFolderId(null);
  };

  const clearAllFilters = () => {
    setSearchText('');
    setFilterClassification('');
    setFilterPriority('');
    setFilterLabel('');
    setFilterMimeGroup('');
    setDateFrom('');
    setDateTo('');
    setFilterDropdown(null);
  };

  const handlePickUploadFiles = async () => {
    try {
      const picked = await pick({ type: [types.allFiles], allowMultiSelection: true });
      if (!picked || picked.length === 0) return;
      const mapped: PickedFile[] = picked.map((p) => ({
        uri: p.uri,
        name: p.name || 'document',
        size: p.size || 0,
        type: p.type || 'application/octet-stream',
      }));
      setUploadFiles((prev) => [...prev, ...mapped].slice(0, 20));
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return;
      Alert.alert('Picker Error', 'Unable to pick files.');
    }
  };

  const handleUploadSubmit = async () => {
    if (!selectedSpaceId) {
      Alert.alert('Select Space', 'Please select a target space before uploading.');
      return;
    }
    if (uploadFiles.length === 0) {
      Alert.alert('No Files', 'Please select at least one file.');
      return;
    }

    const customMetadata: Record<string, string> = {};
    for (const pair of metaPairs) {
      const k = pair.key.trim();
      if (k) customMetadata[k] = pair.value.trim();
    }

    const fd = new FormData();
    fd.append('spaceId', String(selectedSpaceId));
    if (currentFolderId) fd.append('folderId', String(currentFolderId));
    if (uploadFiles.length === 1 && uploadTitle.trim()) fd.append('title', uploadTitle.trim());
    if (uploadDesc.trim()) fd.append('description', uploadDesc.trim());
    fd.append('classificationKey', uploadClassification);
    fd.append('priority', uploadPriority);
    fd.append(
      'labels',
      JSON.stringify(
        uploadLabels
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    fd.append('customMetadata', JSON.stringify(customMetadata));
    fd.append('revisionNotes', uploadRevisionNotes.trim() || 'Initial upload');
    uploadFiles.forEach((f) => fd.append('files', f as any));

    try {
      setUploading(true);
      const res = await uploadDocumentsBatchApi(fd, currentCompanyId);
      if (res.success && res.uploaded?.length) {
        Alert.alert(
          'Uploaded',
          `${res.uploaded.length} document(s) encrypted into private vault.`
        );
        setUploadModalOpen(false);
        setUploadFiles([]);
        setUploadTitle('');
        setUploadDesc('');
        setUploadLabels('');
        setMetaPairs([{ key: '', value: '' }]);
        loadOverview(currentCompanyId, true);
        loadContents(currentCompanyId, true);
      } else {
        const rejMsg = res.rejected?.[0]?.message || res.message || 'Upload failed.';
        Alert.alert('Policy / Upload Notice', rejMsg);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      Alert.alert('Error', msg);
    } finally {
      setUploading(false);
    }
  };

  const handleCreateOrRenameFolder = async () => {
    const clean = folderNameInput.trim();
    if (!clean) {
      Alert.alert('Required', 'Folder name is required.');
      return;
    }
    try {
      setSavingFolderOrTeam(true);
      const res = renamingFolder
        ? await renameDocFolderApi(renamingFolder.id, clean, currentCompanyId)
        : await createDocFolderApi(
            { spaceId: selectedSpaceId!, parentFolderId: currentFolderId, name: clean },
            currentCompanyId
          );
      if (res.success) {
        setFolderModalOpen(false);
        setFolderNameInput('');
        setRenamingFolder(null);
        loadContents(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Folder operation failed.');
      }
    } finally {
      setSavingFolderOrTeam(false);
    }
  };

  const handleDeleteFolder = (folder: DocFolder) => {
    Alert.alert('Delete Folder', `Move folder "${folder.name}" to trash?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move to Trash',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteDocFolderApi(folder.id, currentCompanyId);
          if (res.success) loadContents(currentCompanyId, true);
          else Alert.alert('Error', res.message || 'Failed to delete folder.');
        },
      },
    ]);
  };

  const handleCreateTeamSpace = async () => {
    if (!teamName.trim()) {
      Alert.alert('Required', 'Team name is required.');
      return;
    }
    try {
      setSavingFolderOrTeam(true);
      const res = await createDocumentTeamApi(
        { name: teamName.trim(), description: teamDesc.trim() || undefined },
        currentCompanyId
      );
      if (res.success) {
        setTeamModalOpen(false);
        setTeamName('');
        setTeamDesc('');
        await loadOverview(currentCompanyId, true);
        if (res.spaceId) {
          handleSelectSpace(res.spaceId);
        }
      } else {
        Alert.alert('Error', res.message || 'Failed to create team space.');
      }
    } finally {
      setSavingFolderOrTeam(false);
    }
  };

  const openDocumentDetail = (docId: number) => {
    setDetailDocId(docId);
    setDetailModalOpen(true);
  };

  const groupedSpaces = useMemo(
    () => ({
      personal: spaces.filter((s) => s.space_type === 'personal'),
      department: spaces.filter((s) => s.space_type === 'department'),
      team: spaces.filter((s) => s.space_type === 'team'),
      project: spaces.filter((s) => s.space_type === 'project'),
    }),
    [spaces]
  );

  const usedBytes = quota?.space_used_bytes ?? quota?.tenant_used_bytes ?? 0;
  const maxBytes = quota?.space_quota_bytes || quota?.policy?.max_storage_bytes || 1;
  const quotaPct = Math.min(100, Math.round((usedBytes / maxBytes) * 100));

  if (!canReadDocs) {
    return (
      <NoPermissionView
        moduleName="Document Repository"
        headerTitle="Document Center"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper dark={false} edges={['right', 'bottom', 'left']} statusBarStyle="light-content">
      <AppHeader
        title="Document Center"
        showBack={navigation.canGoBack()}
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
      />

      {/* Sleek Workspace Bar */}
      <TouchableOpacity
        style={styles.workspaceBanner}
        onPress={() => setIsCompanyModalOpen(true)}
        activeOpacity={0.75}
      >
        <View style={styles.workspaceLeft}>
          <Building size={13} color="#2878C7" />
          <Text style={styles.workspaceLabel}>Workspace:</Text>
          <Text style={styles.workspaceName} numberOfLines={1}>
            {currentCompanyObj?.name || `Company #${currentCompanyId}`}
          </Text>
        </View>
        <View style={styles.workspaceSwitchPill}>
          <Text style={styles.workspaceSwitchText}>Switch</Text>
          <ChevronDown size={11} color="#2878C7" />
        </View>
      </TouchableOpacity>

      <ScrollView
        style={styles.scrollBody}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[theme.colors.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ================= HEADER CARD matching DocumentCenterPage.jsx ================= */}
        <View style={styles.headerCard}>
          <View style={styles.headerTitleRow}>
            <View style={styles.docBadgeDark}>
              <Text style={styles.docBadgeDarkText}>DOC-01 / DOC-02</Text>
            </View>
            <Text style={styles.headerCardTitle}>Enterprise Document Center</Text>
          </View>

          <View style={styles.headerActionsWrap}>
            <TouchableOpacity
              style={styles.headerBtnOutline}
              onPress={() => setGovScreen('access_requests')}
            >
              <KeyRound size={13} color="#2878C7" />
              <Text style={styles.headerBtnOutlineText}>Access Requests</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.headerBtnOutline}
              onPress={() => setGovScreen('approvals')}
            >
              <Text style={styles.headerBtnOutlineText}>Approval Center</Text>
            </TouchableOpacity>

            {(isAdmin || hasPermission('document_retention', 'read')) && (
              <TouchableOpacity
                style={styles.headerBtnOutline}
                onPress={() => setGovScreen('retention')}
              >
                <Text style={styles.headerBtnOutlineText}>Retention &amp; Legal Hold</Text>
              </TouchableOpacity>
            )}

            {(isAdmin || hasPermission('document_audit', 'read')) && (
              <>
                <TouchableOpacity
                  style={styles.headerBtnOutline}
                  onPress={() => setGovScreen('audit')}
                >
                  <Text style={styles.headerBtnOutlineText}>Audit Center</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerBtnOutline}
                  onPress={() => setGovScreen('dlp')}
                >
                  <Text style={styles.headerBtnOutlineText}>DLP Alerts</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerBtnOutline}
                  onPress={() => setGovScreen('reports')}
                >
                  <Text style={styles.headerBtnOutlineText}>Reports</Text>
                </TouchableOpacity>
              </>
            )}

            {(isAdmin || hasPermission('document_policies', 'read')) && (
              <>
                <TouchableOpacity
                  style={styles.headerBtnOutline}
                  onPress={() => setGovScreen('classifications')}
                >
                  <ShieldCheck size={13} color="#2878C7" />
                  <Text style={styles.headerBtnOutlineText}>Classification Policies</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerBtnOutline}
                  onPress={() => setGovScreen('watermark')}
                >
                  <Text style={styles.headerBtnOutlineText}>Watermark Settings</Text>
                </TouchableOpacity>
              </>
            )}

            {isAdmin && (
              <TouchableOpacity
                style={styles.headerBtnOutline}
                onPress={() => setGovScreen('storage_policy')}
              >
                <HardDrive size={13} color="#2878C7" />
                <Text style={styles.headerBtnOutlineText}>Quotas &amp; File Policies</Text>
              </TouchableOpacity>
            )}

            {canWrite && viewMode === 'active' && selectedSpaceId && (
              <>
                <TouchableOpacity
                  style={styles.headerBtnOutline}
                  onPress={() => {
                    setRenamingFolder(null);
                    setFolderNameInput('');
                    setFolderModalOpen(true);
                  }}
                >
                  <FolderPlus size={13} color="#2878C7" />
                  <Text style={styles.headerBtnOutlineText}>New Folder</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.headerBtnPrimary}
                  onPress={() => {
                    setUploadDropdown(null);
                    setUploadModalOpen(true);
                  }}
                >
                  <Upload size={13} color="#FFFFFF" />
                  <Text style={styles.headerBtnPrimaryText}>Upload Documents</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>

        {/* ================= NAVIGATION SPACES & LIFECYCLE CARD (aside rail) ================= */}
        <View style={styles.navRailCard}>
          {loadingOverview ? (
            <View style={{ gap: 8 }}>
              <View style={styles.skeletonBar} />
              <View style={styles.skeletonBar} />
              <View style={styles.skeletonBar} />
            </View>
          ) : (
            <>
              {/* Personal */}
              <View style={styles.navGroup}>
                <Text style={styles.navSectionLabel}>MY SPACE</Text>
                {groupedSpaces.personal.map((s) => {
                  const active = viewMode === 'active' && Number(selectedSpaceId) === Number(s.id);
                  return (
                    <TouchableOpacity
                      key={s.id}
                      style={[styles.navRowBtn, active && styles.navRowBtnDarkActive]}
                      onPress={() => handleSelectSpace(s.id)}
                    >
                      <View style={styles.navRowLeft}>
                        <User size={14} color={active ? '#FFFFFF' : '#17212F'} />
                        <Text
                          style={[styles.navRowText, active && { color: '#FFFFFF' }]}
                          numberOfLines={1}
                        >
                          {s.name}
                        </Text>
                      </View>
                      <Text style={[styles.navCount, active && { color: '#FFFFFF' }]}>
                        {s.doc_count || 0}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Departments */}
              {groupedSpaces.department.length > 0 && (
                <View style={styles.navGroup}>
                  <Text style={styles.navSectionLabel}>DEPARTMENTS</Text>
                  {groupedSpaces.department.map((s) => {
                    const active = viewMode === 'active' && Number(selectedSpaceId) === Number(s.id);
                    return (
                      <TouchableOpacity
                        key={s.id}
                        style={[styles.navRowBtn, active && styles.navRowBtnDarkActive]}
                        onPress={() => handleSelectSpace(s.id)}
                      >
                        <View style={styles.navRowLeft}>
                          <Building2 size={14} color={active ? '#FFFFFF' : '#17212F'} />
                          <Text
                            style={[styles.navRowText, active && { color: '#FFFFFF' }]}
                            numberOfLines={1}
                          >
                            {s.name}
                          </Text>
                        </View>
                        <Text style={[styles.navCount, active && { color: '#FFFFFF' }]}>
                          {s.doc_count || 0}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Team Spaces */}
              <View style={styles.navGroup}>
                <View style={styles.navLabelRow}>
                  <Text style={styles.navSectionLabel}>TEAM SPACES</Text>
                  {canWrite && (
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
                      onPress={() => setTeamModalOpen(true)}
                    >
                      <Plus size={12} color="#2878C7" />
                      <Text style={styles.navNewLink}>New</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {groupedSpaces.team.length === 0 ? (
                  <Text style={styles.navEmptyHint}>No team spaces yet.</Text>
                ) : (
                  groupedSpaces.team.map((s) => {
                    const active = viewMode === 'active' && Number(selectedSpaceId) === Number(s.id);
                    return (
                      <TouchableOpacity
                        key={s.id}
                        style={[styles.navRowBtn, active && styles.navRowBtnDarkActive]}
                        onPress={() => handleSelectSpace(s.id)}
                      >
                        <View style={styles.navRowLeft}>
                          <Users size={14} color={active ? '#FFFFFF' : '#17212F'} />
                          <Text
                            style={[styles.navRowText, active && { color: '#FFFFFF' }]}
                            numberOfLines={1}
                          >
                            {s.name}
                          </Text>
                        </View>
                        <Text style={[styles.navCount, active && { color: '#FFFFFF' }]}>
                          {s.doc_count || 0}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>

              {/* Project Files */}
              {groupedSpaces.project.length > 0 && (
                <View style={styles.navGroup}>
                  <Text style={styles.navSectionLabel}>PROJECT FILES</Text>
                  {groupedSpaces.project.map((s) => {
                    const active = viewMode === 'active' && Number(selectedSpaceId) === Number(s.id);
                    return (
                      <TouchableOpacity
                        key={s.id}
                        style={[styles.navRowBtn, active && styles.navRowBtnDarkActive]}
                        onPress={() => handleSelectSpace(s.id)}
                      >
                        <View style={styles.navRowLeft}>
                          <FolderKanban size={14} color={active ? '#FFFFFF' : '#17212F'} />
                          <Text
                            style={[styles.navRowText, active && { color: '#FFFFFF' }]}
                            numberOfLines={1}
                          >
                            {s.name}
                          </Text>
                        </View>
                        <Text style={[styles.navCount, active && { color: '#FFFFFF' }]}>
                          {s.doc_count || 0}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Lifecycle Views */}
              <View style={styles.lifecycleSection}>
                <TouchableOpacity
                  style={[
                    styles.navRowBtn,
                    viewMode === 'shared' && styles.navRowBtnBlueActive,
                  ]}
                  onPress={() => {
                    setViewMode('shared');
                    setCurrentFolderId(null);
                  }}
                >
                  <View style={styles.navRowLeft}>
                    <Share2 size={14} color={viewMode === 'shared' ? '#FFFFFF' : '#17212F'} />
                    <Text
                      style={[
                        styles.navRowText,
                        viewMode === 'shared' && { color: '#FFFFFF' },
                      ]}
                    >
                      Shared with Me
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.navRowBtn,
                    viewMode === 'search_all' && styles.navRowBtnBlueActive,
                  ]}
                  onPress={() => {
                    setViewMode('search_all');
                    setCurrentFolderId(null);
                  }}
                >
                  <View style={styles.navRowLeft}>
                    <FileSearch
                      size={14}
                      color={viewMode === 'search_all' ? '#FFFFFF' : '#17212F'}
                    />
                    <Text
                      style={[
                        styles.navRowText,
                        viewMode === 'search_all' && { color: '#FFFFFF' },
                      ]}
                    >
                      All Accessible Files
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.navRowBtn,
                    viewMode === 'archived' && styles.navRowBtnDarkActive,
                  ]}
                  onPress={() => {
                    setViewMode('archived');
                    setCurrentFolderId(null);
                  }}
                >
                  <View style={styles.navRowLeft}>
                    <Archive size={14} color={viewMode === 'archived' ? '#FFFFFF' : '#17212F'} />
                    <Text
                      style={[
                        styles.navRowText,
                        viewMode === 'archived' && { color: '#FFFFFF' },
                      ]}
                    >
                      Archived
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.navCount,
                      viewMode === 'archived' && { color: '#FFFFFF' },
                    ]}
                  >
                    {counts.archived_count || 0}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.navRowBtn,
                    viewMode === 'trash' && styles.navRowBtnRoseActive,
                  ]}
                  onPress={() => {
                    setViewMode('trash');
                    setCurrentFolderId(null);
                  }}
                >
                  <View style={styles.navRowLeft}>
                    <Trash2 size={14} color={viewMode === 'trash' ? '#FFFFFF' : '#17212F'} />
                    <Text
                      style={[
                        styles.navRowText,
                        viewMode === 'trash' && { color: '#FFFFFF' },
                      ]}
                    >
                      Trash &amp; Recovery
                    </Text>
                  </View>
                  <Text
                    style={[styles.navCount, viewMode === 'trash' && { color: '#FFFFFF' }]}
                  >
                    {counts.trash_count || 0}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Storage Quota Meter */}
              <View style={styles.quotaSection}>
                <View style={styles.quotaHeaderRow}>
                  <Text style={styles.quotaLabel}>Storage Quota</Text>
                  <Text style={styles.quotaPct}>{quotaPct}%</Text>
                </View>
                <View style={styles.quotaBarTrack}>
                  <View
                    style={[
                      styles.quotaBarFill,
                      {
                        width: `${quotaPct}%`,
                        backgroundColor: quotaPct > 85 ? '#F43F5E' : '#2878C7',
                      },
                    ]}
                  />
                </View>
                <Text style={styles.quotaCaption}>
                  {formatBytes(usedBytes)} of {formatBytes(maxBytes)} used
                </Text>
              </View>
            </>
          )}
        </View>

        {/* ================= SEARCH, FILTER & BREADCRUMBS TOOLBAR CARD ================= */}
        <View style={styles.toolbarCard}>
          <View style={styles.searchInputWrap}>
            <Search size={15} color="#5B6573" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by title, doc code, filename, or description..."
              placeholderTextColor="#94A3B8"
              value={searchText}
              onChangeText={setSearchText}
            />
            {Boolean(searchText) && (
              <TouchableOpacity onPress={() => setSearchText('')}>
                <X size={15} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.toolbarBtnsRow}>
            <TouchableOpacity
              style={[
                styles.filtersToggleBtn,
                (showFilters || hasActiveFilters) && styles.filtersToggleBtnActive,
              ]}
              onPress={() => {
                setShowFilters((v) => !v);
                setFilterDropdown(null);
              }}
            >
              <SlidersHorizontal size={13} color={showFilters || hasActiveFilters ? '#17365D' : '#5B6573'} />
              <Text
                style={[
                  styles.filtersToggleText,
                  (showFilters || hasActiveFilters) && { color: '#17365D' },
                ]}
              >
                Filters
              </Text>
            </TouchableOpacity>

            <View style={styles.layoutSegment}>
              <TouchableOpacity
                style={[
                  styles.layoutSegBtn,
                  layoutMode === 'grid' && styles.layoutSegBtnActive,
                ]}
                onPress={() => setLayoutMode('grid')}
              >
                <Grid3X3 size={14} color={layoutMode === 'grid' ? '#FFFFFF' : '#5B6573'} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.layoutSegBtn,
                  layoutMode === 'list' && styles.layoutSegBtnActive,
                ]}
                onPress={() => setLayoutMode('list')}
              >
                <List size={14} color={layoutMode === 'list' ? '#FFFFFF' : '#5B6573'} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Expandable Filters matching DocumentCenterPage.jsx lines 850-902 */}
          {showFilters && (
            <View style={styles.filtersExpanded}>
              <TouchableOpacity
                style={styles.filterSelectBtn}
                onPress={() =>
                  setFilterDropdown(
                    filterDropdown === 'classification' ? null : 'classification'
                  )
                }
              >
                <Text style={styles.filterSelectText}>
                  {filterClassification
                    ? CLASSIFICATION_META[filterClassification]?.label || filterClassification
                    : 'All Classifications'}
                </Text>
                <ChevronDown size={14} color="#64748B" />
              </TouchableOpacity>
              {filterDropdown === 'classification' && (
                <View style={styles.dropdownMenu}>
                  <TouchableOpacity
                    style={styles.dropdownOption}
                    onPress={() => {
                      setFilterClassification('');
                      setFilterDropdown(null);
                    }}
                  >
                    <Text style={styles.dropdownOptionText}>All Classifications</Text>
                  </TouchableOpacity>
                  {Object.entries(CLASSIFICATION_META).map(([k, cfg]) => (
                    <TouchableOpacity
                      key={k}
                      style={[
                        styles.dropdownOption,
                        filterClassification === k && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setFilterClassification(k);
                        setFilterDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{cfg.label}</Text>
                      {filterClassification === k && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={[styles.filterSelectBtn, { flex: 1 }]}
                  onPress={() =>
                    setFilterDropdown(filterDropdown === 'priority' ? null : 'priority')
                  }
                >
                  <Text style={styles.filterSelectText} numberOfLines={1}>
                    {filterPriority
                      ? PRIORITY_META[filterPriority]?.label || filterPriority
                      : 'All Priorities'}
                  </Text>
                  <ChevronDown size={14} color="#64748B" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.filterSelectBtn, { flex: 1 }]}
                  onPress={() => setFilterDropdown(filterDropdown === 'mime' ? null : 'mime')}
                >
                  <Text style={styles.filterSelectText} numberOfLines={1}>
                    {MIME_GROUP_OPTIONS.find((m) => m.value === filterMimeGroup)?.label ||
                      'All Formats'}
                  </Text>
                  <ChevronDown size={14} color="#64748B" />
                </TouchableOpacity>
              </View>

              {filterDropdown === 'priority' && (
                <View style={styles.dropdownMenu}>
                  <TouchableOpacity
                    style={styles.dropdownOption}
                    onPress={() => {
                      setFilterPriority('');
                      setFilterDropdown(null);
                    }}
                  >
                    <Text style={styles.dropdownOptionText}>All Priorities</Text>
                  </TouchableOpacity>
                  {Object.entries(PRIORITY_META).map(([k, cfg]) => (
                    <TouchableOpacity
                      key={k}
                      style={styles.dropdownOption}
                      onPress={() => {
                        setFilterPriority(k);
                        setFilterDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{cfg.label}</Text>
                      {filterPriority === k && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {filterDropdown === 'mime' && (
                <View style={styles.dropdownMenu}>
                  {MIME_GROUP_OPTIONS.map((m) => (
                    <TouchableOpacity
                      key={m.value || 'all'}
                      style={styles.dropdownOption}
                      onPress={() => {
                        setFilterMimeGroup(m.value);
                        setFilterDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{m.label}</Text>
                      {filterMimeGroup === m.value && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <TextInput
                style={styles.filterTextInput}
                placeholder="Filter by label..."
                placeholderTextColor="#94A3B8"
                value={filterLabel}
                onChangeText={setFilterLabel}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[styles.filterTextInput, { flex: 1 }]}
                  placeholder="From YYYY-MM-DD"
                  placeholderTextColor="#94A3B8"
                  value={dateFrom}
                  onChangeText={setDateFrom}
                />
                <TextInput
                  style={[styles.filterTextInput, { flex: 1 }]}
                  placeholder="To YYYY-MM-DD"
                  placeholderTextColor="#94A3B8"
                  value={dateTo}
                  onChangeText={setDateTo}
                />
              </View>

              {hasActiveFilters && (
                <TouchableOpacity style={styles.resetRoseBtn} onPress={clearAllFilters}>
                  <Text style={styles.resetRoseBtnText}>Reset Filters</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Breadcrumbs */}
          {viewMode === 'active' && selectedSpace && (
            <View style={styles.breadcrumbsWrap}>
              <TouchableOpacity
                style={[
                  styles.breadcrumbChip,
                  !currentFolderId && styles.breadcrumbChipActive,
                ]}
                onPress={() => setCurrentFolderId(null)}
              >
                <Text
                  style={[
                    styles.breadcrumbText,
                    !currentFolderId && styles.breadcrumbTextActive,
                  ]}
                >
                  {selectedSpace.name}
                </Text>
              </TouchableOpacity>
              {breadcrumbs.map((b) => {
                const active = Number(currentFolderId) === Number(b.id);
                return (
                  <React.Fragment key={b.id}>
                    <ChevronRight size={13} color="#5B6573" />
                    <TouchableOpacity
                      style={[styles.breadcrumbChip, active && styles.breadcrumbChipActive]}
                      onPress={() => setCurrentFolderId(b.id)}
                    >
                      <Text
                        style={[
                          styles.breadcrumbText,
                          active && styles.breadcrumbTextActive,
                        ]}
                      >
                        {b.name}
                      </Text>
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })}
            </View>
          )}
        </View>

        {/* ================= CONTENT AREA (FOLDERS + GRID/LIST DOCS) ================= */}
        {errorMsg ? (
          <View style={[styles.emptyCard, { borderColor: '#FECDD3' }]}>
            <AlertTriangle size={28} color="#E11D48" />
            <Text style={styles.emptyTitle}>Something went wrong</Text>
            <Text style={styles.emptyDesc}>{errorMsg}</Text>
            <TouchableOpacity
              style={[styles.emptyCtaBtn, { backgroundColor: '#17365D' }]}
              onPress={() => loadContents(currentCompanyId)}
            >
              <RefreshCw size={13} color="#FFFFFF" />
              <Text style={styles.emptyCtaText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : loadingItems ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator size="large" color="#2878C7" />
            <Text style={styles.emptyDesc}>Loading repository items...</Text>
          </View>
        ) : folders.length === 0 && documents.length === 0 ? (
          hasActiveFilters ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Search size={22} color="#2878C7" />
              </View>
              <Text style={styles.emptyTitle}>No matching documents found</Text>
              <Text style={styles.emptyDesc}>
                Try adjusting your search keywords, classification filter, or date range.
              </Text>
              <TouchableOpacity style={styles.emptyCtaBtn} onPress={clearAllFilters}>
                <Text style={styles.emptyCtaText}>Clear Search &amp; Filters</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Folder size={22} color="#2878C7" />
              </View>
              <Text style={styles.emptyTitle}>
                {viewMode === 'trash'
                  ? 'Trash is empty'
                  : viewMode === 'archived'
                    ? 'No archived documents'
                    : 'This folder is empty'}
              </Text>
              <Text style={styles.emptyDesc}>
                {viewMode === 'active'
                  ? 'Upload files here or create nested folders to organize your enterprise records.'
                  : 'Documents you archive or delete will appear here for recovery.'}
              </Text>
              {viewMode === 'active' && canWrite && selectedSpaceId && (
                <TouchableOpacity
                  style={styles.emptyCtaBtn}
                  onPress={() => setUploadModalOpen(true)}
                >
                  <Text style={styles.emptyCtaText}>Upload First Document</Text>
                </TouchableOpacity>
              )}
            </View>
          )
        ) : (
          <View style={{ gap: 12 }}>
            {/* Folders */}
            {folders.map((folder) => (
              <TouchableOpacity
                key={`fld-${folder.id}`}
                style={styles.folderCard}
                onPress={() => setCurrentFolderId(folder.id)}
                activeOpacity={0.82}
              >
                <View style={styles.folderIconSquare}>
                  <Folder size={17} color="#D97706" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.folderTitle} numberOfLines={1}>
                    {folder.name}
                  </Text>
                  <Text style={styles.folderSub}>
                    {folder.subfolder_count || 0} folders • {folder.doc_count || 0} files
                  </Text>
                </View>
                {(canUpdate || canDelete) && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {canUpdate && (
                      <TouchableOpacity
                        style={styles.folderRenamePill}
                        onPress={() => {
                          setRenamingFolder(folder);
                          setFolderNameInput(folder.name);
                          setFolderModalOpen(true);
                        }}
                      >
                        <Text style={styles.folderRenameText}>Rename</Text>
                      </TouchableOpacity>
                    )}
                    {canDelete && (
                      <TouchableOpacity
                        style={{ padding: 5 }}
                        onPress={() => handleDeleteFolder(folder)}
                      >
                        <Trash2 size={15} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </TouchableOpacity>
            ))}

            {/* Documents Grid View */}
            {documents.length > 0 &&
              layoutMode === 'grid' &&
              documents.map((doc) => {
                const vis = getFileVisual(doc.extension, doc.mime_type);
                const FileIcon = vis.Icon;
                return (
                  <TouchableOpacity
                    key={doc.id}
                    style={styles.docGridCard}
                    onPress={() => openDocumentDetail(doc.id)}
                    activeOpacity={0.85}
                  >
                    <View style={styles.docGridTopRow}>
                      <View style={[styles.docTypeSquare, { backgroundColor: vis.bg }]}>
                        <FileIcon size={19} color={vis.color} />
                      </View>
                      <View style={styles.docBadgesWrap}>
                        <ClassificationBadge level={doc.classification_key} />
                        <PriorityBadge priority={doc.priority} />
                      </View>
                    </View>

                    <View style={{ gap: 2 }}>
                      <Text style={styles.docCardTitle} numberOfLines={1}>
                        {doc.title || doc.original_filename}
                      </Text>
                      <Text style={styles.docCardSub} numberOfLines={1}>
                        {doc.doc_code} • {doc.original_filename} • {formatBytes(doc.size_bytes)}
                      </Text>
                    </View>

                    {Array.isArray(doc.labels) && doc.labels.length > 0 && (
                      <View style={styles.labelsRow}>
                        {doc.labels.slice(0, 3).map((lbl, idx) => (
                          <View key={idx} style={styles.labelChip}>
                            <Text style={styles.labelChipText}>#{lbl}</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    <View style={styles.docGridFooter}>
                      <ScanBadge scanStatus={doc.scan_status} />
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <TouchableOpacity
                          style={styles.footerIconBtn}
                          onPress={() => openDocumentDetail(doc.id)}
                        >
                          <Eye size={14} color="#5B6573" />
                        </TouchableOpacity>
                        {viewMode === 'active' && (
                          <>
                            {canUpdate && (
                              <TouchableOpacity
                                style={styles.footerIconBtn}
                                onPress={async () => {
                                  await archiveDocumentApi(doc.id, true, currentCompanyId);
                                  loadContents(currentCompanyId, true);
                                  loadOverview(currentCompanyId, true);
                                }}
                              >
                                <Archive size={14} color="#5B6573" />
                              </TouchableOpacity>
                            )}
                            {canDelete && (
                              <TouchableOpacity
                                style={styles.footerIconBtn}
                                onPress={async () => {
                                  await trashDocumentApi(doc.id, currentCompanyId);
                                  loadContents(currentCompanyId, true);
                                  loadOverview(currentCompanyId, true);
                                }}
                              >
                                <Trash2 size={14} color="#5B6573" />
                              </TouchableOpacity>
                            )}
                          </>
                        )}
                        {(viewMode === 'archived' || viewMode === 'trash') && (
                          <>
                            <TouchableOpacity
                              style={styles.restoreMiniBtn}
                              onPress={async () => {
                                await restoreDocumentApi(doc.id, currentCompanyId);
                                loadContents(currentCompanyId, true);
                                loadOverview(currentCompanyId, true);
                              }}
                            >
                              <RotateCcw size={11} color="#047857" />
                              <Text style={styles.restoreMiniText}>Restore</Text>
                            </TouchableOpacity>
                            {viewMode === 'trash' && canDelete && (
                              <TouchableOpacity
                                style={styles.purgeMiniBtn}
                                onPress={async () => {
                                  await purgeDocumentApi(doc.id, currentCompanyId);
                                  loadContents(currentCompanyId, true);
                                  loadOverview(currentCompanyId, true);
                                }}
                              >
                                <Text style={styles.purgeMiniText}>Purge</Text>
                              </TouchableOpacity>
                            )}
                          </>
                        )}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}

            {/* Documents List View */}
            {documents.length > 0 && layoutMode === 'list' && (
              <View style={styles.listTableCard}>
                {documents.map((doc, idx) => (
                  <TouchableOpacity
                    key={doc.id}
                    style={[
                      styles.listTableRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: '#E2E8F0' },
                    ]}
                    onPress={() => openDocumentDetail(doc.id)}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={styles.docCardTitle} numberOfLines={1}>
                        {doc.title || doc.original_filename}
                      </Text>
                      <Text style={styles.docCardSub} numberOfLines={1}>
                        {doc.doc_code} • {doc.original_filename} • {formatBytes(doc.size_bytes)}
                      </Text>
                      <View style={styles.labelsRow}>
                        <ClassificationBadge level={doc.classification_key} />
                        <PriorityBadge priority={doc.priority} />
                        <ScanBadge scanStatus={doc.scan_status} />
                      </View>
                    </View>
                    <View style={{ gap: 6, alignItems: 'flex-end' }}>
                      <TouchableOpacity
                        style={styles.openListPill}
                        onPress={() => openDocumentDetail(doc.id)}
                      >
                        <Text style={styles.openListText}>Open</Text>
                      </TouchableOpacity>
                      {(viewMode === 'archived' || viewMode === 'trash') && (
                        <TouchableOpacity
                          style={styles.restoreMiniBtn}
                          onPress={async () => {
                            await restoreDocumentApi(doc.id, currentCompanyId);
                            loadContents(currentCompanyId, true);
                            loadOverview(currentCompanyId, true);
                          }}
                        >
                          <Text style={styles.restoreMiniText}>Restore</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* ================= UPLOAD DOCUMENTS MODAL (DOC-03) ================= */}
      <Modal
        visible={uploadModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setUploadModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={styles.docBadgeDark}>
                    <Text style={styles.docBadgeDarkText}>DOC-03</Text>
                  </View>
                  <Text style={styles.modalTitle}>Upload Documents to Private Vault</Text>
                </View>
                <Text style={styles.modalSub}>
                  Target space: {selectedSpace?.name || 'Current Space'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                disabled={uploading}
                onPress={() => setUploadModalOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ paddingHorizontal: 16 }}
              contentContainerStyle={{ paddingVertical: 14, gap: 12 }}
              keyboardShouldPersistTaps="handled"
            >
              <TouchableOpacity style={styles.uploadZone} onPress={handlePickUploadFiles}>
                <Upload size={26} color="#2878C7" />
                <Text style={styles.uploadZoneTitle}>
                  Tap to select up to 20 files from device
                </Text>
                <Text style={styles.uploadZoneSub}>
                  Executable files are blocked. Files are hashed (SHA-256) and malware-scanned in private vault.
                </Text>
              </TouchableOpacity>

              {uploadFiles.map((f, idx) => (
                <View key={`${f.name}-${idx}`} style={styles.pickedFileRow}>
                  <Text style={styles.pickedFileName} numberOfLines={1}>
                    {f.name} ({formatBytes(f.size)})
                  </Text>
                  <TouchableOpacity
                    onPress={() => setUploadFiles((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={15} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              ))}

              {uploadFiles.length <= 1 && (
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>Document Title (Optional)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Defaults to filename"
                    value={uploadTitle}
                    onChangeText={setUploadTitle}
                  />
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Classification Tier</Text>
                  <TouchableOpacity
                    style={styles.dropdownTrigger}
                    onPress={() =>
                      setUploadDropdown(
                        uploadDropdown === 'classification' ? null : 'classification'
                      )
                    }
                  >
                    <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                      {CLASSIFICATION_META[uploadClassification]?.label || 'Internal'}
                    </Text>
                    <ChevronDown size={15} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Priority</Text>
                  <TouchableOpacity
                    style={styles.dropdownTrigger}
                    onPress={() =>
                      setUploadDropdown(uploadDropdown === 'priority' ? null : 'priority')
                    }
                  >
                    <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                      {PRIORITY_META[uploadPriority]?.label || 'Medium'}
                    </Text>
                    <ChevronDown size={15} color="#64748B" />
                  </TouchableOpacity>
                </View>
              </View>

              {uploadDropdown === 'classification' && (
                <View style={styles.dropdownMenu}>
                  {Object.entries(CLASSIFICATION_META).map(([k, cfg]) => (
                    <TouchableOpacity
                      key={k}
                      style={[
                        styles.dropdownOption,
                        uploadClassification === k && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setUploadClassification(k);
                        setUploadDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{cfg.label}</Text>
                      {uploadClassification === k && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {uploadDropdown === 'priority' && (
                <View style={styles.dropdownMenu}>
                  {Object.entries(PRIORITY_META).map(([k, cfg]) => (
                    <TouchableOpacity
                      key={k}
                      style={[
                        styles.dropdownOption,
                        uploadPriority === k && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setUploadPriority(k);
                        setUploadDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>{cfg.label}</Text>
                      {uploadPriority === k && <Check size={14} color="#17365D" />}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Labels (comma separated)</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="e.g. compliance, q4-audit, hr-policy"
                  value={uploadLabels}
                  onChangeText={setUploadLabels}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Description</Text>
                <TextInput
                  style={[styles.formInput, styles.formTextarea]}
                  placeholder="Summary or context for reviewers and search..."
                  multiline
                  value={uploadDesc}
                  onChangeText={setUploadDesc}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Revision Notes</Text>
                <TextInput
                  style={styles.formInput}
                  value={uploadRevisionNotes}
                  onChangeText={setUploadRevisionNotes}
                />
              </View>

              {/* Custom Metadata Fields matching UploadDocumentModal.jsx */}
              <View style={{ gap: 8 }}>
                <View style={styles.navLabelRow}>
                  <Text style={styles.formLabel}>Custom Metadata Fields</Text>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
                    onPress={() => setMetaPairs((p) => [...p, { key: '', value: '' }])}
                  >
                    <Plus size={12} color="#2878C7" />
                    <Text style={styles.navNewLink}>Add Field</Text>
                  </TouchableOpacity>
                </View>
                {metaPairs.map((pair, idx) => (
                  <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TextInput
                      style={[styles.formInput, { flex: 1 }]}
                      placeholder="Key (e.g. Contract ID)"
                      value={pair.key}
                      onChangeText={(txt) =>
                        setMetaPairs((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, key: txt } : it))
                        )
                      }
                    />
                    <TextInput
                      style={[styles.formInput, { flex: 1 }]}
                      placeholder="Value"
                      value={pair.value}
                      onChangeText={(txt) =>
                        setMetaPairs((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, value: txt } : it))
                        )
                      }
                    />
                    {metaPairs.length > 1 && (
                      <TouchableOpacity
                        onPress={() =>
                          setMetaPairs((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={15} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setUploadModalOpen(false)}
                disabled={uploading}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.submitBtn, (uploading || uploadFiles.length === 0) && { opacity: 0.5 }]}
                onPress={handleUploadSubmit}
                disabled={uploading || uploadFiles.length === 0}
              >
                {uploading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>
                    Upload {uploadFiles.length || ''} File{uploadFiles.length === 1 ? '' : 's'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ================= NEW / RENAME FOLDER MODAL ================= */}
      <Modal
        visible={folderModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFolderModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={[styles.navLabelRow, { marginBottom: 10 }]}>
              <Text style={styles.promptTitle}>
                {renamingFolder ? 'Rename Folder' : 'Create Folder'}
              </Text>
              <TouchableOpacity onPress={() => setFolderModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.formInput, { marginBottom: 14 }]}
              placeholder="Folder name (e.g. Q4 Board Packets)"
              value={folderNameInput}
              onChangeText={setFolderNameInput}
            />
            <View style={styles.promptActionsRow}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setFolderModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleCreateOrRenameFolder}
                disabled={savingFolderOrTeam}
              >
                <Text style={styles.submitBtnText}>
                  {renamingFolder ? 'Save Name' : 'Create'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ================= CREATE TEAM SPACE MODAL ================= */}
      <Modal
        visible={teamModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTeamModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={[styles.navLabelRow, { marginBottom: 10 }]}>
              <Text style={styles.promptTitle}>Create Team Document Space</Text>
              <TouchableOpacity onPress={() => setTeamModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.formInput, { marginBottom: 10 }]}
              placeholder="Team Name (e.g. Security Engineering)"
              value={teamName}
              onChangeText={setTeamName}
            />
            <TextInput
              style={[styles.formInput, styles.formTextarea, { marginBottom: 14 }]}
              placeholder="Purpose of this team repository"
              multiline
              value={teamDesc}
              onChangeText={setTeamDesc}
            />
            <View style={styles.promptActionsRow}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setTeamModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleCreateTeamSpace}
                disabled={savingFolderOrTeam}
              >
                <Text style={styles.submitBtnText}>Create Team Space</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ================= DOCUMENT DETAIL MODAL (DOC-05 / DOC-06 / DOC-09 / DOC-11) ================= */}
      <DocumentDetailModal
        visible={detailModalOpen}
        docId={detailDocId}
        companyId={currentCompanyId}
        spaces={spaces}
        canUpdateGlobal={canUpdate}
        canDeleteGlobal={canDelete}
        onClose={() => setDetailModalOpen(false)}
        onRefreshParent={() => {
          loadOverview(currentCompanyId, true);
          loadContents(currentCompanyId, true);
        }}
      />

      {/* ================= ENTERPRISE GOVERNANCE SUB-SCREENS ================= */}
      <DocumentGovernanceModals
        activeScreen={govScreen}
        companyId={currentCompanyId}
        isAdmin={isAdmin}
        hasPermission={hasPermission}
        onClose={() => setGovScreen(null)}
        onOpenDocument={(id) => openDocumentDetail(id)}
        onPolicySaved={() => loadOverview(currentCompanyId, true)}
      />

      {/* ================= COMPANY SWITCHER MODAL ================= */}
      <Modal
        visible={isCompanyModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCompanyModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={[styles.navLabelRow, { marginBottom: 10 }]}>
              <Text style={styles.promptTitle}>Switch Workspace</Text>
              <TouchableOpacity onPress={() => setIsCompanyModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 250 }}>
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
  workspaceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  workspaceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  workspaceLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  workspaceName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
    flex: 1,
  },
  workspaceSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  workspaceSwitchText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2878C7',
  },
  scrollBody: {
    flex: 1,
    backgroundColor: '#F6F8FB',
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 34,
    gap: 14,
  },
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  headerTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  docBadgeDark: {
    backgroundColor: '#17365D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  docBadgeDarkText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  headerCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17212F',
  },
  headerActionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  headerBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  headerBtnOutlineText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17212F',
  },
  headerBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#17365D',
  },
  headerBtnPrimaryText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  navRailCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 14,
  },
  skeletonBar: {
    height: 32,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  navGroup: {
    gap: 4,
  },
  navLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  navSectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#5B6573',
    letterSpacing: 0.6,
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  navNewLink: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2878C7',
  },
  navEmptyHint: {
    fontSize: 11,
    color: '#5B6573',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  navRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  navRowBtnDarkActive: {
    backgroundColor: '#17365D',
  },
  navRowBtnBlueActive: {
    backgroundColor: '#2878C7',
  },
  navRowBtnRoseActive: {
    backgroundColor: '#E11D48',
  },
  navRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  navRowText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#17212F',
    flex: 1,
  },
  navCount: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#5B6573',
  },
  lifecycleSection: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
    gap: 4,
  },
  quotaSection: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
    gap: 6,
  },
  quotaHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  quotaLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17212F',
  },
  quotaPct: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17212F',
  },
  quotaBarTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
    overflow: 'hidden',
  },
  quotaBarFill: {
    height: '100%',
  },
  quotaCaption: {
    fontSize: 11,
    color: '#5B6573',
  },
  toolbarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 11,
    height: 40,
    backgroundColor: '#FFFFFF',
  },
  searchInput: {
    flex: 1,
    fontSize: 12,
    color: '#17212F',
    paddingVertical: 0,
  },
  toolbarBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  filtersToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  filtersToggleBtnActive: {
    borderColor: '#2878C7',
    backgroundColor: '#EFF6FF',
  },
  filtersToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B6573',
  },
  layoutSegment: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  layoutSegBtn: {
    padding: 8,
    backgroundColor: '#FFFFFF',
  },
  layoutSegBtnActive: {
    backgroundColor: '#17365D',
  },
  filtersExpanded: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
    gap: 8,
  },
  filterSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  filterSelectText: {
    fontSize: 12,
    color: '#17212F',
    fontWeight: '600',
    flex: 1,
  },
  filterTextInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: '#17212F',
  },
  resetRoseBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  resetRoseBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#E11D48',
  },
  breadcrumbsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    paddingTop: 4,
  },
  breadcrumbChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  breadcrumbChipActive: {
    backgroundColor: '#F6F8FB',
  },
  breadcrumbText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2878C7',
  },
  breadcrumbTextActive: {
    color: '#17365D',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 30,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: 12,
    color: '#5B6573',
    textAlign: 'center',
    lineHeight: 17,
  },
  emptyCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#2878C7',
    marginTop: 4,
  },
  emptyCtaText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  folderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
  },
  folderIconSquare: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
  },
  folderSub: {
    fontSize: 10.5,
    color: '#5B6573',
    marginTop: 1,
  },
  folderRenamePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#EFF6FF',
  },
  folderRenameText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#2878C7',
  },
  docGridCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 15,
    gap: 10,
  },
  docGridTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  docTypeSquare: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docBadgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 5,
    flex: 1,
  },
  docCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#17212F',
  },
  docCardSub: {
    fontSize: 11,
    color: '#5B6573',
  },
  labelsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  labelChip: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  labelChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#5B6573',
  },
  docGridFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
  },
  footerIconBtn: {
    padding: 6,
    borderRadius: 8,
  },
  restoreMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  restoreMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  purgeMiniBtn: {
    backgroundColor: '#FFF1F2',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  purgeMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#BE123C',
  },
  listTableCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  listTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    gap: 10,
  },
  openListPill: {
    backgroundColor: '#F6F8FB',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  openListText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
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
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F6F8FB',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    gap: 10,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    flexShrink: 1,
  },
  modalSub: {
    fontSize: 11.5,
    color: '#5B6573',
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  uploadZone: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    backgroundColor: '#F6F8FB',
    gap: 6,
  },
  uploadZoneTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17212F',
  },
  uploadZoneSub: {
    fontSize: 11,
    color: '#5B6573',
    textAlign: 'center',
  },
  pickedFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  pickedFileName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#17212F',
    flex: 1,
    marginRight: 8,
  },
  formGroup: {
    gap: 5,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  formInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 12.5,
    color: '#17212F',
  },
  formTextarea: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  dropdownTriggerText: {
    fontSize: 12.5,
    color: '#17212F',
    fontWeight: '600',
    flex: 1,
  },
  dropdownMenu: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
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
    color: '#17212F',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    padding: 15,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  promptActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B6573',
  },
  submitBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  centerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 18,
  },
  promptCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
  },
  promptTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#17212F',
  },
});
