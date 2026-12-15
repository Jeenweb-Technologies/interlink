import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Clipboard,
  Platform,
  RefreshControl,
  Switch,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Stop, Rect } from 'react-native-svg';
import {
  BookOpen,
  Search,
  X,
  Plus,
  Building,
  ChevronDown,
  ChevronRight,
  Check,
  Layers,
  Tag,
  Pin,
  Eye,
  ThumbsUp,
  ThumbsDown,
  Share2,
  Mail,
  Pencil,
  RotateCcw,
  RefreshCw,
  SlidersHorizontal,
  Lock,
  Globe,
  AlertTriangle,
  Clock,
  FolderOpen,
  Sparkles,
  History,
  MessageSquare,
  Users,
  Laptop,
  GraduationCap,
  Settings,
  Star,
  ClipboardCheck,
  ArrowLeft,
} from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { usePermissionStore } from '../../store/permissionStore';
import { useAuthStore } from '../../store/authStore';
import {
  fetchCompanies,
  switchCompanyApi,
  fetchDepartments,
  fetchUserTypes,
  CompanyItem,
  DepartmentItem,
  UserTypeItem,
} from '../../api/masterApi';
import { getAvailableUsersForChat, ChatDirectoryUser } from '../../api/chatApi';
import {
  fetchKbHome,
  searchKbArticlesApi,
  fetchKbTemplatesApi,
  fetchKbArticleById,
  fetchKbArticleVersionApi,
  restoreKbArticleVersionApi,
  createKbCategoryApi,
  createKbCollectionApi,
  createKbArticleApi,
  updateKbArticleApi,
  archiveKbArticleApi,
  restoreKbArticleApi,
  submitKbFeedbackApi,
  resolveKbFeedbackApi,
  generateKbShareLinkApi,
  shareKbArticleEmailApi,
  fetchKbReviewQueueApi,
  fetchKbReviewDetailApi,
  approveKbReviewApi,
  requestKbReviewChangesApi,
  addKbReviewCommentApi,
  resolveKbReviewCommentApi,
  fetchKbStaleAlertsApi,
  triggerKbStaleScanApi,
  snoozeKbStaleAlertApi,
  resolveKbStaleAlertApi,
  KbCategory,
  KbCollection,
  KbTemplate,
  KbLabel,
  KbAclTarget,
  KbArticle,
  KbArticleVersion,
  KbFeedbackItem,
  KbStaleAlert,
  KbHomeStats,
  KbFaqItem,
  KbReviewItem,
  KbReviewDetailResponse,
} from '../../api/knowledgeBaseApi';

type KbViewTab = 'home' | 'browse';
type KbHighlightTab = 'pinned' | 'popular' | 'recent' | 'faqs';

const PRIORITY_META: Record<string, { label: string; bg: string; text: string; border: string }> = {
  urgent: { label: 'Urgent', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
  high: { label: 'High', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  medium: { label: 'Medium', bg: '#EFF6FF', text: '#2878C7', border: '#BFDBFE' },
  low: { label: 'Low', bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0' },
};

const STATUS_META: Record<string, { label: string; bg: string; text: string; border: string }> = {
  published: { label: 'Published', bg: '#ECFDF5', text: '#15803D', border: '#BBF7D0' },
  in_review: { label: 'In Review', bg: '#EEF2FF', text: '#4338CA', border: '#C7D2FE' },
  changes_requested: { label: 'Changes Req.', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  draft: { label: 'Draft', bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' },
  archived: { label: 'Archived', bg: '#E2E8F0', text: '#64748B', border: '#CBD5E1' },
};

const VISIBILITY_OPTIONS = [
  { value: 'company', label: 'Company-Wide (Active Company)' },
  { value: 'organization', label: 'All Organization (Multi-Company)' },
  { value: 'department', label: 'Specific Departments Only' },
  { value: 'user_types', label: 'Specific User Roles Only' },
  { value: 'restricted', label: 'Strictly Restricted (Selected Users/Teams)' },
];

const SORT_OPTIONS = [
  { value: 'relevance', label: 'Relevance / Recent' },
  { value: 'helpful', label: 'Most Helpful' },
  { value: 'priority', label: 'Highest Priority' },
  { value: 'views', label: 'Most Viewed' },
];

const STATUS_FILTER_OPTIONS = [
  { value: 'published', label: 'Published' },
  { value: 'all', label: 'All Visible States' },
  { value: 'draft', label: 'Drafts' },
  { value: 'in_review', label: 'In Review' },
  { value: 'changes_requested', label: 'Changes Requested' },
  { value: 'archived', label: 'Archived' },
];

const PRIORITY_FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

const TYPE_FILTER_OPTIONS: { value: 'all' | 'article' | 'faq'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'article', label: 'Articles' },
  { value: 'faq', label: 'FAQs' },
];

const REASON_CODE_OPTIONS = [
  { value: 'outdated', label: 'Outdated' },
  { value: 'unclear', label: 'Unclear' },
  { value: 'incomplete', label: 'Missing Details' },
  { value: 'incorrect', label: 'Incorrect' },
  { value: 'other', label: 'Other' },
];

// Matches kbTokens.js LABEL_PALETTE
const LABEL_PALETTE: KbLabel[] = [
  { name: 'Policy', color: '#17365D' },
  { name: 'Verified', color: '#059669' },
  { name: 'Onboarding', color: '#2878C7' },
  { name: 'Compliance', color: '#DC2626' },
  { name: 'Quick Fix', color: '#7C3AED' },
  { name: 'Internal Only', color: '#D97706' },
];

const ACCENT_COLORS = ['#2878C7', '#17365D', '#059669', '#7C3AED', '#DC2626', '#D97706', '#0D9488'];

const stripHtml = (html?: string): string => {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const computeSimpleLineDiff = (oldText = '', newText = '') => {
  const oldLines = String(oldText || '')
    .split(/\.\s+|\n/)
    .filter(Boolean);
  const newLines = String(newText || '')
    .split(/\.\s+|\n/)
    .filter(Boolean);
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  return {
    removed: oldLines.filter((l) => !newSet.has(l)),
    added: newLines.filter((l) => !oldSet.has(l)),
  };
};

const addDaysYmd = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const VISIBILITY_LABELS: Record<string, string> = {
  company: 'Company',
  organization: 'Organization',
  department: 'Department',
  user_types: 'User Types',
  restricted: 'Restricted',
};

const renderCategoryIcon = (cat: KbCategory, size = 18, color = '#FFFFFF') => {
  const iconStr = String(cat.icon || '').toLowerCase();
  const nameStr = String(cat.name || '').toLowerCase();
  if (iconStr.includes('user') || nameStr.includes('hr') || nameStr.includes('people')) {
    return <Users size={size} color={color} />;
  }
  if (
    iconStr.includes('laptop') ||
    iconStr.includes('code') ||
    iconStr.includes('chip') ||
    nameStr.includes('it') ||
    nameStr.includes('engineering')
  ) {
    return <Laptop size={size} color={color} />;
  }
  if (
    iconStr.includes('grad') ||
    nameStr.includes('onboard') ||
    nameStr.includes('train')
  ) {
    return <GraduationCap size={size} color={color} />;
  }
  if (
    iconStr.includes('gear') ||
    iconStr.includes('cog') ||
    iconStr.includes('wrench') ||
    nameStr.includes('operation') ||
    nameStr.includes('sop')
  ) {
    return <Settings size={size} color={color} />;
  }
  return <BookOpen size={size} color={color} />;
};

export const KnowledgeBaseScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { activeCompanyId, activeCompany, user, switchCompany: storeSwitchCompany } = useAuthStore();
  const { hasPermission, isAdmin } = usePermissionStore();

  const canReadKb = hasPermission('knowledge_base', 'read');

  const modalBottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 10;

  // Company switcher & reference data
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(
    activeCompanyId || user?.company_id || 1
  );
  const [templates, setTemplates] = useState<KbTemplate[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [userTypes, setUserTypes] = useState<UserTypeItem[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<ChatDirectoryUser[]>([]);

  // Home state
  const [viewTab, setViewTab] = useState<KbViewTab>('home');
  const [homeHighlightTab, setHomeHighlightTab] = useState<'highlights' | 'faqs'>('highlights');
  const [heroSearchText, setHeroSearchText] = useState('');
  const [heroInstantResults, setHeroInstantResults] = useState<KbArticle[] | null>(null);
  const [heroSearching, setHeroSearching] = useState(false);
  const [loadingHome, setLoadingHome] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [homeError, setHomeError] = useState('');

  const [stats, setStats] = useState<KbHomeStats>({});
  const [categories, setCategories] = useState<KbCategory[]>([]);
  const [collections, setCollections] = useState<KbCollection[]>([]);
  const [pinned, setPinned] = useState<KbArticle[]>([]);
  const [popular, setPopular] = useState<KbArticle[]>([]);
  const [recent, setRecent] = useState<KbArticle[]>([]);
  const [faqs, setFaqs] = useState<KbArticle[]>([]);

  // Search & Browse filters (mirrors KnowledgeBrowserPage.jsx)
  const [searchQuery, setSearchQuery] = useState('');
  const [browseArticles, setBrowseArticles] = useState<KbArticle[]>([]);
  const [loadingBrowse, setLoadingBrowse] = useState(false);
  const [filterCategoryId, setFilterCategoryId] = useState('');
  const [filterCollectionId, setFilterCollectionId] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'article' | 'faq'>('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterStatus, setFilterStatus] = useState('published');
  const [filterSort, setFilterSort] = useState('relevance');
  const [filterTag, setFilterTag] = useState('');
  const [filterMineOnly, setFilterMineOnly] = useState(false);
  const [filterStaleOnly, setFilterStaleOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [browseDropdown, setBrowseDropdown] = useState<
    'category' | 'collection' | 'status' | 'type' | 'priority' | 'sort' | null
  >(null);

  // Reader modal state (mirrors ArticleViewPage.jsx)
  const [readerOpen, setReaderOpen] = useState(false);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerArticle, setReaderArticle] = useState<KbArticle | null>(null);
  const [readerCollections, setReaderCollections] = useState<KbCollection[]>([]);
  const [readerFeedbackLog, setReaderFeedbackLog] = useState<KbFeedbackItem[]>([]);
  const [readerVersions, setReaderVersions] = useState<KbArticleVersion[]>([]);
  const [readerStaleAlerts, setReaderStaleAlerts] = useState<KbStaleAlert[]>([]);
  const [readerCaps, setReaderCaps] = useState<{ canEdit?: boolean; canReview?: boolean }>({});
  const [openFaqIdx, setOpenFaqIdx] = useState<Record<number, boolean>>({ 0: true });
  const [feedbackHelpful, setFeedbackHelpful] = useState<boolean | null>(null);
  const [feedbackReason, setFeedbackReason] = useState('unclear');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  // Version history modal inside Reader
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [inspectedVersion, setInspectedVersion] = useState<KbArticleVersion | null>(null);
  const [loadingVersion, setLoadingVersion] = useState(false);

  // Email Share Modal (mirrors KbEmailShareModal.jsx)
  const [emailModalArticle, setEmailModalArticle] = useState<KbArticle | null>(null);
  const [emailRecipients, setEmailRecipients] = useState<string[]>([]);
  const [emailManualInput, setEmailManualInput] = useState('');
  const [emailUserSearch, setEmailUserSearch] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailNote, setEmailNote] = useState('');
  const [emailIncludeExcerpt, setEmailIncludeExcerpt] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Create/Edit Article Modal State (mirrors ArticleEditorPage.jsx)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingArticleId, setEditingArticleId] = useState<number | null>(null);
  const [editorDropdown, setEditorDropdown] = useState<
    'category' | 'priority' | 'visibility' | 'owner' | 'interval' | null
  >(null);
  const [artTitle, setArtTitle] = useState('');
  const [artSummary, setArtSummary] = useState('');
  const [artType, setArtType] = useState<'article' | 'faq'>('article');
  const [artTemplateId, setArtTemplateId] = useState('');
  const [artCategoryId, setArtCategoryId] = useState('');
  const [artCollectionIds, setArtCollectionIds] = useState<number[]>([]);
  const [artPriority, setArtPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [artOwnerId, setArtOwnerId] = useState<string>('');
  const [artReviewIntervalDays, setArtReviewIntervalDays] = useState<number>(90);
  const [artNextReviewDate, setArtNextReviewDate] = useState<string>(() => addDaysYmd(90));
  const [artVisibility, setArtVisibility] = useState('company');
  const [artAclTargets, setArtAclTargets] = useState<KbAclTarget[]>([]);
  const [artBodyText, setArtBodyText] = useState('');
  const [artFaqItems, setArtFaqItems] = useState<KbFaqItem[]>([{ question: '', answer: '' }]);
  const [artTags, setArtTags] = useState<string[]>([]);
  const [artTagInput, setArtTagInput] = useState('');
  const [artLabels, setArtLabels] = useState<KbLabel[]>([]);
  const [artPinned, setArtPinned] = useState(false);
  const [artChangeSummary, setArtChangeSummary] = useState('');
  const [savingArticle, setSavingArticle] = useState(false);

  // Taxonomy modals (Category & Collection with Accent Colors)
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catColor, setCatColor] = useState('#2878C7');
  const [colModalOpen, setColModalOpen] = useState(false);
  const [colName, setColName] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colColor, setColColor] = useState('#17365D');
  const [savingTax, setSavingTax] = useState(false);

  // Review Queue & Content Health Modal (mirrors ReviewQueuePage.jsx)
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewHealthTab, setReviewHealthTab] = useState<'reviews' | 'stale'>('reviews');
  const [reviewStatusFilter, setReviewStatusFilter] = useState<'pending' | 'changes_requested' | 'approved' | 'all'>('pending');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewsList, setReviewsList] = useState<KbReviewItem[]>([]);
  const [selectedReviewId, setSelectedReviewId] = useState<number | null>(null);
  const [reviewDetail, setReviewDetail] = useState<KbReviewDetailResponse | null>(null);
  const [loadingReviewDetail, setLoadingReviewDetail] = useState(false);
  const [reviewDecisionNote, setReviewDecisionNote] = useState('');
  const [reviewCommentText, setReviewCommentText] = useState('');
  const [reviewSectionRef, setReviewSectionRef] = useState('');
  const [processingReview, setProcessingReview] = useState(false);
  const [staleAlerts, setStaleAlerts] = useState<KbStaleAlert[]>([]);
  const [loadingStale, setLoadingStale] = useState(false);

  useEffect(() => {
    if (activeCompanyId && activeCompanyId !== currentCompanyId) {
      setCurrentCompanyId(activeCompanyId);
    }
  }, [activeCompanyId, currentCompanyId]);

  useEffect(() => {
    if (route.params?.openCreate) {
      openCreateEditor();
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

  const canWrite = Boolean(isAdmin || stats.canWrite || hasPermission('knowledge_base', 'write'));
  const canReview = Boolean(isAdmin || stats.canReview || hasPermission('knowledge_base', 'update'));

  const loadHomeData = useCallback(async (compId: number, silent = false) => {
    if (!silent) setLoadingHome(true);
    setHomeError('');
    try {
      const [homeRes, compRes, tplRes, deptRes, utRes, usrRes] = await Promise.all([
        fetchKbHome(compId).catch(() => null),
        fetchCompanies().catch(() => null),
        fetchKbTemplatesApi(compId).catch(() => null),
        fetchDepartments().catch(() => null),
        fetchUserTypes().catch(() => null),
        getAvailableUsersForChat(compId).catch(() => null),
      ]);

      if (compRes?.success && Array.isArray((compRes as any).companies)) {
        setCompanies((compRes as any).companies);
      } else if (compRes?.success && Array.isArray((compRes as any).data)) {
        setCompanies((compRes as any).data);
      }

      if (tplRes?.success && Array.isArray(tplRes.templates)) {
        setTemplates(tplRes.templates);
      }
      if (deptRes?.success) {
        const dList = (deptRes as any).departments || deptRes.data || [];
        setDepartments(Array.isArray(dList) ? dList : []);
      }
      if (utRes?.success) {
        const utList = (utRes as any).userTypes || utRes.data || [];
        setUserTypes(Array.isArray(utList) ? utList : []);
      }
      if (usrRes?.success) {
        const uList = usrRes.users || (usrRes.data as any)?.users || [];
        setDirectoryUsers(Array.isArray(uList) ? uList : []);
      }

      if (homeRes?.success) {
        setStats(homeRes.stats || {});
        setCategories(homeRes.categories || []);
        setCollections(homeRes.collections || []);
        setPinned(homeRes.pinned || []);
        setPopular(homeRes.popular || []);
        setRecent(homeRes.recent || []);
        setFaqs(homeRes.faqs || []);
      } else {
        setHomeError(homeRes?.message || 'Unable to load Knowledge Base Center.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load Knowledge Base Center.';
      setHomeError(msg);
    } finally {
      setLoadingHome(false);
      setRefreshing(false);
    }
  }, []);

  const loadBrowseArticles = useCallback(
    async (compId: number) => {
      setLoadingBrowse(true);
      try {
        const res = await searchKbArticlesApi(
          {
            q: searchQuery.trim() || undefined,
            categoryId: filterCategoryId || undefined,
            collectionId: filterCollectionId || undefined,
            articleType: filterType !== 'all' ? filterType : undefined,
            priority: filterPriority !== 'all' ? filterPriority : undefined,
            status: filterStatus,
            includeDrafts: filterStatus !== 'published' ? 'true' : undefined,
            tag: filterTag.trim() || undefined,
            ownerId: filterMineOnly && user?.id ? user.id : undefined,
            staleOnly: filterStaleOnly ? 'true' : undefined,
            sort: filterSort,
            limit: 50,
          },
          compId
        );
        if (res.success && Array.isArray(res.articles)) {
          setBrowseArticles(res.articles);
        } else {
          setBrowseArticles([]);
        }
      } finally {
        setLoadingBrowse(false);
      }
    },
    [
      searchQuery,
      filterCategoryId,
      filterCollectionId,
      filterType,
      filterPriority,
      filterStatus,
      filterTag,
      filterMineOnly,
      filterStaleOnly,
      filterSort,
      user?.id,
    ]
  );

  useEffect(() => {
    if (!canReadKb) return;
    loadHomeData(currentCompanyId);
  }, [canReadKb, currentCompanyId, loadHomeData]);

  useEffect(() => {
    if (!canReadKb) return;
    if (viewTab === 'browse') {
      const timer = setTimeout(() => {
        loadBrowseArticles(currentCompanyId);
      }, 220);
      return () => clearTimeout(timer);
    }
  }, [canReadKb, viewTab, currentCompanyId, loadBrowseArticles]);

  useEffect(() => {
    if (!canReadKb || viewTab !== 'home') return;
    if (!heroSearchText.trim()) {
      setHeroInstantResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      setHeroSearching(true);
      try {
        const res = await searchKbArticlesApi(
          { q: heroSearchText.trim(), limit: 6 },
          currentCompanyId
        );
        if (res.success && Array.isArray(res.articles)) {
          setHeroInstantResults(res.articles);
        } else {
          setHeroInstantResults([]);
        }
      } catch {
        setHeroInstantResults([]);
      } finally {
        setHeroSearching(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [canReadKb, viewTab, heroSearchText, currentCompanyId]);

  const onRefresh = () => {
    setRefreshing(true);
    loadHomeData(currentCompanyId, true);
    if (viewTab === 'browse') loadBrowseArticles(currentCompanyId);
  };

  const handleSelectCompany = async (comp: CompanyItem) => {
    setCurrentCompanyId(comp.id);
    setIsCompanyModalOpen(false);
    await switchCompanyApi(comp.id).catch(() => null);
    await storeSwitchCompany(comp.id).catch(() => null);
  };

  const openArticleReader = async (articleId: number) => {
    setReaderOpen(true);
    setReaderLoading(true);
    setOpenFaqIdx({ 0: true });
    setFeedbackHelpful(null);
    setFeedbackComment('');
    setVersionsOpen(false);
    setInspectedVersion(null);
    try {
      const res = await fetchKbArticleById(articleId, true, currentCompanyId);
      if (res.success && res.article) {
        setReaderArticle(res.article);
        setReaderCollections(res.collections || []);
        setReaderFeedbackLog(res.feedback || []);
        setReaderVersions(res.versions || []);
        setReaderStaleAlerts(res.stale_alerts || []);
        setReaderCaps(res.capabilities || {});
        if (res.my_feedback) {
          setFeedbackHelpful(Boolean(res.my_feedback.is_helpful));
          setFeedbackReason(res.my_feedback.reason_code || 'unclear');
          setFeedbackComment(res.my_feedback.comment || '');
        }
      } else {
        Alert.alert('Access Notice', res.message || 'Unable to load article.');
        setReaderOpen(false);
      }
    } finally {
      setReaderLoading(false);
    }
  };

  const openCreateEditor = async (articleToEdit?: KbArticle) => {
    setEditorDropdown(null);
    setArtTagInput('');
    if (articleToEdit) {
      setEditingArticleId(articleToEdit.id);
      setEditorOpen(true);
      // Fetch full details (including collections & permissions ACL)
      const fullRes = await fetchKbArticleById(articleToEdit.id, false, currentCompanyId).catch(() => null);
      const a = fullRes?.article || articleToEdit;
      setArtTitle(a.title || '');
      setArtSummary(a.summary || '');
      setArtType(a.article_type === 'faq' ? 'faq' : 'article');
      setArtTemplateId('');
      setArtCategoryId(a.category_id ? String(a.category_id) : '');
      setArtCollectionIds((fullRes?.collections || []).map((c) => c.id));
      setArtPriority((a.priority as any) || 'medium');
      setArtOwnerId(String(a.owner_id || user?.id || ''));
      setArtReviewIntervalDays(Number(a.review_interval_days || 90));
      setArtNextReviewDate(
        a.next_review_date ? String(a.next_review_date).slice(0, 10) : addDaysYmd(90)
      );
      setArtVisibility(a.visibility || 'company');
      setArtAclTargets(fullRes?.permissions || []);
      setArtBodyText(stripHtml(a.content_html || a.content_text || ''));
      setArtFaqItems(
        Array.isArray(a.faq_items) && a.faq_items.length > 0
          ? a.faq_items
          : [{ question: '', answer: '' }]
      );
      setArtTags(Array.isArray(a.tags) ? a.tags : []);
      setArtLabels(
        Array.isArray(a.labels)
          ? a.labels.map((l) =>
              typeof l === 'string'
                ? LABEL_PALETTE.find((p) => p.name === l) || { name: l, color: '#17365D' }
                : l
            )
          : []
      );
      setArtPinned(Boolean(a.is_pinned));
      setArtChangeSummary('');
    } else {
      setEditingArticleId(null);
      setArtTitle('');
      setArtSummary('');
      setArtType('article');
      setArtTemplateId('');
      setArtCategoryId(categories[0] ? String(categories[0].id) : '');
      setArtCollectionIds([]);
      setArtPriority('medium');
      setArtOwnerId(String(user?.id || ''));
      setArtReviewIntervalDays(90);
      setArtNextReviewDate(addDaysYmd(90));
      setArtVisibility('company');
      setArtAclTargets([]);
      setArtBodyText('');
      setArtFaqItems([{ question: '', answer: '' }]);
      setArtTags([]);
      setArtLabels([]);
      setArtPinned(false);
      setArtChangeSummary('');
      setEditorOpen(true);
    }
  };

  const handleApplyTemplate = (tpl: KbTemplate) => {
    setArtTemplateId(String(tpl.id));
    setArtType(tpl.article_type === 'faq' ? 'faq' : 'article');
    if (tpl.content_html) setArtBodyText(stripHtml(tpl.content_html));
    if (Array.isArray(tpl.faq_items) && tpl.faq_items.length > 0) setArtFaqItems(tpl.faq_items);
    if (Array.isArray(tpl.default_tags)) setArtTags(tpl.default_tags);
    if (tpl.default_priority) setArtPriority(tpl.default_priority as any);
    if (tpl.default_category_id) setArtCategoryId(String(tpl.default_category_id));
    Alert.alert('Template Applied', `Applied "${tpl.name}" template.`);
  };

  const handleAddTagChip = () => {
    const clean = artTagInput.trim().toLowerCase().replace(/^#/, '');
    if (!clean) return;
    if (!artTags.includes(clean)) {
      setArtTags((prev) => [...prev, clean]);
    }
    setArtTagInput('');
  };

  const handleToggleLabel = (lbl: KbLabel) => {
    const exists = artLabels.some((l) => l.name === lbl.name);
    if (exists) {
      setArtLabels((prev) => prev.filter((l) => l.name !== lbl.name));
    } else {
      setArtLabels((prev) => [...prev, lbl]);
    }
  };

  const handleToggleAcl = (targetType: 'department' | 'user_type' | 'user', targetId: number) => {
    const numId = Number(targetId);
    const exists = artAclTargets.some(
      (p) => p.target_type === targetType && Number(p.target_id) === numId
    );
    if (exists) {
      setArtAclTargets((prev) =>
        prev.filter((p) => !(p.target_type === targetType && Number(p.target_id) === numId))
      );
    } else {
      setArtAclTargets((prev) => [
        ...prev,
        { target_type: targetType, target_id: numId, access_level: 'view' },
      ]);
    }
  };

  const handleSaveArticle = async (targetStatus: 'draft' | 'in_review' | 'published') => {
    if (!artTitle.trim()) {
      Alert.alert('Required', 'Article title is required.');
      return;
    }

    const htmlBody = artBodyText
      .trim()
      .split(/\n{2,}/)
      .filter(Boolean)
      .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
      .join('');

    const cleanedFaqs =
      artType === 'faq'
        ? artFaqItems.filter((f) => f.question.trim() || f.answer.trim())
        : null;

    const payload = {
      title: artTitle.trim(),
      summary: artSummary.trim(),
      article_type: artType,
      category_id: artCategoryId ? Number(artCategoryId) : null,
      template_id: artTemplateId ? Number(artTemplateId) : null,
      owner_id: artOwnerId ? Number(artOwnerId) : user?.id,
      content_html: htmlBody,
      faq_items: cleanedFaqs,
      tags: artTags,
      labels: artLabels,
      priority: artPriority,
      visibility: artVisibility,
      is_pinned: artPinned,
      review_interval_days: artReviewIntervalDays || 90,
      next_review_date: artNextReviewDate || undefined,
      status: targetStatus,
      collection_ids: artCollectionIds,
      permissions: artAclTargets,
      change_summary:
        artChangeSummary.trim() || (editingArticleId ? 'Updated article' : 'Initial draft'),
    };

    try {
      setSavingArticle(true);
      const res = editingArticleId
        ? await updateKbArticleApi(editingArticleId, payload, currentCompanyId)
        : await createKbArticleApi(payload, currentCompanyId);

      if (res.success) {
        Alert.alert(
          'Saved',
          targetStatus === 'published'
            ? 'Article published!'
            : targetStatus === 'in_review'
              ? 'Submitted for review!'
              : 'Draft saved!'
        );
        setEditorOpen(false);
        setReaderOpen(false);
        loadHomeData(currentCompanyId, true);
        if (viewTab === 'browse') loadBrowseArticles(currentCompanyId);
      } else {
        Alert.alert('Error', res.message || 'Failed to save article.');
      }
    } finally {
      setSavingArticle(false);
    }
  };

  const handleSubmitHelpful = async (helpful: boolean) => {
    if (!readerArticle) return;
    setFeedbackHelpful(helpful);
    if (!helpful) return;
    try {
      setSubmittingFeedback(true);
      const res = await submitKbFeedbackApi(readerArticle.id, { is_helpful: true }, currentCompanyId);
      if (res.success) {
        Alert.alert('Thank You', 'Marked article as helpful!');
        const ref = await fetchKbArticleById(readerArticle.id, false, currentCompanyId).catch(() => null);
        if (ref?.success && ref.article) {
          setReaderArticle(ref.article);
          setReaderFeedbackLog(ref.feedback || []);
        }
      }
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleSubmitNegativeFeedback = async () => {
    if (!readerArticle) return;
    try {
      setSubmittingFeedback(true);
      const res = await submitKbFeedbackApi(
        readerArticle.id,
        {
          is_helpful: false,
          reason_code: feedbackReason,
          comment: feedbackComment.trim(),
        },
        currentCompanyId
      );
      if (res.success) {
        Alert.alert('Feedback Recorded', 'Your feedback was sent to the article owner.');
        const ref = await fetchKbArticleById(readerArticle.id, false, currentCompanyId).catch(() => null);
        if (ref?.success && ref.article) {
          setReaderArticle(ref.article);
          setReaderFeedbackLog(ref.feedback || []);
        }
      } else {
        Alert.alert('Error', res.message || 'Failed to submit feedback.');
      }
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleResolveFeedback = async (fbId: number) => {
    if (!readerArticle) return;
    const res = await resolveKbFeedbackApi(fbId, currentCompanyId);
    if (res.success) {
      const ref = await fetchKbArticleById(readerArticle.id, false, currentCompanyId).catch(() => null);
      if (ref?.success && ref.article) {
        setReaderArticle(ref.article);
        setReaderFeedbackLog(ref.feedback || []);
      }
    }
  };

  const handleMarkReviewedInReader = async () => {
    if (!readerArticle) return;
    const alertItem = readerStaleAlerts[0];
    if (alertItem) {
      await resolveKbStaleAlertApi(alertItem.id, {}, currentCompanyId);
    } else {
      await updateKbArticleApi(
        readerArticle.id,
        { next_review_date: addDaysYmd(readerArticle.review_interval_days || 90), change_summary: 'Reviewed for freshness' },
        currentCompanyId
      );
    }
    Alert.alert('Updated', 'Article marked as reviewed!');
    openArticleReader(readerArticle.id);
    loadHomeData(currentCompanyId, true);
  };

  const handleInspectVersion = async (verNum: number) => {
    if (!readerArticle) return;
    setLoadingVersion(true);
    try {
      const res = await fetchKbArticleVersionApi(readerArticle.id, verNum, currentCompanyId);
      if (res.success && res.version) {
        setInspectedVersion(res.version);
      }
    } finally {
      setLoadingVersion(false);
    }
  };

  const handleRestoreVersion = async (verNum: number) => {
    if (!readerArticle) return;
    const res = await restoreKbArticleVersionApi(readerArticle.id, verNum, currentCompanyId);
    if (res.success) {
      Alert.alert('Restored', `Restored v${verNum} as new draft.`);
      setVersionsOpen(false);
      setInspectedVersion(null);
      openArticleReader(readerArticle.id);
    } else {
      Alert.alert('Error', res.message || 'Restore failed.');
    }
  };

  const handleShareLink = async (articleToShare?: KbArticle | null) => {
    const target = articleToShare || readerArticle;
    if (!target) return;
    const res = await generateKbShareLinkApi(target.id, currentCompanyId).catch(() => null);
    if (res?.success && res.shareUrl) {
      Clipboard.setString(res.shareUrl);
      Alert.alert('Link Copied', res.warning || 'Share link copied to clipboard!');
    } else {
      Alert.alert('Error', res?.message || 'Unable to generate share link.');
    }
  };

  const openEmailShareModal = (art: KbArticle) => {
    const isRestricted = ['department', 'user_types', 'restricted'].includes(art.visibility || '');
    setEmailModalArticle(art);
    setEmailSubject(`Knowledge Base: ${art.title}`);
    setEmailNote('');
    setEmailRecipients([]);
    setEmailManualInput('');
    setEmailUserSearch('');
    setEmailIncludeExcerpt(!isRestricted);
  };

  const handleAddEmailRecipient = (em: string) => {
    const clean = em.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      Alert.alert('Invalid Email', 'Please enter a valid email address.');
      return;
    }
    if (!emailRecipients.includes(clean)) {
      setEmailRecipients((prev) => [...prev, clean]);
    }
    setEmailManualInput('');
  };

  const handleSendEmailShare = async () => {
    if (!emailModalArticle) return;
    const finalList = [...emailRecipients];
    if (emailManualInput.trim() && emailManualInput.includes('@')) {
      finalList.push(emailManualInput.trim().toLowerCase());
    }
    if (finalList.length === 0) {
      Alert.alert('Recipient Required', 'Add at least one recipient email.');
      return;
    }
    const isRestricted = ['department', 'user_types', 'restricted'].includes(
      emailModalArticle.visibility || ''
    );
    try {
      setSendingEmail(true);
      const res = await shareKbArticleEmailApi(
        emailModalArticle.id,
        {
          recipients: finalList,
          subject: emailSubject.trim(),
          note: emailNote.trim(),
          include_excerpt: emailIncludeExcerpt && !isRestricted,
        },
        currentCompanyId
      );
      if (res.success) {
        Alert.alert('Sent', res.message || 'Shared via email!');
        setEmailModalArticle(null);
      } else {
        Alert.alert('Error', res.message || 'Failed to share article via email.');
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const handleArchiveRestore = async () => {
    if (!readerArticle) return;
    const isArchived = readerArticle.status === 'archived';
    const res = isArchived
      ? await restoreKbArticleApi(readerArticle.id, currentCompanyId)
      : await archiveKbArticleApi(readerArticle.id, currentCompanyId);
    if (res.success) {
      Alert.alert('Success', isArchived ? 'Article restored!' : 'Article archived.');
      setReaderOpen(false);
      loadHomeData(currentCompanyId, true);
      if (viewTab === 'browse') loadBrowseArticles(currentCompanyId);
    } else {
      Alert.alert('Error', res.message || 'Action failed.');
    }
  };

  const handleCreateCategory = async () => {
    if (!catName.trim()) {
      Alert.alert('Required', 'Category name is required.');
      return;
    }
    try {
      setSavingTax(true);
      const res = await createKbCategoryApi(
        { name: catName.trim(), description: catDesc.trim() || undefined, color: catColor },
        currentCompanyId
      );
      if (res.success) {
        setCatModalOpen(false);
        setCatName('');
        setCatDesc('');
        loadHomeData(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Failed to create category.');
      }
    } finally {
      setSavingTax(false);
    }
  };

  const handleCreateCollection = async () => {
    if (!colName.trim()) {
      Alert.alert('Required', 'Collection name is required.');
      return;
    }
    try {
      setSavingTax(true);
      const res = await createKbCollectionApi(
        { name: colName.trim(), description: colDesc.trim() || undefined, cover_color: colColor },
        currentCompanyId
      );
      if (res.success) {
        setColModalOpen(false);
        setColName('');
        setColDesc('');
        loadHomeData(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Failed to create collection.');
      }
    } finally {
      setSavingTax(false);
    }
  };

  // Review Queue & Content Health handlers
  const loadReviewQueueAndStale = useCallback(
    async (statusF = reviewStatusFilter) => {
      setReviewLoading(true);
      setLoadingStale(true);
      try {
        const [revRes, staleRes] = await Promise.all([
          fetchKbReviewQueueApi({ status: statusF }, currentCompanyId).catch(() => null),
          fetchKbStaleAlertsApi(currentCompanyId).catch(() => null),
        ]);
        setReviewsList(revRes?.success && Array.isArray(revRes.reviews) ? revRes.reviews : []);
        setStaleAlerts(staleRes?.success && Array.isArray(staleRes.alerts) ? staleRes.alerts : []);
      } finally {
        setReviewLoading(false);
        setLoadingStale(false);
      }
    },
    [currentCompanyId, reviewStatusFilter]
  );

  const openReviewQueue = (initialTab: 'reviews' | 'stale' = 'reviews') => {
    setReviewHealthTab(initialTab);
    setSelectedReviewId(null);
    setReviewDetail(null);
    setReviewModalOpen(true);
    loadReviewQueueAndStale(reviewStatusFilter);
  };

  const handleSelectReview = async (revId: number) => {
    setSelectedReviewId(revId);
    setReviewDecisionNote('');
    setReviewCommentText('');
    setReviewSectionRef('');
    setLoadingReviewDetail(true);
    try {
      const res = await fetchKbReviewDetailApi(revId, currentCompanyId);
      if (res.success) {
        setReviewDetail(res);
      }
    } finally {
      setLoadingReviewDetail(false);
    }
  };

  const handleApproveReview = async () => {
    if (!selectedReviewId) return;
    try {
      setProcessingReview(true);
      const res = await approveKbReviewApi(
        selectedReviewId,
        reviewDecisionNote.trim() || 'Approved and published',
        currentCompanyId
      );
      if (res.success) {
        Alert.alert('Approved', 'Article approved and published!');
        setSelectedReviewId(null);
        setReviewDetail(null);
        loadReviewQueueAndStale(reviewStatusFilter);
        loadHomeData(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Approval failed.');
      }
    } finally {
      setProcessingReview(false);
    }
  };

  const handleRequestChanges = async () => {
    if (!selectedReviewId) return;
    if (!reviewDecisionNote.trim()) {
      Alert.alert('Note Required', 'Please enter a decision note explaining requested changes.');
      return;
    }
    try {
      setProcessingReview(true);
      const res = await requestKbReviewChangesApi(
        selectedReviewId,
        reviewDecisionNote.trim(),
        currentCompanyId
      );
      if (res.success) {
        Alert.alert('Updated', 'Requested changes from author.');
        setSelectedReviewId(null);
        setReviewDetail(null);
        loadReviewQueueAndStale(reviewStatusFilter);
        loadHomeData(currentCompanyId, true);
      } else {
        Alert.alert('Error', res.message || 'Failed to request changes.');
      }
    } finally {
      setProcessingReview(false);
    }
  };

  const handleAddReviewComment = async () => {
    if (!selectedReviewId || !reviewCommentText.trim()) return;
    const res = await addKbReviewCommentApi(
      selectedReviewId,
      { comment_text: reviewCommentText.trim(), section_ref: reviewSectionRef.trim() || null },
      currentCompanyId
    );
    if (res.success && res.comment) {
      setReviewDetail((prev) =>
        prev ? { ...prev, comments: [...(prev.comments || []), res.comment!] } : prev
      );
      setReviewCommentText('');
      setReviewSectionRef('');
    }
  };

  const featuredHighlights = useMemo(
    () => (pinned.length > 0 ? pinned : popular),
    [pinned, popular]
  );

  const reviewDiff = useMemo(() => {
    if (!reviewDetail?.submittedVersion) return { added: [], removed: [] };
    return computeSimpleLineDiff(
      reviewDetail.publishedVersion?.content_text || '',
      reviewDetail.submittedVersion.content_text || ''
    );
  }, [reviewDetail]);

  const filteredEmailUsers = useMemo(() => {
    const q = emailUserSearch.trim().toLowerCase();
    return directoryUsers
      .filter((u) => u.email && !emailRecipients.includes(u.email.toLowerCase()))
      .filter(
        (u) =>
          !q ||
          (u.name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [directoryUsers, emailRecipients, emailUserSearch]);

  const renderArticleCard = (item: KbArticle) => {
    const pr = PRIORITY_META[item.priority || 'medium'] || PRIORITY_META.medium;
    const st = STATUS_META[item.status || 'published'] || STATUS_META.published;

    return (
      <TouchableOpacity
        key={item.id}
        style={styles.articleCard}
        activeOpacity={0.85}
        onPress={() => openArticleReader(item.id)}
      >
        <View style={styles.articleTopRow}>
          <View style={styles.articleBadgesRow}>
            {Boolean(item.is_pinned) && (
              <View style={styles.pinBadge}>
                <Pin size={10} color="#1D4ED8" />
                <Text style={styles.pinBadgeText}>Pinned</Text>
              </View>
            )}
            {item.article_type === 'faq' && (
              <View style={styles.faqBadge}>
                <Text style={styles.faqBadgeText}>FAQ</Text>
              </View>
            )}
            <View style={[styles.pillBadge, { backgroundColor: pr.bg, borderColor: pr.border }]}>
              <Text style={[styles.pillBadgeText, { color: pr.text }]}>{pr.label}</Text>
            </View>
            <View style={[styles.pillBadge, { backgroundColor: '#F6F8FB', borderColor: '#E2E8F0' }]}>
              <Text style={[styles.pillBadgeText, { color: '#5B6573' }]}>
                {VISIBILITY_LABELS[item.visibility || 'company'] || 'Company'}
              </Text>
            </View>
            {item.status && item.status !== 'published' && (
              <View style={[styles.pillBadge, { backgroundColor: st.bg, borderColor: st.border }]}>
                <Text style={[styles.pillBadgeText, { color: st.text }]}>{st.label}</Text>
              </View>
            )}
            {Boolean(item.is_stale) && (
              <View style={[styles.pillBadge, { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' }]}>
                <Text style={[styles.pillBadgeText, { color: '#BE123C' }]}>Stale</Text>
              </View>
            )}
          </View>
          <ChevronRight size={16} color="#94A3B8" />
        </View>

        <Text style={styles.articleTitle} numberOfLines={2}>
          {item.title}
        </Text>
        {Boolean(item.summary) && (
          <Text style={styles.articleSummary} numberOfLines={2}>
            {item.summary}
          </Text>
        )}

        {/* Labels & Tags */}
        {((Array.isArray(item.labels) && item.labels.length > 0) ||
          (Array.isArray(item.tags) && item.tags.length > 0)) && (
          <View style={styles.cardTagsWrap}>
            {(item.labels || []).map((lbl, idx) => {
              const name = typeof lbl === 'string' ? lbl : lbl.name;
              const color = typeof lbl === 'string' ? '#17365D' : lbl.color || '#17365D';
              return (
                <View key={`lbl-${idx}`} style={[styles.labelChipMini, { backgroundColor: color }]}>
                  <Text style={styles.labelChipMiniText}>{name}</Text>
                </View>
              );
            })}
            {(item.tags || []).slice(0, 3).map((t, idx) => (
              <View key={`tg-${idx}`} style={styles.tagMiniPill}>
                <Text style={styles.tagMiniText}>#{t}</Text>
              </View>
            ))}
          </View>
        )}

        <View style={styles.articleFooter}>
          <Text style={styles.articleMeta} numberOfLines={1}>
            {item.category_name || 'General'} • {item.owner_name || 'Team'}
            {item.current_version ? ` • v${item.current_version}` : ''}
          </Text>
          <View style={styles.articleStatsRow}>
            <View style={styles.statMini}>
              <Eye size={11} color="#64748B" />
              <Text style={styles.statMiniText}>{Number(item.view_count || 0)}</Text>
            </View>
            <View style={styles.statMini}>
              <ThumbsUp size={11} color="#059669" />
              <Text style={[styles.statMiniText, { color: '#059669' }]}>
                {Number(item.helpful_count || 0)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => handleShareLink(item)}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Share2 size={12} color="#64748B" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => openEmailShareModal(item)}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Mail size={12} color="#2878C7" />
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  if (!canReadKb) {
    return (
      <NoPermissionView
        moduleName="Knowledge Base Center"
        headerTitle="Knowledge Base"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper dark={false} edges={['right', 'bottom', 'left']} statusBarStyle="light-content">
      <AppHeader
        title="Knowledge Base"
        showBack={navigation.canGoBack()}
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => openReviewQueue('reviews')}
              accessibilityLabel="Review Queue & Content Health"
            >
              <Clock size={17} color="#FFFFFF" />
              {(Number(stats.pendingReviews || 0) > 0 ||
                Number(stats.openStaleAlerts || 0) > 0) && <View style={styles.headerDot} />}
            </TouchableOpacity>
            {canWrite && (
              <TouchableOpacity
                style={styles.headerAddBtn}
                onPress={() => openCreateEditor()}
                accessibilityLabel="New KB Article"
              >
                <Plus size={18} color="#FFFFFF" strokeWidth={2.5} />
              </TouchableOpacity>
            )}
          </View>
        }
      />

      {/* Compact Workspace / Company Switcher Strip */}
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

      {viewTab === 'home' ? (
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
          {/* Hero Banner & Search matching web KB-01 */}
          <View style={styles.heroCard}>
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
              <Defs>
                <SvgLinearGradient id="kbHeroGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <Stop offset="0%" stopColor="#17365D" />
                  <Stop offset="55%" stopColor="#1d4679" />
                  <Stop offset="100%" stopColor="#2878C7" />
                </SvgLinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#kbHeroGrad)" />
            </Svg>

            <View style={styles.heroContent}>
              <View style={styles.heroKickerPill}>
                <BookOpen size={11} color="#E0F2FE" />
                <Text style={styles.heroKicker}>KNOWLEDGE BASE CENTER</Text>
              </View>

              <Text style={styles.heroTitle}>How can we help your team today?</Text>

              <View style={styles.heroBtnsRow}>
                <TouchableOpacity
                  style={styles.heroOutlineBtn}
                  onPress={() => setViewTab('browse')}
                >
                  <FolderOpen size={12} color="#FFFFFF" />
                  <Text style={styles.heroOutlineBtnText}>Browse All</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.heroOutlineBtn}
                  onPress={() => openReviewQueue('reviews')}
                >
                  <ClipboardCheck size={12} color="#FFFFFF" />
                  <Text style={styles.heroOutlineBtnText}>Review &amp; Health</Text>
                  {(Number(stats.pendingReviews || 0) > 0 ||
                    Number(stats.openStaleAlerts || 0) > 0) && (
                    <View style={styles.heroCountBadge}>
                      <Text style={styles.heroCountBadgeText}>
                        {Number(stats.pendingReviews || 0) + Number(stats.openStaleAlerts || 0)}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>

                {canWrite && (
                  <TouchableOpacity
                    style={styles.heroSolidBtn}
                    onPress={() => openCreateEditor()}
                  >
                    <Plus size={13} color="#17365D" strokeWidth={2.5} />
                    <Text style={styles.heroSolidBtnText}>New Article / FAQ</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Hero Embedded Search Input */}
              <View style={styles.heroSearchBox}>
                <Search size={15} color="#2878C7" />
                <TextInput
                  style={styles.heroSearchInput}
                  placeholder="Search articles, FAQs, tags, or keywords..."
                  placeholderTextColor="#94A3B8"
                  value={heroSearchText}
                  onChangeText={(txt) => {
                    setHeroSearchText(txt);
                    if (!txt.trim()) setHeroInstantResults(null);
                  }}
                  returnKeyType="search"
                  onSubmitEditing={() => {
                    setSearchQuery(heroSearchText.trim());
                    setHeroInstantResults(null);
                    setViewTab('browse');
                  }}
                />
                {heroSearching && <ActivityIndicator size="small" color="#2878C7" />}
                {Boolean(heroSearchText) && !heroSearching && (
                  <TouchableOpacity
                    onPress={() => {
                      setHeroSearchText('');
                      setHeroInstantResults(null);
                    }}
                    style={{ paddingHorizontal: 4 }}
                  >
                    <X size={15} color="#94A3B8" />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.heroSearchSubmitBtn}
                  onPress={() => {
                    setSearchQuery(heroSearchText.trim());
                    setHeroInstantResults(null);
                    setViewTab('browse');
                  }}
                >
                  <Text style={styles.heroSearchSubmitText}>Search</Text>
                </TouchableOpacity>
              </View>

              {/* Instant Search Results Dropdown inside Hero */}
              {heroInstantResults !== null && (
                <View style={styles.heroInstantCard}>
                  {heroInstantResults.length === 0 ? (
                    <Text style={styles.heroInstantEmpty}>
                      No articles matched "{heroSearchText}". Tap Search to check drafts or browse categories.
                    </Text>
                  ) : (
                    heroInstantResults.map((art, idx) => {
                      const pr = PRIORITY_META[art.priority || 'medium'] || PRIORITY_META.medium;
                      return (
                        <TouchableOpacity
                          key={art.id}
                          style={[
                            styles.heroInstantRow,
                            idx > 0 && { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
                          ]}
                          onPress={() => {
                            setHeroInstantResults(null);
                            openArticleReader(art.id);
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={styles.heroInstantTitle} numberOfLines={1}>
                              {art.article_type === 'faq' ? '[FAQ] ' : ''}
                              {art.title}
                            </Text>
                            <Text style={styles.heroInstantMeta} numberOfLines={1}>
                              {art.category_name || 'General'} • {art.summary || 'Tap to read article'}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.pillBadge,
                              { backgroundColor: pr.bg, borderColor: pr.border },
                            ]}
                          >
                            <Text style={[styles.pillBadgeText, { color: pr.text }]}>{pr.label}</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              )}
            </View>
          </View>

          {loadingHome ? (
            <View style={styles.centerStateBox}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
              <Text style={styles.emptySub}>Loading Knowledge Base...</Text>
            </View>
          ) : homeError ? (
            <View style={styles.centerStateBox}>
              <AlertTriangle size={28} color="#E11D48" />
              <Text style={styles.emptyTitle}>Unable to Load</Text>
              <Text style={styles.emptySub}>{homeError}</Text>
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => loadHomeData(currentCompanyId)}
              >
                <RefreshCw size={14} color="#FFFFFF" />
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Governance Alert Strip */}
              {(Number(stats.openStaleAlerts || 0) > 0 || Number(stats.pendingReviews || 0) > 0) && (
                <View style={styles.alertsStack}>
                  {Number(stats.openStaleAlerts || 0) > 0 && (
                    <View style={styles.alertStrip}>
                      <View style={styles.alertIconAmber}>
                        <Clock size={16} color="#B45309" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.alertStripTitle}>
                          {Number(stats.openStaleAlerts || 0)} Stale Content Alert
                          {Number(stats.openStaleAlerts || 0) > 1 ? 's' : ''}
                        </Text>
                        <Text style={styles.alertStripSub}>
                          Articles you own reached review date or unhelpful feedback.
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.alertActionAmber}
                        onPress={() => openReviewQueue('stale')}
                      >
                        <Text style={styles.alertActionText}>Review Now</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  {Number(stats.pendingReviews || 0) > 0 && (
                    <View
                      style={[
                        styles.alertStrip,
                        { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' },
                      ]}
                    >
                      <View style={styles.alertIconIndigo}>
                        <FileTextIconPlaceholder color="#4338CA" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.alertStripTitle, { color: '#312E81' }]}>
                          {Number(stats.pendingReviews || 0)} Article
                          {Number(stats.pendingReviews || 0) > 1 ? 's' : ''} Awaiting Approval
                        </Text>
                        <Text style={[styles.alertStripSub, { color: '#4338CA' }]}>
                          Review submitted drafts and approve for publication.
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.alertActionAmber, { backgroundColor: '#17365D' }]}
                        onPress={() => openReviewQueue('reviews')}
                      >
                        <Text style={styles.alertActionText}>Open Queue</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}

              {/* Browse by Category Section — vertical full-width cards matching web mobile view */}
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Browse by Category</Text>
                <View style={styles.sectionRightRow}>
                  {canReview && (
                    <TouchableOpacity
                      style={styles.smallOutlineBtn}
                      onPress={() => setCatModalOpen(true)}
                    >
                      <Plus size={12} color="#2878C7" strokeWidth={2.5} />
                      <Text style={styles.smallOutlineBtnLabel}>Add Category</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => setViewTab('browse')}>
                    <Text style={styles.viewAllLink}>View All →</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {categories.length === 0 ? (
                <View style={styles.emptySmallBox}>
                  <Text style={styles.emptyTitle}>No categories yet</Text>
                  <Text style={styles.emptySub}>
                    Create your first category to start organizing articles and FAQs.
                  </Text>
                </View>
              ) : (
                <View style={styles.verticalCardsStack}>
                  {categories.map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      style={styles.categoryCardFull}
                      activeOpacity={0.82}
                      onPress={() => {
                        setFilterCategoryId(String(cat.id));
                        setFilterCollectionId('');
                        setViewTab('browse');
                      }}
                    >
                      <View
                        style={[
                          styles.catIconSquare,
                          { backgroundColor: cat.color || '#2878C7' },
                        ]}
                      >
                        {renderCategoryIcon(cat, 19)}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.catTopRow}>
                          <Text style={styles.catCardTitleFull} numberOfLines={1}>
                            {cat.name}
                          </Text>
                          <View style={styles.catCountBadge}>
                            <Text style={styles.catCountBadgeText}>
                              {Number(cat.article_count || 0)}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.catCardDesc} numberOfLines={2}>
                          {cat.description || 'Browse guides, policies, and FAQs.'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Curated Collections Section — vertical cards matching web mobile view */}
              <View style={[styles.sectionHeaderRow, { marginTop: 20 }]}>
                <Text style={styles.sectionTitle}>Curated Collections</Text>
                {canWrite && (
                  <TouchableOpacity
                    style={styles.smallOutlineBtn}
                    onPress={() => setColModalOpen(true)}
                  >
                    <Layers size={12} color="#2878C7" />
                    <Text style={styles.smallOutlineBtnLabel}>New Collection</Text>
                  </TouchableOpacity>
                )}
              </View>

              {collections.length === 0 ? (
                <View style={styles.emptyDashedBox}>
                  <Text style={styles.emptySub}>
                    No collections created yet. Group related articles across categories into curated handbooks.
                  </Text>
                </View>
              ) : (
                <View style={styles.verticalCardsStack}>
                  {collections.map((col) => (
                    <TouchableOpacity
                      key={col.id}
                      style={styles.collectionCardFull}
                      activeOpacity={0.82}
                      onPress={() => {
                        setFilterCollectionId(String(col.id));
                        setFilterCategoryId('');
                        setViewTab('browse');
                      }}
                    >
                      <View
                        style={[
                          styles.colIconSquare,
                          { backgroundColor: col.cover_color || '#17365D' },
                        ]}
                      >
                        <Layers size={17} color="#FFFFFF" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.colCardTitle} numberOfLines={1}>
                          {col.name}
                        </Text>
                        <Text style={styles.colCardCount}>
                          {Number(col.article_count || 0)} articles
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Popular, Pinned, Recently Updated & Top FAQs matching web */}
              <View style={styles.highlightsTabsHeader}>
                <TouchableOpacity
                  style={[
                    styles.webTabBtn,
                    homeHighlightTab === 'highlights' && styles.webTabBtnActive,
                  ]}
                  onPress={() => setHomeHighlightTab('highlights')}
                >
                  <Text
                    style={[
                      styles.webTabBtnText,
                      homeHighlightTab === 'highlights' && styles.webTabBtnTextActive,
                    ]}
                  >
                    Pinned, Popular &amp; Recent
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.webTabBtn,
                    homeHighlightTab === 'faqs' && styles.webTabBtnActive,
                  ]}
                  onPress={() => setHomeHighlightTab('faqs')}
                >
                  <Text
                    style={[
                      styles.webTabBtnText,
                      homeHighlightTab === 'faqs' && styles.webTabBtnTextActive,
                    ]}
                  >
                    Top FAQs ({faqs.length})
                  </Text>
                </TouchableOpacity>
              </View>

              {homeHighlightTab === 'highlights' ? (
                <View style={styles.verticalCardsStack}>
                  {/* Featured & Most Helpful */}
                  <View style={styles.sectionPanelCard}>
                    <View style={styles.panelCardTitleRow}>
                      <Star size={15} color="#F59E0B" />
                      <Text style={styles.panelCardTitle}>Featured &amp; Most Helpful</Text>
                    </View>
                    {featuredHighlights.length === 0 ? (
                      <Text style={styles.panelEmptyText}>
                        No published articles yet. Create your first article to get started.
                      </Text>
                    ) : (
                      featuredHighlights.map((art, idx) => {
                        const pr = PRIORITY_META[art.priority || 'medium'] || PRIORITY_META.medium;
                        return (
                          <TouchableOpacity
                            key={art.id}
                            style={[
                              styles.panelListRow,
                              idx > 0 && { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
                            ]}
                            onPress={() => openArticleReader(art.id)}
                          >
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                {Boolean(art.is_pinned) && <Pin size={11} color="#2878C7" />}
                                <Text style={styles.panelRowTitle} numberOfLines={1}>
                                  {art.title}
                                </Text>
                              </View>
                              <Text style={styles.panelRowMeta} numberOfLines={1}>
                                {art.category_name || 'General'} • {art.helpful_count || 0} helpful •{' '}
                                {art.view_count || 0} views
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.pillBadge,
                                { backgroundColor: pr.bg, borderColor: pr.border },
                              ]}
                            >
                              <Text style={[styles.pillBadgeText, { color: pr.text }]}>
                                {pr.label}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </View>

                  {/* Recently Updated */}
                  <View style={styles.sectionPanelCard}>
                    <View style={styles.panelCardTitleRow}>
                      <Clock size={15} color="#2878C7" />
                      <Text style={styles.panelCardTitle}>Recently Updated</Text>
                    </View>
                    {recent.length === 0 ? (
                      <Text style={styles.panelEmptyText}>No recently updated articles.</Text>
                    ) : (
                      recent.map((art, idx) => (
                        <TouchableOpacity
                          key={art.id}
                          style={[
                            styles.panelListRow,
                            idx > 0 && { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
                          ]}
                          onPress={() => openArticleReader(art.id)}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={styles.panelRowTitle} numberOfLines={1}>
                              {art.title}
                            </Text>
                            <Text style={styles.panelRowMeta} numberOfLines={1}>
                              Owner: {art.owner_name || 'Team'} • Updated{' '}
                              {art.updated_at ? new Date(art.updated_at).toLocaleDateString() : '—'}
                            </Text>
                          </View>
                          <View style={styles.visBadgeMini}>
                            <Text style={styles.visBadgeMiniText}>
                              {VISIBILITY_LABELS[art.visibility || 'company'] || 'Company'}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      ))
                    )}
                  </View>
                </View>
              ) : faqs.length === 0 ? (
                <View style={styles.centerStateBox}>
                  <BookOpen size={28} color="#2878C7" />
                  <Text style={styles.emptyTitle}>No published FAQs yet</Text>
                  <Text style={styles.emptySub}>
                    Create an FAQ article using the FAQ Q&amp;A template.
                  </Text>
                  {canWrite && (
                    <TouchableOpacity
                      style={[styles.retryBtn, { backgroundColor: '#2878C7', marginTop: 4 }]}
                      onPress={() => {
                        openCreateEditor();
                        setArtType('faq');
                      }}
                    >
                      <Plus size={14} color="#FFFFFF" />
                      <Text style={styles.retryBtnText}>Create FAQ</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={styles.verticalCardsStack}>
                  {faqs.map((faq) => (
                    <TouchableOpacity
                      key={faq.id}
                      style={styles.faqHomeCard}
                      onPress={() => openArticleReader(faq.id)}
                    >
                      <View style={styles.catTopRow}>
                        <View style={styles.faqPillHome}>
                          <Text style={styles.faqPillHomeText}>
                            FAQ • {faq.category_name || 'General'}
                          </Text>
                        </View>
                        <Text style={styles.colCardCount}>
                          {(faq.faq_items || []).length} Q&amp;As
                        </Text>
                      </View>
                      <Text style={styles.catCardTitleFull}>{faq.title}</Text>
                      {Boolean(faq.summary) && (
                        <Text style={styles.catCardDesc} numberOfLines={2}>
                          {faq.summary}
                        </Text>
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>
      ) : (
        <FlatList
          data={browseArticles}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => renderArticleCard(item)}
          style={{ flex: 1, backgroundColor: '#F6F8FB' }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[theme.colors.primary]}
            />
          }
          ListHeaderComponent={
            <View style={{ gap: 16, marginBottom: 14 }}>
              {/* Top Header matching KnowledgeBrowserPage.jsx */}
              <View style={{ gap: 12 }}>
                <View style={styles.browseHeaderLeft}>
                  <TouchableOpacity
                    style={styles.browseBackBtn}
                    onPress={() => setViewTab('home')}
                  >
                    <ArrowLeft size={16} color="#17212F" />
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.browseTitle}>Category &amp; Article Browser</Text>
                    <Text style={styles.browseSub}>
                      Filter by category, collection, tags, priority, status, and freshness
                    </Text>
                  </View>
                </View>

                <View style={styles.browseActionRow}>
                  <TouchableOpacity
                    style={styles.browseSecondaryBtn}
                    onPress={() => openReviewQueue('reviews')}
                  >
                    <Text style={styles.browseSecondaryBtnText}>Review Queue</Text>
                  </TouchableOpacity>
                  {canWrite && (
                    <TouchableOpacity
                      style={styles.browsePrimaryBtn}
                      onPress={() => openCreateEditor()}
                    >
                      <Plus size={13} color="#FFFFFF" strokeWidth={2.5} />
                      <Text style={styles.browsePrimaryBtnText}>Create Article</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Search, Filter Icon & Sort Toolbar Card */}
              <View style={styles.browserSearchSortCard}>
                <View style={styles.searchRow}>
                  <View style={[styles.browserSearchInputWrap, { flex: 1 }]}>
                    <Search size={14} color="#94A3B8" />
                    <TextInput
                      style={styles.browserSearchInput}
                      placeholder="Filter by title, body, summary, or tags..."
                      placeholderTextColor="#94A3B8"
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                    />
                    {Boolean(searchQuery) && (
                      <TouchableOpacity onPress={() => setSearchQuery('')}>
                        <X size={14} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.browserFilterIconBtn,
                      showFilters && styles.browserFilterIconBtnActive,
                    ]}
                    onPress={() => {
                      setShowFilters((v) => !v);
                      setBrowseDropdown(null);
                    }}
                    accessibilityLabel="Toggle Filters"
                  >
                    <SlidersHorizontal
                      size={16}
                      color={showFilters ? '#FFFFFF' : '#17365D'}
                    />
                    {Boolean(
                      filterCategoryId ||
                        filterCollectionId ||
                        filterType !== 'all' ||
                        filterPriority !== 'all' ||
                        filterStatus !== 'published' ||
                        filterTag ||
                        filterMineOnly ||
                        filterStaleOnly
                    ) && <View style={styles.browserFilterDot} />}
                  </TouchableOpacity>
                </View>

                <View style={styles.browserSortRow}>
                  <Text style={styles.browserSortLabel}>Sort:</Text>
                  <TouchableOpacity
                    style={styles.browserSortSelect}
                    onPress={() => setBrowseDropdown(browseDropdown === 'sort' ? null : 'sort')}
                  >
                    <Text style={styles.browserSortText} numberOfLines={1}>
                      {SORT_OPTIONS.find((s) => s.value === filterSort)?.label ||
                        'Relevance / Recent'}
                    </Text>
                    <ChevronDown size={13} color="#64748B" />
                  </TouchableOpacity>
                </View>

                {browseDropdown === 'sort' && (
                  <View style={styles.dropdownMenu}>
                    {SORT_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        style={[
                          styles.dropdownOption,
                          filterSort === opt.value && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setFilterSort(opt.value);
                          setBrowseDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                        {filterSort === opt.value && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* Faceted Filters Card — opens when Filter icon is clicked */}
              {showFilters && (
                <View style={styles.browserFiltersCard}>
                  <View style={styles.browserFiltersHeader}>
                    <Text style={styles.browserFiltersTitle}>FILTERS</Text>
                    {Boolean(
                      searchQuery ||
                        filterCategoryId ||
                        filterCollectionId ||
                        filterType !== 'all' ||
                        filterPriority !== 'all' ||
                        filterStatus !== 'published' ||
                        filterTag ||
                        filterMineOnly ||
                        filterStaleOnly
                    ) && (
                      <TouchableOpacity
                        onPress={() => {
                          setFilterCategoryId('');
                          setFilterCollectionId('');
                          setFilterType('all');
                          setFilterPriority('all');
                          setFilterStatus('published');
                          setFilterSort('relevance');
                          setFilterTag('');
                          setFilterMineOnly(false);
                          setFilterStaleOnly(false);
                          setSearchQuery('');
                          setBrowseDropdown(null);
                        }}
                      >
                        <Text style={styles.resetLinkText}>Reset All</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* CATEGORIES vertical selectable list */}
                  <View style={{ gap: 6 }}>
                    <Text style={styles.browserFacetLabel}>CATEGORIES</Text>
                    <View style={{ gap: 4 }}>
                      <TouchableOpacity
                        style={[
                          styles.browserCatOption,
                          !filterCategoryId && styles.browserCatOptionAllActive,
                        ]}
                        onPress={() => setFilterCategoryId('')}
                      >
                        <Text
                          style={[
                            styles.browserCatOptionText,
                            !filterCategoryId && { color: '#FFFFFF' },
                          ]}
                        >
                          All Categories
                        </Text>
                      </TouchableOpacity>

                      {categories.map((c) => {
                        const active = filterCategoryId === String(c.id);
                        return (
                          <TouchableOpacity
                            key={c.id}
                            style={[
                              styles.browserCatOption,
                              active && styles.browserCatOptionSelected,
                            ]}
                            onPress={() => setFilterCategoryId(String(c.id))}
                          >
                            {renderCategoryIcon(c, 13, active ? '#FFFFFF' : '#5B6573')}
                            <Text
                              style={[
                                styles.browserCatOptionText,
                                active && { color: '#FFFFFF' },
                              ]}
                              numberOfLines={1}
                            >
                              {c.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* COLLECTION select */}
                  <View style={{ gap: 6 }}>
                    <Text style={styles.browserFacetLabel}>COLLECTION</Text>
                    <TouchableOpacity
                      style={styles.browserSelectBox}
                      onPress={() =>
                        setBrowseDropdown(browseDropdown === 'collection' ? null : 'collection')
                      }
                    >
                      <Text style={styles.browserSelectText} numberOfLines={1}>
                        {filterCollectionId
                          ? collections.find((c) => String(c.id) === filterCollectionId)?.name ||
                            'All Collections'
                          : 'All Collections'}
                      </Text>
                      <ChevronDown size={14} color="#64748B" />
                    </TouchableOpacity>
                    {browseDropdown === 'collection' && (
                      <View style={styles.dropdownMenu}>
                        <TouchableOpacity
                          style={[
                            styles.dropdownOption,
                            !filterCollectionId && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setFilterCollectionId('');
                            setBrowseDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>All Collections</Text>
                          {!filterCollectionId && <Check size={14} color="#17365D" />}
                        </TouchableOpacity>
                        {collections.map((c) => (
                          <TouchableOpacity
                            key={c.id}
                            style={[
                              styles.dropdownOption,
                              filterCollectionId === String(c.id) && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setFilterCollectionId(String(c.id));
                              setBrowseDropdown(null);
                            }}
                          >
                            <Text style={styles.dropdownOptionText}>{c.name}</Text>
                            {filterCollectionId === String(c.id) && (
                              <Check size={14} color="#17365D" />
                            )}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  {/* WORKFLOW STATUS select */}
                  <View style={{ gap: 6 }}>
                    <Text style={styles.browserFacetLabel}>WORKFLOW STATUS</Text>
                    <TouchableOpacity
                      style={styles.browserSelectBox}
                      onPress={() =>
                        setBrowseDropdown(browseDropdown === 'status' ? null : 'status')
                      }
                    >
                      <Text style={styles.browserSelectText} numberOfLines={1}>
                        {STATUS_FILTER_OPTIONS.find((s) => s.value === filterStatus)?.label ||
                          'Published'}
                      </Text>
                      <ChevronDown size={14} color="#64748B" />
                    </TouchableOpacity>
                    {browseDropdown === 'status' && (
                      <View style={styles.dropdownMenu}>
                        {STATUS_FILTER_OPTIONS.map((opt) => (
                          <TouchableOpacity
                            key={opt.value}
                            style={[
                              styles.dropdownOption,
                              filterStatus === opt.value && styles.dropdownOptionSelected,
                            ]}
                            onPress={() => {
                              setFilterStatus(opt.value);
                              setBrowseDropdown(null);
                            }}
                          >
                            <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                            {filterStatus === opt.value && <Check size={14} color="#17365D" />}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  {/* TYPE & PRIORITY 2-column row */}
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={styles.browserFacetLabelSmall}>TYPE</Text>
                      <TouchableOpacity
                        style={styles.browserSelectBox}
                        onPress={() => setBrowseDropdown(browseDropdown === 'type' ? null : 'type')}
                      >
                        <Text style={styles.browserSelectText} numberOfLines={1}>
                          {TYPE_FILTER_OPTIONS.find((t) => t.value === filterType)?.label || 'All'}
                        </Text>
                        <ChevronDown size={14} color="#64748B" />
                      </TouchableOpacity>
                    </View>

                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={styles.browserFacetLabelSmall}>PRIORITY</Text>
                      <TouchableOpacity
                        style={styles.browserSelectBox}
                        onPress={() =>
                          setBrowseDropdown(browseDropdown === 'priority' ? null : 'priority')
                        }
                      >
                        <Text style={styles.browserSelectText} numberOfLines={1}>
                          {PRIORITY_FILTER_OPTIONS.find((p) => p.value === filterPriority)?.label ||
                            'All'}
                        </Text>
                        <ChevronDown size={14} color="#64748B" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {browseDropdown === 'type' && (
                    <View style={styles.dropdownMenu}>
                      {TYPE_FILTER_OPTIONS.map((opt) => (
                        <TouchableOpacity
                          key={opt.value}
                          style={[
                            styles.dropdownOption,
                            filterType === opt.value && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setFilterType(opt.value);
                            setBrowseDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                          {filterType === opt.value && <Check size={14} color="#17365D" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {browseDropdown === 'priority' && (
                    <View style={styles.dropdownMenu}>
                      {PRIORITY_FILTER_OPTIONS.map((opt) => (
                        <TouchableOpacity
                          key={opt.value}
                          style={[
                            styles.dropdownOption,
                            filterPriority === opt.value && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setFilterPriority(opt.value);
                            setBrowseDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>{opt.label}</Text>
                          {filterPriority === opt.value && <Check size={14} color="#17365D" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {/* TAG input */}
                  <View style={{ gap: 5 }}>
                    <Text style={styles.browserFacetLabel}>TAG</Text>
                    <TextInput
                      style={styles.browserFacetInput}
                      placeholder="e.g. onboarding"
                      placeholderTextColor="#94A3B8"
                      value={filterTag}
                      onChangeText={setFilterTag}
                    />
                  </View>

                  {/* Ownership & Freshness Checkboxes */}
                  <View style={styles.browserChecksGroup}>
                    <TouchableOpacity
                      style={styles.browserCheckRow}
                      onPress={() => setFilterMineOnly((v) => !v)}
                    >
                      <View
                        style={[
                          styles.checkboxSquare,
                          filterMineOnly && styles.checkboxSquareChecked,
                        ]}
                      >
                        {filterMineOnly && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                      </View>
                      <Text style={styles.browserCheckLabel}>Owned by me</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.browserCheckRow}
                      onPress={() => setFilterStaleOnly((v) => !v)}
                    >
                      <View
                        style={[
                          styles.checkboxSquare,
                          filterStaleOnly && styles.checkboxSquareChecked,
                        ]}
                      >
                        {filterStaleOnly && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                      </View>
                      <Text style={styles.browserCheckLabel}>Stale / Review overdue only</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          }
          ListEmptyComponent={
            loadingBrowse ? (
              <View style={styles.centerStateBox}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={styles.emptySub}>Searching articles...</Text>
              </View>
            ) : (
              <View style={styles.centerStateBox}>
                <BookOpen size={30} color="#2878C7" />
                <Text style={styles.emptyTitle}>
                  {Boolean(
                    searchQuery ||
                      filterCategoryId ||
                      filterCollectionId ||
                      filterType !== 'all' ||
                      filterPriority !== 'all' ||
                      filterStatus !== 'published' ||
                      filterTag ||
                      filterMineOnly ||
                      filterStaleOnly
                  )
                    ? 'No matching articles found'
                    : 'No articles in this view yet'}
                </Text>
                <Text style={styles.emptySub}>
                  {Boolean(
                    searchQuery ||
                      filterCategoryId ||
                      filterCollectionId ||
                      filterType !== 'all' ||
                      filterPriority !== 'all' ||
                      filterStatus !== 'published' ||
                      filterTag ||
                      filterMineOnly ||
                      filterStaleOnly
                  )
                    ? 'Try broadening your search terms or clearing some facet filters.'
                    : 'Create a new article or FAQ to populate this category.'}
                </Text>
                {Boolean(
                  searchQuery ||
                    filterCategoryId ||
                    filterCollectionId ||
                    filterType !== 'all' ||
                    filterPriority !== 'all' ||
                    filterStatus !== 'published' ||
                    filterTag ||
                    filterMineOnly ||
                    filterStaleOnly
                ) ? (
                  <TouchableOpacity
                    style={[styles.retryBtn, { backgroundColor: '#2878C7', marginTop: 4 }]}
                    onPress={() => {
                      setFilterCategoryId('');
                      setFilterCollectionId('');
                      setFilterType('all');
                      setFilterPriority('all');
                      setFilterStatus('published');
                      setFilterSort('relevance');
                      setFilterTag('');
                      setFilterMineOnly(false);
                      setFilterStaleOnly(false);
                      setSearchQuery('');
                      setBrowseDropdown(null);
                    }}
                  >
                    <Text style={styles.retryBtnText}>Clear Filters</Text>
                  </TouchableOpacity>
                ) : (
                  canWrite && (
                    <TouchableOpacity
                      style={[styles.retryBtn, { backgroundColor: '#2878C7', marginTop: 4 }]}
                      onPress={() => openCreateEditor()}
                    >
                      <Text style={styles.retryBtnText}>Create Article</Text>
                    </TouchableOpacity>
                  )
                )}
              </View>
            )
          }
        />
      )}

      {/* ========================================================================= */}
      {/* ARTICLE READER MODAL (ArticleViewPage.jsx parity) */}
      {/* ========================================================================= */}
      <Modal
        visible={readerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setReaderOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <BookOpen size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {readerArticle?.category_name || 'Knowledge Article'}
                </Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {readerArticle?.owner_name
                    ? `Owner: ${readerArticle.owner_name} • v${
                        readerArticle.displayed_version || readerArticle.current_version || 1
                      }`
                    : 'Knowledge Base'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setReaderOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {readerLoading || !readerArticle ? (
              <View style={styles.centerStateBox}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
              </View>
            ) : (
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                keyboardShouldPersistTaps="handled"
              >
                {/* Stale / Review Due Banner */}
                {(Boolean(readerArticle.is_stale) ||
                  Boolean(readerArticle.is_review_due_soon) ||
                  readerStaleAlerts.length > 0) && (
                  <View style={styles.staleWarnBanner}>
                    <AlertTriangle size={16} color="#D97706" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.alertStripTitle}>
                        {readerArticle.is_stale
                          ? 'Stale Content Warning — Review Overdue'
                          : 'Review Due Soon'}
                      </Text>
                      <Text style={styles.alertStripSub}>
                        {readerStaleAlerts[0]?.message ||
                          `Review Date: ${
                            readerArticle.next_review_date
                              ? new Date(readerArticle.next_review_date).toLocaleDateString()
                              : 'N/A'
                          }`}
                      </Text>
                    </View>
                    {readerCaps.canEdit && (
                      <TouchableOpacity
                        style={styles.markReviewedBtn}
                        onPress={handleMarkReviewedInReader}
                      >
                        <Text style={styles.markReviewedBtnText}>Mark Reviewed</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {/* Badges & Title */}
                <View style={styles.articleBadgesRow}>
                  {(() => {
                    const pr =
                      PRIORITY_META[readerArticle.priority || 'medium'] || PRIORITY_META.medium;
                    const st =
                      STATUS_META[readerArticle.status || 'published'] || STATUS_META.published;
                    return (
                      <>
                        <View
                          style={[
                            styles.pillBadge,
                            { backgroundColor: pr.bg, borderColor: pr.border },
                          ]}
                        >
                          <Text style={[styles.pillBadgeText, { color: pr.text }]}>
                            {pr.label}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.pillBadge,
                            { backgroundColor: st.bg, borderColor: st.border },
                          ]}
                        >
                          <Text style={[styles.pillBadgeText, { color: st.text }]}>
                            {st.label}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.pillBadge,
                            { backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' },
                          ]}
                        >
                          {['department', 'user_types', 'restricted'].includes(
                            readerArticle.visibility || ''
                          ) ? (
                            <Lock size={10} color="#B45309" />
                          ) : (
                            <Globe size={10} color="#64748B" />
                          )}
                          <Text style={[styles.pillBadgeText, { color: '#475569' }]}>
                            {VISIBILITY_OPTIONS.find((v) => v.value === readerArticle.visibility)
                              ?.label || 'Company-Wide'}
                          </Text>
                        </View>
                      </>
                    );
                  })()}
                </View>

                <Text style={styles.readerTitle}>{readerArticle.title}</Text>
                {Boolean(readerArticle.summary) && (
                  <Text style={styles.readerSummary}>{readerArticle.summary}</Text>
                )}

                {/* Governance Meta Strip */}
                <View style={styles.governanceMetaStrip}>
                  <Text style={styles.govMetaItem}>
                    Views: {Number(readerArticle.view_count || 0)}
                  </Text>
                  <Text style={styles.govMetaItem}>•</Text>
                  <Text style={styles.govMetaItem}>
                    Cadence: {readerArticle.review_interval_days || 90}d
                  </Text>
                  <Text style={styles.govMetaItem}>•</Text>
                  <Text style={styles.govMetaItem}>
                    Review:{' '}
                    {readerArticle.next_review_date
                      ? new Date(readerArticle.next_review_date).toLocaleDateString()
                      : 'Not set'}
                  </Text>
                </View>

                {/* Labels, Tags & Collections */}
                {((Array.isArray(readerArticle.labels) && readerArticle.labels.length > 0) ||
                  (Array.isArray(readerArticle.tags) && readerArticle.tags.length > 0) ||
                  readerCollections.length > 0) && (
                  <View style={[styles.tagsRow, { marginTop: 10 }]}>
                    {(readerArticle.labels || []).map((lbl, idx) => {
                      const name = typeof lbl === 'string' ? lbl : lbl.name;
                      const color = typeof lbl === 'string' ? '#17365D' : lbl.color || '#17365D';
                      return (
                        <View
                          key={`rlbl-${idx}`}
                          style={[styles.labelChipMini, { backgroundColor: color }]}
                        >
                          <Text style={styles.labelChipMiniText}>{name}</Text>
                        </View>
                      );
                    })}
                    {(readerArticle.tags || []).map((tg) => (
                      <TouchableOpacity
                        key={tg}
                        style={styles.tagPill}
                        onPress={() => {
                          setReaderOpen(false);
                          setFilterTag(tg);
                          setViewTab('browse');
                          setShowFilters(true);
                        }}
                      >
                        <Tag size={10} color="#475569" />
                        <Text style={styles.tagPillText}>#{tg}</Text>
                      </TouchableOpacity>
                    ))}
                    {readerCollections.map((col) => (
                      <TouchableOpacity
                        key={col.id}
                        style={styles.collectionReaderPill}
                        onPress={() => {
                          setReaderOpen(false);
                          setFilterCollectionId(String(col.id));
                          setViewTab('browse');
                        }}
                      >
                        <Layers size={10} color="#17365D" />
                        <Text style={styles.collectionReaderPillText}>{col.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {/* Toolbar */}
                <View style={styles.readerToolbar}>
                  <TouchableOpacity
                    style={styles.toolChipBtn}
                    onPress={() => handleShareLink(readerArticle)}
                  >
                    <Share2 size={13} color="#17365D" />
                    <Text style={styles.toolChipText}>Share Link</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.toolChipBtn}
                    onPress={() => openEmailShareModal(readerArticle)}
                  >
                    <Mail size={13} color="#2878C7" />
                    <Text style={[styles.toolChipText, { color: '#2878C7' }]}>Email</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.toolChipBtn}
                    onPress={() => {
                      setInspectedVersion(null);
                      setVersionsOpen(true);
                    }}
                  >
                    <History size={13} color="#475569" />
                    <Text style={styles.toolChipText}>
                      Versions ({readerVersions.length})
                    </Text>
                  </TouchableOpacity>
                  {readerCaps.canEdit && (
                    <>
                      <TouchableOpacity
                        style={styles.toolChipBtn}
                        onPress={() => openCreateEditor(readerArticle)}
                      >
                        <Pencil size={13} color="#2878C7" />
                        <Text style={[styles.toolChipText, { color: '#2878C7' }]}>Edit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.toolChipBtn}
                        onPress={handleArchiveRestore}
                      >
                        <RotateCcw size={13} color="#64748B" />
                        <Text style={styles.toolChipText}>
                          {readerArticle.status === 'archived' ? 'Restore' : 'Archive'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>

                {/* Article Intro/Body Text */}
                {Boolean(stripHtml(readerArticle.content_html || readerArticle.content_text)) && (
                  <View style={styles.readerBodyCard}>
                    <Text style={styles.readerBodyText}>
                      {stripHtml(readerArticle.content_html || readerArticle.content_text)}
                    </Text>
                  </View>
                )}

                {/* FAQ Accordion */}
                {readerArticle.article_type === 'faq' &&
                  Array.isArray(readerArticle.faq_items) &&
                  readerArticle.faq_items.length > 0 && (
                    <View style={styles.faqSection}>
                      {readerArticle.faq_items.map((item, idx) => {
                        const open = Boolean(openFaqIdx[idx]);
                        return (
                          <View key={idx} style={styles.faqItemCard}>
                            <TouchableOpacity
                              style={styles.faqQuestionRow}
                              onPress={() =>
                                setOpenFaqIdx((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                            >
                              <Text style={styles.faqQuestionText}>
                                Q{idx + 1}. {item.question}
                              </Text>
                              <ChevronDown size={16} color="#64748B" />
                            </TouchableOpacity>
                            {open && <Text style={styles.faqAnswerText}>{item.answer}</Text>}
                          </View>
                        );
                      })}
                    </View>
                  )}

                {/* Helpfulness Feedback */}
                <View style={styles.feedbackCard}>
                  <Text style={styles.feedbackTitle}>Was this article helpful?</Text>
                  <View style={styles.feedbackBtnRow}>
                    <TouchableOpacity
                      style={[
                        styles.feedbackBtn,
                        feedbackHelpful === true && styles.feedbackBtnYesActive,
                      ]}
                      onPress={() => handleSubmitHelpful(true)}
                      disabled={submittingFeedback}
                    >
                      <ThumbsUp
                        size={14}
                        color={feedbackHelpful === true ? '#15803D' : '#64748B'}
                      />
                      <Text
                        style={[
                          styles.feedbackBtnText,
                          feedbackHelpful === true && { color: '#15803D', fontWeight: '700' },
                        ]}
                      >
                        Yes ({Number(readerArticle.helpful_count || 0)})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.feedbackBtn,
                        feedbackHelpful === false && styles.feedbackBtnNoActive,
                      ]}
                      onPress={() => handleSubmitHelpful(false)}
                    >
                      <ThumbsDown
                        size={14}
                        color={feedbackHelpful === false ? '#BE123C' : '#64748B'}
                      />
                      <Text
                        style={[
                          styles.feedbackBtnText,
                          feedbackHelpful === false && { color: '#BE123C', fontWeight: '700' },
                        ]}
                      >
                        Not Helpful ({Number(readerArticle.not_helpful_count || 0)})
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {feedbackHelpful === false && (
                    <View style={styles.negFeedbackBox}>
                      <View style={styles.tagsRow}>
                        {REASON_CODE_OPTIONS.map((rc) => (
                          <TouchableOpacity
                            key={rc.value}
                            style={[
                              styles.hlTabPill,
                              feedbackReason === rc.value && styles.hlTabPillActive,
                            ]}
                            onPress={() => setFeedbackReason(rc.value)}
                          >
                            <Text
                              style={[
                                styles.hlTabText,
                                feedbackReason === rc.value && styles.hlTabTextActive,
                              ]}
                            >
                              {rc.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <TextInput
                        style={[styles.formInput, { marginTop: 8, marginBottom: 8 }]}
                        placeholder="What should be updated?"
                        value={feedbackComment}
                        onChangeText={setFeedbackComment}
                      />
                      <TouchableOpacity
                        style={styles.submitBtn}
                        onPress={handleSubmitNegativeFeedback}
                        disabled={submittingFeedback}
                      >
                        <Text style={styles.submitBtnText}>Submit Feedback</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Owner Feedback Log */}
                  {readerCaps.canEdit &&
                    readerFeedbackLog.filter((f) => !f.is_helpful || f.comment).length > 0 && (
                      <View style={styles.feedbackLogSection}>
                        <Text style={styles.feedbackLogTitle}>Reader Feedback Log</Text>
                        {readerFeedbackLog
                          .filter((f) => !f.is_helpful || f.comment)
                          .map((fb) => (
                            <View key={fb.id} style={styles.feedbackLogItem}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.feedbackLogUser}>
                                  {fb.user_name}
                                  {fb.reason_code ? ` [${fb.reason_code}]` : ''}
                                </Text>
                                {fb.comment ? (
                                  <Text style={styles.feedbackLogComment}>{fb.comment}</Text>
                                ) : null}
                              </View>
                              {!fb.is_resolved ? (
                                <TouchableOpacity
                                  style={styles.resolveSmallBtn}
                                  onPress={() => handleResolveFeedback(fb.id)}
                                >
                                  <Text style={styles.resolveSmallBtnText}>Resolve</Text>
                                </TouchableOpacity>
                              ) : (
                                <Text style={styles.resolvedLabel}>Resolved</Text>
                              )}
                            </View>
                          ))}
                      </View>
                    )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ========================================================================= */}
      {/* VERSION HISTORY MODAL */}
      {/* ========================================================================= */}
      <Modal
        visible={versionsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setVersionsOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <History size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  Version History ({readerVersions.length})
                </Text>
              </View>
              <TouchableOpacity onPress={() => setVersionsOpen(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
              {inspectedVersion ? (
                <View style={{ gap: 10 }}>
                  <View style={styles.sectionHeaderRow}>
                    <TouchableOpacity onPress={() => setInspectedVersion(null)}>
                      <Text style={styles.viewAllLink}>← Back to list</Text>
                    </TouchableOpacity>
                    {readerCaps.canEdit && (
                      <TouchableOpacity
                        style={styles.smallSolidBtn}
                        onPress={() => handleRestoreVersion(inspectedVersion.version_number)}
                      >
                        <Text style={styles.smallSolidBtnText}>
                          Restore v{inspectedVersion.version_number}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <View style={styles.readerBodyCard}>
                    <Text style={styles.articleTitle}>
                      v{inspectedVersion.version_number} — {inspectedVersion.title}
                    </Text>
                    <Text style={styles.articleMeta}>
                      {inspectedVersion.editor_name} •{' '}
                      {inspectedVersion.created_at
                        ? new Date(inspectedVersion.created_at).toLocaleString()
                        : ''}
                    </Text>
                    <Text style={[styles.readerBodyText, { marginTop: 10 }]}>
                      {stripHtml(inspectedVersion.content_html || inspectedVersion.content_text)}
                    </Text>
                  </View>
                </View>
              ) : readerVersions.length === 0 ? (
                <Text style={styles.emptySub}>No version snapshots recorded.</Text>
              ) : (
                readerVersions.map((v) => (
                  <View key={v.id} style={styles.articleCard}>
                    <View style={styles.articleTopRow}>
                      <Text style={styles.articleTitle}>v{v.version_number}</Text>
                      <Text style={styles.tagPillText}>{v.status_snapshot}</Text>
                    </View>
                    <Text style={styles.articleSummary}>
                      {v.change_summary || v.title}
                    </Text>
                    <Text style={styles.articleMeta}>
                      {v.editor_name} •{' '}
                      {v.created_at ? new Date(v.created_at).toLocaleString() : ''}
                    </Text>
                    <View style={[styles.feedbackBtnRow, { marginTop: 8 }]}>
                      <TouchableOpacity
                        style={styles.cancelBtn}
                        disabled={loadingVersion}
                        onPress={() => handleInspectVersion(v.version_number)}
                      >
                        <Text style={styles.cancelBtnText}>Inspect</Text>
                      </TouchableOpacity>
                      {readerCaps.canEdit && (
                        <TouchableOpacity
                          style={styles.submitBtn}
                          onPress={() => handleRestoreVersion(v.version_number)}
                        >
                          <Text style={styles.submitBtnText}>Restore</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ========================================================================= */}
      {/* EMAIL SHARE MODAL (KbEmailShareModal.jsx parity) */}
      {/* ========================================================================= */}
      <Modal
        visible={Boolean(emailModalArticle)}
        transparent
        animationType="slide"
        onRequestClose={() => setEmailModalArticle(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <Mail size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Share Article via Email</Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {emailModalArticle?.title}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setEmailModalArticle(null)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {emailModalArticle &&
                ['department', 'user_types', 'restricted'].includes(
                  emailModalArticle.visibility || ''
                ) && (
                  <View style={styles.staleWarnBanner}>
                    <Lock size={14} color="#B45309" />
                    <Text style={[styles.alertStripSub, { flex: 1 }]}>
                      Restricted access ({emailModalArticle.visibility}). Email will send a
                      permission-aware link only without content excerpt.
                    </Text>
                  </View>
                )}

              <Text style={styles.formLabel}>Recipients</Text>
              {emailRecipients.length > 0 && (
                <View style={styles.tagsRow}>
                  {emailRecipients.map((em) => (
                    <TouchableOpacity
                      key={em}
                      style={styles.tagPill}
                      onPress={() =>
                        setEmailRecipients((prev) => prev.filter((x) => x !== em))
                      }
                    >
                      <Text style={styles.tagPillText}>{em} ×</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={[styles.searchRow, { marginBottom: 8 }]}>
                <TextInput
                  style={[styles.formInput, { flex: 1 }]}
                  placeholder="Enter email address..."
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={emailManualInput}
                  onChangeText={setEmailManualInput}
                />
                <TouchableOpacity
                  style={styles.smallSolidBtn}
                  onPress={() => handleAddEmailRecipient(emailManualInput)}
                >
                  <Text style={styles.smallSolidBtnText}>Add</Text>
                </TouchableOpacity>
              </View>

              <TextInput
                style={[styles.formInput, { marginBottom: 6 }]}
                placeholder="Search workspace members..."
                value={emailUserSearch}
                onChangeText={setEmailUserSearch}
              />
              {filteredEmailUsers.length > 0 && (
                <View style={styles.tagsRow}>
                  {filteredEmailUsers.map((u) => (
                    <TouchableOpacity
                      key={u.id}
                      style={styles.hlTabPill}
                      onPress={() => handleAddEmailRecipient(u.email)}
                    >
                      <Text style={styles.hlTabText}>+ {u.name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Subject</Text>
                <TextInput
                  style={styles.formInput}
                  value={emailSubject}
                  onChangeText={setEmailSubject}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Personal Note (Optional)</Text>
                <TextInput
                  style={[styles.formInput, styles.formTextarea]}
                  multiline
                  placeholder="Add context for recipients..."
                  value={emailNote}
                  onChangeText={setEmailNote}
                />
              </View>

              {emailModalArticle &&
                !['department', 'user_types', 'restricted'].includes(
                  emailModalArticle.visibility || ''
                ) && (
                  <View style={styles.pinSwitchRow}>
                    <Text style={styles.feedbackTitle}>Include Content Excerpt</Text>
                    <Switch
                      value={emailIncludeExcerpt}
                      onValueChange={setEmailIncludeExcerpt}
                      trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
                      thumbColor={emailIncludeExcerpt ? '#17365D' : '#F8FAFC'}
                    />
                  </View>
                )}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setEmailModalArticle(null)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                disabled={sendingEmail}
                onPress={handleSendEmailShare}
              >
                {sendingEmail ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>Send Email</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* CREATE / EDIT ARTICLE MODAL (ALL WEB FIELDS MATCHED) */}
      {/* ========================================================================= */}
      <Modal
        visible={editorOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEditorOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <BookOpen size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {editingArticleId ? 'Edit KB Article' : 'New Article / FAQ'}
                </Text>
                <Text style={styles.modalSub}>
                  Draft, apply templates, set ACLs &amp; review schedule
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setEditorOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {/* Start from Template */}
              {!editingArticleId && templates.length > 0 && (
                <View style={styles.formGroup}>
                  <View style={styles.templateLabelRow}>
                    <Sparkles size={13} color="#2878C7" />
                    <Text style={styles.formLabel}>Start from Template</Text>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalGap}
                  >
                    {templates.map((tpl) => {
                      const active = String(artTemplateId) === String(tpl.id);
                      return (
                        <TouchableOpacity
                          key={tpl.id}
                          style={[styles.hlTabPill, active && styles.hlTabPillActive]}
                          onPress={() => handleApplyTemplate(tpl)}
                        >
                          <Text style={[styles.hlTabText, active && styles.hlTabTextActive]}>
                            {tpl.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {/* Format */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Format</Text>
                <View style={styles.typeChipsRow}>
                  {(['article', 'faq'] as const).map((tp) => (
                    <TouchableOpacity
                      key={tp}
                      style={[styles.hlTabPill, artType === tp && styles.hlTabPillActive]}
                      onPress={() => setArtType(tp)}
                    >
                      <Text
                        style={[styles.hlTabText, artType === tp && styles.hlTabTextActive]}
                      >
                        {tp === 'article' ? 'Rich Article' : 'FAQ Q&A Builder'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Version Change Note */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Version Change Note</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="e.g. Updated VPN steps"
                  value={artChangeSummary}
                  onChangeText={setArtChangeSummary}
                />
              </View>

              {/* Title */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>
                  Title <Text style={styles.requiredAsterisk}>*</Text>
                </Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="Enter clear, searchable title..."
                  value={artTitle}
                  onChangeText={setArtTitle}
                />
              </View>

              {/* Summary */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Summary</Text>
                <TextInput
                  style={[styles.formInput, { minHeight: 58, textAlignVertical: 'top' }]}
                  multiline
                  placeholder="Short executive summary shown in search & email..."
                  value={artSummary}
                  onChangeText={setArtSummary}
                />
              </View>

              {/* Article Content / Introductory Notes */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>
                  {artType === 'faq' ? 'Introductory Notes (Optional)' : 'Article Content'}
                </Text>
                <TextInput
                  style={[styles.formInput, { minHeight: 120, textAlignVertical: 'top' }]}
                  placeholder="Write documentation, SOP steps, or instructions..."
                  multiline
                  value={artBodyText}
                  onChangeText={setArtBodyText}
                />
              </View>

              {/* FAQ Q&A Builder */}
              {artType === 'faq' && (
                <View style={styles.formGroup}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.formLabel}>FAQ Questions &amp; Answers</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setArtFaqItems((prev) => [...prev, { question: '', answer: '' }])
                      }
                    >
                      <Text style={styles.viewAllLink}>+ Add Q&amp;A</Text>
                    </TouchableOpacity>
                  </View>
                  {artFaqItems.map((fq, idx) => (
                    <View key={idx} style={styles.faqEditorBox}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={styles.faqNumText}>Question #{idx + 1}</Text>
                        {artFaqItems.length > 1 && (
                          <TouchableOpacity
                            onPress={() =>
                              setArtFaqItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Text style={{ fontSize: 11, color: '#DC2626', fontWeight: '700' }}>
                              Remove
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      <TextInput
                        style={[styles.formInput, { marginBottom: 6 }]}
                        placeholder="Question..."
                        value={fq.question}
                        onChangeText={(t) =>
                          setArtFaqItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, question: t } : x))
                          )
                        }
                      />
                      <TextInput
                        style={[styles.formInput, styles.formTextarea]}
                        placeholder="Clear, concise answer..."
                        multiline
                        value={fq.answer}
                        onChangeText={(t) =>
                          setArtFaqItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, answer: t } : x))
                          )
                        }
                      />
                    </View>
                  ))}
                </View>
              )}

              {/* Category Dropdown */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Category</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setEditorDropdown(editorDropdown === 'category' ? null : 'category')
                  }
                >
                  <Text style={styles.dropdownTriggerText}>
                    {artCategoryId
                      ? categories.find((c) => String(c.id) === artCategoryId)?.name ||
                        'Category'
                      : 'Uncategorized'}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {editorDropdown === 'category' && (
                  <View style={styles.dropdownMenu}>
                    <TouchableOpacity
                      style={[
                        styles.dropdownOption,
                        !artCategoryId && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setArtCategoryId('');
                        setEditorDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>Uncategorized</Text>
                    </TouchableOpacity>
                    {categories.map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[
                          styles.dropdownOption,
                          artCategoryId === String(c.id) && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setArtCategoryId(String(c.id));
                          setEditorDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{c.name}</Text>
                        {artCategoryId === String(c.id) && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* Collections Multi-Select */}
              {collections.length > 0 && (
                <View style={styles.formGroup}>
                  <Text style={styles.formLabel}>Collections</Text>
                  <View style={styles.tagsRow}>
                    {collections.map((col) => {
                      const active = artCollectionIds.includes(col.id);
                      return (
                        <TouchableOpacity
                          key={col.id}
                          style={[styles.hlTabPill, active && styles.hlTabPillActive]}
                          onPress={() =>
                            setArtCollectionIds((prev) =>
                              active ? prev.filter((x) => x !== col.id) : [...prev, col.id]
                            )
                          }
                        >
                          <Text style={[styles.hlTabText, active && styles.hlTabTextActive]}>
                            {col.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Priority & Article Owner */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Priority</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setEditorDropdown(editorDropdown === 'priority' ? null : 'priority')
                  }
                >
                  <Text style={styles.dropdownTriggerText}>
                    {PRIORITY_META[artPriority]?.label || 'Medium'}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {editorDropdown === 'priority' && (
                  <View style={styles.dropdownMenu}>
                    {(['low', 'medium', 'high', 'urgent'] as const).map((p) => (
                      <TouchableOpacity
                        key={p}
                        style={[
                          styles.dropdownOption,
                          artPriority === p && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setArtPriority(p);
                          setEditorDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>
                          {PRIORITY_META[p].label}
                        </Text>
                        {artPriority === p && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Article Owner</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setEditorDropdown(editorDropdown === 'owner' ? null : 'owner')
                  }
                >
                  <Text style={styles.dropdownTriggerText}>
                    {directoryUsers.find((u) => String(u.id) === artOwnerId)?.name ||
                      (String(user?.id) === artOwnerId ? user?.name : null) ||
                      'Me'}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {editorDropdown === 'owner' && (
                  <View style={styles.dropdownMenu}>
                    <TouchableOpacity
                      style={[
                        styles.dropdownOption,
                        String(user?.id) === artOwnerId && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setArtOwnerId(String(user?.id || ''));
                        setEditorDropdown(null);
                      }}
                    >
                      <Text style={styles.dropdownOptionText}>
                        Me ({user?.name || 'Current User'})
                      </Text>
                    </TouchableOpacity>
                    {directoryUsers
                      .filter((u) => String(u.id) !== String(user?.id))
                      .slice(0, 20)
                      .map((u) => (
                        <TouchableOpacity
                          key={u.id}
                          style={[
                            styles.dropdownOption,
                            String(u.id) === artOwnerId && styles.dropdownOptionSelected,
                          ]}
                          onPress={() => {
                            setArtOwnerId(String(u.id));
                            setEditorDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptionText}>{u.name}</Text>
                        </TouchableOpacity>
                      ))}
                  </View>
                )}
              </View>

              {/* Review Interval & Next Review Date */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Review Interval</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setEditorDropdown(editorDropdown === 'interval' ? null : 'interval')
                  }
                >
                  <Text style={styles.dropdownTriggerText}>{artReviewIntervalDays} days</Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {editorDropdown === 'interval' && (
                  <View style={styles.dropdownMenu}>
                    {[30, 90, 180, 365].map((days) => (
                      <TouchableOpacity
                        key={days}
                        style={[
                          styles.dropdownOption,
                          artReviewIntervalDays === days && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setArtReviewIntervalDays(days);
                          setArtNextReviewDate(addDaysYmd(days));
                          setEditorDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{days} days</Text>
                        {artReviewIntervalDays === days && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Next Review Date</Text>
                <DateTimePickerField
                  mode="date"
                  value={artNextReviewDate}
                  onChange={setArtNextReviewDate}
                  placeholder="YYYY-MM-DD"
                />
              </View>

              {/* Tags */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Tags</Text>
                <View style={[styles.searchRow, { marginBottom: 6 }]}>
                  <TextInput
                    style={[styles.formInput, { flex: 1 }]}
                    placeholder="Add tag (e.g. vpn)..."
                    value={artTagInput}
                    onChangeText={setArtTagInput}
                    onSubmitEditing={handleAddTagChip}
                  />
                  <TouchableOpacity style={styles.smallSolidBtn} onPress={handleAddTagChip}>
                    <Text style={styles.smallSolidBtnText}>Add</Text>
                  </TouchableOpacity>
                </View>
                {artTags.length > 0 && (
                  <View style={styles.tagsRow}>
                    {artTags.map((t) => (
                      <TouchableOpacity
                        key={t}
                        style={styles.tagPill}
                        onPress={() => setArtTags((prev) => prev.filter((x) => x !== t))}
                      >
                        <Text style={styles.tagPillText}>#{t} ×</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* Labels */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Labels</Text>
                <View style={styles.tagsRow}>
                  {LABEL_PALETTE.map((lbl) => {
                    const active = artLabels.some((l) => l.name === lbl.name);
                    return (
                      <TouchableOpacity
                        key={lbl.name}
                        style={[
                          styles.hlTabPill,
                          active && { backgroundColor: lbl.color, borderColor: lbl.color },
                        ]}
                        onPress={() => handleToggleLabel(lbl)}
                      >
                        <Text style={[styles.hlTabText, active && { color: '#FFFFFF' }]}>
                          {lbl.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Pin Switch */}
              <View style={styles.pinSwitchRow}>
                <Text style={styles.feedbackTitle}>Pin to Knowledge Home</Text>
                <Switch
                  value={artPinned}
                  onValueChange={setArtPinned}
                  trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
                  thumbColor={artPinned ? '#17365D' : '#F8FAFC'}
                />
              </View>

              {/* Visibility & ACL */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Permission-Aware Visibility</Text>
                <TouchableOpacity
                  style={styles.dropdownTrigger}
                  onPress={() =>
                    setEditorDropdown(editorDropdown === 'visibility' ? null : 'visibility')
                  }
                >
                  <Text style={styles.dropdownTriggerText}>
                    {VISIBILITY_OPTIONS.find((v) => v.value === artVisibility)?.label ||
                      'Company-Wide'}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {editorDropdown === 'visibility' && (
                  <View style={styles.dropdownMenu}>
                    {VISIBILITY_OPTIONS.map((v) => (
                      <TouchableOpacity
                        key={v.value}
                        style={[
                          styles.dropdownOption,
                          artVisibility === v.value && styles.dropdownOptionSelected,
                        ]}
                        onPress={() => {
                          setArtVisibility(v.value);
                          setEditorDropdown(null);
                        }}
                      >
                        <Text style={styles.dropdownOptionText}>{v.label}</Text>
                        {artVisibility === v.value && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {(artVisibility === 'department' || artVisibility === 'restricted') &&
                  departments.length > 0 && (
                    <View style={styles.aclSectionBox}>
                      <Text style={styles.aclSectionLabel}>Allowed Departments</Text>
                      <View style={styles.tagsRow}>
                        {departments.map((d) => {
                          const active = artAclTargets.some(
                            (p) =>
                              p.target_type === 'department' &&
                              Number(p.target_id) === Number(d.id)
                          );
                          return (
                            <TouchableOpacity
                              key={d.id}
                              style={[styles.hlTabPill, active && styles.hlTabPillActive]}
                              onPress={() => handleToggleAcl('department', d.id)}
                            >
                              <Text
                                style={[styles.hlTabText, active && styles.hlTabTextActive]}
                              >
                                {d.department_name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                {(artVisibility === 'user_types' || artVisibility === 'restricted') &&
                  userTypes.length > 0 && (
                    <View style={styles.aclSectionBox}>
                      <Text style={styles.aclSectionLabel}>Allowed User Types</Text>
                      <View style={styles.tagsRow}>
                        {userTypes.map((ut) => {
                          const active = artAclTargets.some(
                            (p) =>
                              p.target_type === 'user_type' &&
                              Number(p.target_id) === Number(ut.id)
                          );
                          return (
                            <TouchableOpacity
                              key={ut.id}
                              style={[styles.hlTabPill, active && styles.hlTabPillActive]}
                              onPress={() => handleToggleAcl('user_type', ut.id)}
                            >
                              <Text
                                style={[styles.hlTabText, active && styles.hlTabTextActive]}
                              >
                                {ut.type_name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                {artVisibility === 'restricted' && directoryUsers.length > 0 && (
                  <View style={styles.aclSectionBox}>
                    <Text style={styles.aclSectionLabel}>Allowed Individual Users</Text>
                    <View style={styles.tagsRow}>
                      {directoryUsers.slice(0, 25).map((u) => {
                        const active = artAclTargets.some(
                          (p) => p.target_type === 'user' && Number(p.target_id) === Number(u.id)
                        );
                        return (
                          <TouchableOpacity
                            key={u.id}
                            style={[styles.hlTabPill, active && styles.hlTabPillActive]}
                            onPress={() => handleToggleAcl('user', u.id)}
                          >
                            <Text style={[styles.hlTabText, active && styles.hlTabTextActive]}>
                              {u.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => handleSaveArticle('draft')}
                disabled={savingArticle}
              >
                <Text style={styles.cancelBtnText}>Draft</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.submitBtn, { backgroundColor: '#4F46E5' }]}
                onPress={() => handleSaveArticle('in_review')}
                disabled={savingArticle}
              >
                <Text style={styles.submitBtnText}>Review</Text>
              </TouchableOpacity>
              {canReview && (
                <TouchableOpacity
                  style={styles.submitBtn}
                  onPress={() => handleSaveArticle('published')}
                  disabled={savingArticle}
                >
                  {savingArticle ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.submitBtnText}>Publish</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* ADD CATEGORY MODAL (with Accent Color Picker) */}
      {/* ========================================================================= */}
      <Modal
        visible={catModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCatModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Create KB Category</Text>
            <TextInput
              style={[styles.formInput, { marginBottom: 10 }]}
              placeholder="Category Name *"
              value={catName}
              onChangeText={setCatName}
            />
            <TextInput
              style={[styles.formInput, { marginBottom: 10 }]}
              placeholder="Description (Optional)"
              value={catDesc}
              onChangeText={setCatDesc}
            />
            <Text style={styles.formLabel}>Accent Color</Text>
            <View style={[styles.tagsRow, { marginBottom: 14 }]}>
              {ACCENT_COLORS.map((hex) => (
                <TouchableOpacity
                  key={hex}
                  onPress={() => setCatColor(hex)}
                  style={[
                    styles.colorSwatch,
                    { backgroundColor: hex },
                    catColor === hex && styles.colorSwatchActive,
                  ]}
                />
              ))}
            </View>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setCatModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleCreateCategory}
                disabled={savingTax}
              >
                <Text style={styles.submitBtnText}>Create</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ========================================================================= */}
      {/* ADD COLLECTION MODAL (with Cover Color Picker) */}
      {/* ========================================================================= */}
      <Modal
        visible={colModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setColModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <Text style={styles.promptTitle}>Create Curated Collection</Text>
            <TextInput
              style={[styles.formInput, { marginBottom: 10 }]}
              placeholder="Collection Name *"
              value={colName}
              onChangeText={setColName}
            />
            <TextInput
              style={[styles.formInput, { marginBottom: 10 }]}
              placeholder="Description (Optional)"
              value={colDesc}
              onChangeText={setColDesc}
            />
            <Text style={styles.formLabel}>Cover Color</Text>
            <View style={[styles.tagsRow, { marginBottom: 14 }]}>
              {ACCENT_COLORS.map((hex) => (
                <TouchableOpacity
                  key={hex}
                  onPress={() => setColColor(hex)}
                  style={[
                    styles.colorSwatch,
                    { backgroundColor: hex },
                    colColor === hex && styles.colorSwatchActive,
                  ]}
                />
              ))}
            </View>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setColModalOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleCreateCollection}
                disabled={savingTax}
              >
                <Text style={styles.submitBtnText}>Create</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ========================================================================= */}
      {/* REVIEW QUEUE & CONTENT HEALTH MODAL (ReviewQueuePage.jsx parity) */}
      {/* ========================================================================= */}
      <Modal
        visible={reviewModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setReviewModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <Clock size={18} color="#17365D" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Review Queue &amp; Content Health</Text>
                <Text style={styles.modalSub}>Approve drafts, diffs &amp; stale alerts</Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setReviewModalOpen(false)}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Primary Tabs: Approval Queue vs Stale Alerts */}
            <View style={[styles.modeTabsRow, { paddingHorizontal: 16, paddingTop: 10 }]}>
              <TouchableOpacity
                style={[styles.modeTabBtn, reviewHealthTab === 'reviews' && styles.modeTabBtnActive]}
                onPress={() => setReviewHealthTab('reviews')}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    reviewHealthTab === 'reviews' && styles.modeTabTextActive,
                  ]}
                >
                  Approval Queue ({reviewsList.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeTabBtn, reviewHealthTab === 'stale' && styles.modeTabBtnActive]}
                onPress={() => setReviewHealthTab('stale')}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    reviewHealthTab === 'stale' && styles.modeTabTextActive,
                  ]}
                >
                  Stale Alerts ({staleAlerts.length})
                </Text>
              </TouchableOpacity>
            </View>

            {reviewHealthTab === 'reviews' ? (
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                keyboardShouldPersistTaps="handled"
              >
                {selectedReviewId ? (
                  loadingReviewDetail ? (
                    <ActivityIndicator size="large" color={theme.colors.primary} />
                  ) : reviewDetail?.review ? (
                    <View style={{ gap: 10 }}>
                      <View style={styles.sectionHeaderRow}>
                        <TouchableOpacity
                          onPress={() => {
                            setSelectedReviewId(null);
                            setReviewDetail(null);
                          }}
                        >
                          <Text style={styles.viewAllLink}>← Back to Queue</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            const targetArticleId = reviewDetail.review?.article_id;
                            setReviewModalOpen(false);
                            if (targetArticleId) {
                              openArticleReader(targetArticleId);
                            }
                          }}
                        >
                          <Text style={styles.viewAllLink}>Open Article</Text>
                        </TouchableOpacity>
                      </View>

                      <Text style={styles.articleTitle}>
                        {reviewDetail.submittedVersion?.title ||
                          reviewDetail.review?.current_title}
                      </Text>
                      <Text style={styles.articleMeta}>
                        Submitted v{reviewDetail.review?.version_number}
                        {reviewDetail.publishedVersion
                          ? ` vs live v${reviewDetail.publishedVersion.version_number}`
                          : ' (New publication)'}
                      </Text>

                      {/* Diff Summary */}
                      {reviewDetail.publishedVersion && (
                        <View style={styles.readerBodyCard}>
                          <Text style={styles.feedbackTitle}>Change Diff Summary</Text>
                          {reviewDiff.removed.length === 0 && reviewDiff.added.length === 0 ? (
                            <Text style={styles.articleMeta}>No body text changes detected.</Text>
                          ) : (
                            <>
                              {reviewDiff.removed.map((ln, idx) => (
                                <Text key={`rm-${idx}`} style={styles.diffRemovedLine}>
                                  - {ln}
                                </Text>
                              ))}
                              {reviewDiff.added.map((ln, idx) => (
                                <Text key={`ad-${idx}`} style={styles.diffAddedLine}>
                                  + {ln}
                                </Text>
                              ))}
                            </>
                          )}
                        </View>
                      )}

                      {/* Submitted Preview */}
                      <View style={styles.readerBodyCard}>
                        <Text style={styles.feedbackTitle}>Submitted Content Preview</Text>
                        <Text style={styles.readerBodyText}>
                          {stripHtml(reviewDetail.submittedVersion?.content_html) || 'FAQ / empty body'}
                        </Text>
                      </View>

                      {/* Inline Review Comments */}
                      <View style={styles.feedbackCard}>
                        <View style={styles.templateLabelRow}>
                          <MessageSquare size={13} color="#17365D" />
                          <Text style={styles.feedbackTitle}>
                            Review Comments ({reviewDetail.comments?.length || 0})
                          </Text>
                        </View>
                        {(reviewDetail.comments || []).map((c) => (
                          <View key={c.id} style={styles.feedbackLogItem}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.feedbackLogUser}>
                                {c.author_name}
                                {c.section_ref ? ` [${c.section_ref}]` : ''}
                              </Text>
                              <Text style={styles.feedbackLogComment}>{c.comment_text}</Text>
                            </View>
                            {!c.is_resolved ? (
                              <TouchableOpacity
                                style={styles.resolveSmallBtn}
                                onPress={async () => {
                                  await resolveKbReviewCommentApi(c.id, currentCompanyId);
                                  handleSelectReview(selectedReviewId);
                                }}
                              >
                                <Text style={styles.resolveSmallBtnText}>Resolve</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={styles.resolvedLabel}>Resolved</Text>
                            )}
                          </View>
                        ))}
                        <View style={[styles.searchRow, { marginTop: 8 }]}>
                          <TextInput
                            style={[styles.formInput, { flex: 1 }]}
                            placeholder="Add review comment..."
                            value={reviewCommentText}
                            onChangeText={setReviewCommentText}
                          />
                          <TouchableOpacity
                            style={styles.smallSolidBtn}
                            onPress={handleAddReviewComment}
                          >
                            <Text style={styles.smallSolidBtnText}>Post</Text>
                          </TouchableOpacity>
                        </View>
                      </View>

                      {canReview && reviewDetail.review.status === 'pending' && (
                        <View style={styles.feedbackCard}>
                          <Text style={styles.feedbackTitle}>Decision</Text>
                          <TextInput
                            style={[styles.formInput, { marginBottom: 10 }]}
                            placeholder="Decision note (required if requesting changes)..."
                            value={reviewDecisionNote}
                            onChangeText={setReviewDecisionNote}
                          />
                          <View style={styles.feedbackBtnRow}>
                            <TouchableOpacity
                              style={[styles.cancelBtn, { paddingVertical: 9 }]}
                              disabled={processingReview}
                              onPress={handleRequestChanges}
                            >
                              <Text style={styles.cancelBtnText}>Request Changes</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.submitBtn, { paddingVertical: 9 }]}
                              disabled={processingReview}
                              onPress={handleApproveReview}
                            >
                              <Text style={styles.submitBtnText}>Approve &amp; Publish</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}
                    </View>
                  ) : null
                ) : (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={[styles.horizontalGap, { marginBottom: 10 }]}
                    >
                      {(['pending', 'changes_requested', 'approved', 'all'] as const).map((st) => (
                        <TouchableOpacity
                          key={st}
                          style={[
                            styles.hlTabPill,
                            reviewStatusFilter === st && styles.hlTabPillActive,
                          ]}
                          onPress={() => {
                            setReviewStatusFilter(st);
                            loadReviewQueueAndStale(st);
                          }}
                        >
                          <Text
                            style={[
                              styles.hlTabText,
                              reviewStatusFilter === st && styles.hlTabTextActive,
                            ]}
                          >
                            {st.replace('_', ' ')}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>

                    {reviewLoading ? (
                      <ActivityIndicator size="large" color={theme.colors.primary} />
                    ) : reviewsList.length === 0 ? (
                      <View style={styles.centerStateBox}>
                        <Text style={styles.emptyTitle}>Review Queue Clear</Text>
                        <Text style={styles.emptySub}>
                          No submissions match status "{reviewStatusFilter}".
                        </Text>
                      </View>
                    ) : (
                      reviewsList.map((rev) => (
                        <TouchableOpacity
                          key={rev.id}
                          style={styles.articleCard}
                          onPress={() => handleSelectReview(rev.id)}
                        >
                          <Text style={styles.articleTitle}>
                            {rev.title || rev.article_title || `Article #${rev.article_id}`}
                          </Text>
                          <Text style={styles.articleMeta}>
                            v{rev.version_number || 1} •{' '}
                            {rev.submitter_name || rev.requester_name || 'Author'} •{' '}
                            {rev.status}
                          </Text>
                          {rev.submission_note ? (
                            <Text style={[styles.articleSummary, { marginTop: 4 }]}>
                              "{rev.submission_note}"
                            </Text>
                          ) : null}
                        </TouchableOpacity>
                      ))
                    )}
                  </>
                )}
              </ScrollView>
            ) : (
              /* Stale Content Alerts Tab */
              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
              >
                {canReview && (
                  <TouchableOpacity
                    style={[styles.smallOutlineBtn, { alignSelf: 'flex-end', marginBottom: 10 }]}
                    onPress={async () => {
                      const res = await triggerKbStaleScanApi(currentCompanyId);
                      Alert.alert(
                        'Scan Complete',
                        `Created ${res.alertsCreated || 0} new stale alert(s).`
                      );
                      loadReviewQueueAndStale(reviewStatusFilter);
                    }}
                  >
                    <RefreshCw size={12} color="#2878C7" />
                    <Text style={styles.smallOutlineText}>Run Freshness Scan</Text>
                  </TouchableOpacity>
                )}

                {loadingStale ? (
                  <ActivityIndicator size="large" color={theme.colors.primary} />
                ) : staleAlerts.length === 0 ? (
                  <View style={styles.centerStateBox}>
                    <Text style={styles.emptyTitle}>All Articles Are Fresh!</Text>
                    <Text style={styles.emptySub}>
                      No overdue reviews or low-helpfulness alerts right now.
                    </Text>
                  </View>
                ) : (
                  staleAlerts.map((al) => (
                    <View key={al.id} style={styles.articleCard}>
                      <Text style={styles.tagPillText}>
                        {al.alert_type.replace(/_/g, ' ').toUpperCase()} • {al.owner_name}
                      </Text>
                      <Text style={[styles.articleTitle, { marginTop: 4 }]}>{al.title}</Text>
                      {al.message ? <Text style={styles.articleSummary}>{al.message}</Text> : null}
                      <View style={[styles.feedbackBtnRow, { marginTop: 8 }]}>
                        <TouchableOpacity
                          style={[styles.submitBtn, { paddingVertical: 8 }]}
                          onPress={async () => {
                            await resolveKbStaleAlertApi(al.id, {}, currentCompanyId);
                            loadReviewQueueAndStale(reviewStatusFilter);
                            loadHomeData(currentCompanyId, true);
                          }}
                        >
                          <Text style={styles.submitBtnText}>Mark Reviewed</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.cancelBtn, { paddingVertical: 8 }]}
                          onPress={async () => {
                            await snoozeKbStaleAlertApi(al.id, 7, currentCompanyId);
                            loadReviewQueueAndStale(reviewStatusFilter);
                          }}
                        >
                          <Text style={styles.cancelBtnText}>Snooze 7d</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* COMPANY SWITCHER MODAL */}
      {/* ========================================================================= */}
      <Modal
        visible={isCompanyModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCompanyModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={styles.sectionHeaderRow}>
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

const FileTextIconPlaceholder: React.FC<{ color: string }> = ({ color }) => (
  <BookOpen size={16} color={color} />
);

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
  headerDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#F59E0B',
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
  browseHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  browseBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  browseTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17212F',
  },
  browseSub: {
    fontSize: 11.5,
    color: '#5B6573',
    marginTop: 1,
  },
  browseActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  browseSecondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  browseSecondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  browsePrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#2878C7',
  },
  browsePrimaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  browserFiltersCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 16,
  },
  browserFiltersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  browserFiltersTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#17365D',
    letterSpacing: 0.6,
  },
  browserFacetLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#5B6573',
    letterSpacing: 0.5,
  },
  browserFacetLabelSmall: {
    fontSize: 10,
    fontWeight: '700',
    color: '#5B6573',
    letterSpacing: 0.5,
  },
  browserCatOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
  },
  browserCatOptionAllActive: {
    backgroundColor: '#17365D',
  },
  browserCatOptionSelected: {
    backgroundColor: '#2878C7',
  },
  browserCatOptionText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#17212F',
    flex: 1,
  },
  browserSelectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  browserSelectText: {
    fontSize: 12,
    color: '#17212F',
    fontWeight: '600',
    flex: 1,
  },
  browserFacetInput: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    color: '#17212F',
  },
  browserChecksGroup: {
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  browserCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkboxSquare: {
    width: 17,
    height: 17,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSquareChecked: {
    backgroundColor: '#2878C7',
    borderColor: '#2878C7',
  },
  browserCheckLabel: {
    fontSize: 12.5,
    color: '#17212F',
    fontWeight: '500',
  },
  browserSearchSortCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
  },
  browserSearchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 11,
    height: 38,
  },
  browserSearchInput: {
    flex: 1,
    fontSize: 12,
    color: '#17212F',
    paddingVertical: 0,
  },
  browserSortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  browserSortLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#5B6573',
  },
  browserSortSelect: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  browserSortText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#17212F',
    flex: 1,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  browserFilterIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  browserFilterIconBtnActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  browserFilterDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#2878C7',
  },
  scrollBody: {
    flex: 1,
    backgroundColor: '#F6F8FB',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 34,
  },
  heroCard: {
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 18,
    backgroundColor: '#17365D',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 4,
  },
  heroContent: {
    padding: 18,
    gap: 12,
  },
  heroKickerPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  heroKicker: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#E0F2FE',
    letterSpacing: 0.5,
  },
  heroTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  heroBtnsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  heroOutlineBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  heroCountBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: '#FBBF24',
  },
  heroCountBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#17212F',
  },
  heroSolidBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  heroSolidBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#17365D',
  },
  heroSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    marginTop: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
  },
  heroSearchInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#17212F',
    paddingVertical: 4,
  },
  heroSearchSubmitBtn: {
    backgroundColor: '#2878C7',
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  heroSearchSubmitText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  heroInstantCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  heroInstantEmpty: {
    padding: 14,
    fontSize: 12,
    color: '#5B6573',
    textAlign: 'center',
  },
  heroInstantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  heroInstantTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
  },
  heroInstantMeta: {
    fontSize: 11,
    color: '#5B6573',
    marginTop: 2,
  },
  alertsStack: {
    gap: 10,
    marginBottom: 16,
  },
  alertStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 16,
    padding: 12,
  },
  alertIconAmber: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertIconIndigo: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#E0E7FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertActionAmber: {
    backgroundColor: '#D97706',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  alertActionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  staleWarnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  markReviewedBtn: {
    backgroundColor: '#D97706',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  markReviewedBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  alertStripTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#78350F',
  },
  alertStripSub: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 1,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#17212F',
    flexShrink: 1,
  },
  sectionRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  smallOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  smallOutlineBtnLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17212F',
  },
  smallOutlineText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2878C7',
  },
  horizontalGap: {
    gap: 10,
    paddingRight: 10,
  },
  modeTabsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modeTabBtnActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  modeTabTextActive: {
    color: '#FFFFFF',
  },
  smallSolidBtn: {
    backgroundColor: '#17365D',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  smallSolidBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  viewAllLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2878C7',
  },
  verticalCardsStack: {
    gap: 12,
  },
  categoryCardFull: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  catIconSquare: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  catCardTitleFull: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: '#17212F',
  },
  catCountBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  catCountBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#5B6573',
  },
  catCardDesc: {
    fontSize: 12,
    color: '#5B6573',
    lineHeight: 17,
    marginTop: 4,
  },
  emptyDashedBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E2E8F0',
    padding: 18,
    alignItems: 'center',
  },
  collectionCardFull: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  colIconSquare: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17212F',
  },
  colCardCount: {
    fontSize: 11,
    color: '#5B6573',
    marginTop: 2,
  },
  highlightsTabsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 10,
    marginTop: 22,
    marginBottom: 14,
  },
  webTabBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
  },
  webTabBtnActive: {
    backgroundColor: '#17365D',
  },
  webTabBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B6573',
  },
  webTabBtnTextActive: {
    color: '#FFFFFF',
  },
  sectionPanelCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
  },
  panelCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  panelCardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#17212F',
  },
  panelEmptyText: {
    fontSize: 12,
    color: '#5B6573',
    paddingVertical: 10,
  },
  panelListRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
  },
  panelRowTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
  },
  panelRowMeta: {
    fontSize: 11,
    color: '#5B6573',
    marginTop: 2,
  },
  visBadgeMini: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  visBadgeMiniText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#5B6573',
  },
  faqHomeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 6,
  },
  faqPillHome: {
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  faqPillHomeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#7E22CE',
    textTransform: 'uppercase',
  },
  highlightTabRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  hlTabPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  hlTabPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  hlTabText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  hlTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  articleCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 13,
    marginBottom: 10,
  },
  articleTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  articleBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  pinBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  pinBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  faqBadge: {
    backgroundColor: '#F3E8FF',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  faqBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#7E22CE',
  },
  pillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  pillBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  articleTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 4,
  },
  articleSummary: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
    marginBottom: 8,
  },
  cardTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 8,
  },
  labelChipMini: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  labelChipMiniText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  tagMiniPill: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tagMiniText: {
    fontSize: 10,
    color: '#5B6573',
    fontWeight: '600',
  },
  articleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  articleMeta: {
    fontSize: 11,
    color: '#64748B',
    flex: 1,
    marginRight: 8,
  },
  articleStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statMini: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  filterPanel: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  typeChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterDropdownRow: {
    flexDirection: 'row',
    gap: 6,
  },
  miniTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  miniTriggerText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  resetLink: {
    alignSelf: 'flex-end',
  },
  resetLinkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2878C7',
  },
  emptySmallBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    alignItems: 'center',
  },
  centerStateBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
    marginTop: 12,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
  },
  emptySub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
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
  readerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#17212F',
    marginTop: 8,
  },
  readerSummary: {
    fontSize: 13,
    color: '#475569',
    marginTop: 6,
    lineHeight: 19,
  },
  governanceMetaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  govMetaItem: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  readerToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    marginBottom: 12,
  },
  toolChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toolChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17365D',
  },
  readerBodyCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  readerBodyText: {
    fontSize: 13.5,
    color: '#1E293B',
    lineHeight: 21,
  },
  faqSection: {
    gap: 8,
    marginBottom: 12,
  },
  faqItemCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 12,
  },
  faqQuestionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  faqQuestionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17212F',
    flex: 1,
  },
  faqAnswerText: {
    fontSize: 12.5,
    color: '#334155',
    marginTop: 8,
    lineHeight: 18,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tagPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  collectionReaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  collectionReaderPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
  },
  feedbackCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
  },
  feedbackTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 8,
  },
  feedbackBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  feedbackBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  feedbackBtnYesActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#15803D',
  },
  feedbackBtnNoActive: {
    backgroundColor: '#FFF1F2',
    borderColor: '#BE123C',
  },
  feedbackBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  negFeedbackBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  feedbackLogSection: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 6,
  },
  feedbackLogTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#17365D',
  },
  feedbackLogItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  feedbackLogUser: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  feedbackLogComment: {
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },
  resolveSmallBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  resolveSmallBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  resolvedLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  templateLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  aclSectionBox: {
    marginTop: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  aclSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  faqNumText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
  },
  diffRemovedLine: {
    fontSize: 11,
    color: '#BE123C',
    backgroundColor: '#FFF1F2',
    padding: 4,
    borderRadius: 4,
    marginBottom: 3,
  },
  diffAddedLine: {
    fontSize: 11,
    color: '#047857',
    backgroundColor: '#ECFDF5',
    padding: 4,
    borderRadius: 4,
    marginBottom: 3,
  },
  colorSwatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  colorSwatchActive: {
    borderWidth: 3,
    borderColor: '#0F172A',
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
    minHeight: 72,
    textAlignVertical: 'top',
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
  faqEditorBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  pinSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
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
    flex: 1.2,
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
});
