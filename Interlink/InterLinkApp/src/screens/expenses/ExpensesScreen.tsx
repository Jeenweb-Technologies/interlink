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
  Share,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import {
  Receipt,
  Plus,
  Search,
  Send,
  Edit2,
  Trash2,
  CheckCircle2,
  HelpCircle,
  PieChart,
  Scale,
  DollarSign,
  Sliders,
  X,
  Download,
  ShieldCheck,
  CheckSquare,
  Square,
  FileSpreadsheet,
  Building,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  Check,
  ExternalLink,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import {
  ClaimStatusBadge,
  ReimbursementStatusBadge,
  OptionSelectField,
  shareExportRows,
} from '../../components/expenses/ExpenseUiShared';
import { ExpenseClaimFormModal } from '../../components/expenses/ExpenseClaimFormModal';
import { ExpenseDetailModal } from '../../components/expenses/ExpenseDetailModal';
import { AllowanceSettingsPanel } from '../../components/expenses/AllowanceSettingsPanel';
import {
  getExpenseMetadata,
  getMyAllowances,
  listExpenseClaims,
  submitExpenseClaim,
  cancelExpenseClaim,
  getApprovalQueue,
  approveExpenseClaim,
  rejectExpenseClaim,
  requestExpenseClarification,
  getFinanceQueue,
  financeVerifyClaim,
  exportFinanceExpenses,
  exportFinanceExpensesText,
  getReimbursements,
  createReimbursementBatch,
  markReimbursementPaid,
  markBatchPaid,
  getExpenseReportsSummary,
  formatExpenseMoney,
  ExpenseClaim,
  ExpenseMetadata,
  AllowanceProfile,
  ReimbursementBatch,
} from '../../api/expenseApi';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { RootStackParamList } from '../../navigation/types';
import { fetchCompanies, switchCompanyApi, CompanyItem } from '../../api/masterApi';

type ExpenseTab = 'mine' | 'approvals' | 'finance' | 'reimbursements' | 'settings' | 'reports';

const STATUS_TABS = [
  { key: 'ALL', label: 'All Claims' },
  { key: 'DRAFT', label: 'Drafts' },
  { key: 'IN_REVIEW', label: 'In Review' },
  { key: 'CLARIFICATION_REQUESTED', label: 'Clarification Needed' },
  { key: 'FINANCE_REVIEW', label: 'Finance Review' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'PAID', label: 'Paid' },
  { key: 'REJECTED', label: 'Rejected' },
];

const PAYMENT_METHODS = [
  { key: 'BANK_TRANSFER', label: 'Bank Transfer / ACH / NEFT' },
  { key: 'PAYROLL', label: 'Payroll Cycle' },
  { key: 'CHECK', label: 'Check' },
  { key: 'CORPORATE_CARD', label: 'Corporate Card' },
  { key: 'CASH', label: 'Cash' },
];

export const ExpensesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<RootStackParamList, 'ExpensesScreen'>>();
  const insets = useSafeAreaInsets();
  const {
    user,
    activeCompanyId,
    activeCompany,
    switchCompany: storeSwitchCompany,
  } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();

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

  const role = (user?.role || '').toLowerCase();
  const isAdmin =
    role === 'admin' ||
    role === 'super admin' ||
    role === 'super_admin' ||
    role === 'developer' ||
    isPermAdmin;

  const canRead = hasPermission('expenses', 'read');
  const canWrite = hasPermission('expenses', 'write');
  const canApprove = hasPermission('expense_approvals', 'read');
  const canFinance = hasPermission('expense_finance', 'read');
  const canFinanceWrite = hasPermission('expense_finance', 'write');
  const canSettings = hasPermission('expense_settings', 'read');
  const canReports = hasPermission('expense_reports', 'read') || canFinance;

  const [activeTab, setActiveTab] = useState<ExpenseTab>('mine');
  const [refreshing, setRefreshing] = useState(false);

  // Metadata & Allowances
  const [meta, setMeta] = useState<ExpenseMetadata>({
    categories: [],
    projects: [],
    tasks: [],
    departments: [],
    currencies: ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD'],
    fxRates: [],
    baseCurrency: 'INR',
  });
  const [allowances, setAllowances] = useState<AllowanceProfile | null>(null);

  // My Claims Tab
  const [myClaims, setMyClaims] = useState<ExpenseClaim[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchMine, setSearchMine] = useState('');
  const [actingId, setActingId] = useState<number | null>(null);

  // Approvals Tab
  const [approvalView, setApprovalView] = useState<'pending' | 'acted'>('pending');
  const [approvalQueue, setApprovalQueue] = useState<ExpenseClaim[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState(false);
  const [approvalModal, setApprovalModal] = useState<{
    claim: ExpenseClaim;
    action: 'approve' | 'reject' | 'clarify';
  } | null>(null);
  const [approvalComment, setApprovalComment] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(false);

  // Finance Tab
  const [financeStatusFilter, setFinanceStatusFilter] = useState('FINANCE_REVIEW');
  const [financeQueue, setFinanceQueue] = useState<ExpenseClaim[]>([]);
  const [exportsHistory, setExportsHistory] = useState<any[]>([]);
  const [loadingFinance, setLoadingFinance] = useState(false);
  const [financeModal, setFinanceModal] = useState<ExpenseClaim | null>(null);
  const [financeApprovedAmt, setFinanceApprovedAmt] = useState('');
  const [financeOverrideDup, setFinanceOverrideDup] = useState(false);
  const [financeComment, setFinanceComment] = useState('');

  // Reimbursements Tab
  const [reimburseClaims, setReimburseClaims] = useState<ExpenseClaim[]>([]);
  const [reimburseBatches, setReimburseBatches] = useState<ReimbursementBatch[]>([]);
  const [canManagePayouts, setCanManagePayouts] = useState(false);
  const [loadingReimburse, setLoadingReimburse] = useState(false);
  const [selectedBatchIds, setSelectedBatchIds] = useState<number[]>([]);
  const [payModal, setPayModal] = useState<{ mode: 'claim' | 'batch'; item: any } | null>(null);
  const [payMethod, setPayMethod] = useState('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchNotes, setBatchNotes] = useState('');

  // Reports Tab
  const [reportFilters, setReportFilters] = useState({
    date_from: '',
    date_to: '',
    department_id: '',
    category_id: '',
    project_id: '',
  });
  const [reportData, setReportData] = useState<any>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [activeReportTable, setActiveReportTable] = useState<'projects' | 'claimants'>('projects');
  const [reportSearch, setReportSearch] = useState('');

  // Claim Detail Modal & Form Modal
  const [detailClaimId, setDetailClaimId] = useState<number | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingClaimId, setEditingClaimId] = useState<number | null>(null);

  const modalBottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 18) + 10;

  const loadMetadata = useCallback(async () => {
    try {
      const [mRes, aRes] = await Promise.all([
        getExpenseMetadata().catch(() => null),
        getMyAllowances().catch(() => null),
      ]);
      if (mRes?.success && mRes.data) setMeta(mRes.data);
      if (aRes?.success && aRes.data) setAllowances(aRes.data);
    } catch {
      // Ignore
    }
  }, []);

  const loadMyClaims = useCallback(async () => {
    try {
      setLoadingMine(true);
      const res = await listExpenseClaims({ scope: 'mine' });
      if (res.success) {
        const list = res.claims || (res.data as any)?.claims || [];
        setMyClaims(Array.isArray(list) ? list : []);
      }
    } catch {
      // Fail silently
    } finally {
      setLoadingMine(false);
    }
  }, []);

  const loadApprovalQueue = useCallback(async () => {
    if (!canApprove) return;
    try {
      setLoadingApprovals(true);
      const res = await getApprovalQueue({ view: approvalView });
      if (res.success) {
        const list = res.claims || (res.data as any)?.claims || [];
        setApprovalQueue(Array.isArray(list) ? list : []);
      }
    } catch {
      // Ignore
    } finally {
      setLoadingApprovals(false);
    }
  }, [canApprove, approvalView]);

  const loadFinanceQueue = useCallback(async () => {
    if (!canFinance) return;
    try {
      setLoadingFinance(true);
      const res = await getFinanceQueue({ status: financeStatusFilter });
      if (res.success) {
        const list = res.claims || (res.data as any)?.claims || [];
        const exp = res.exports || (res.data as any)?.exports || [];
        setFinanceQueue(Array.isArray(list) ? list : []);
        setExportsHistory(Array.isArray(exp) ? exp : []);
      }
    } catch {
      // Ignore
    } finally {
      setLoadingFinance(false);
    }
  }, [canFinance, financeStatusFilter]);

  const loadReimbursements = useCallback(async () => {
    try {
      setLoadingReimburse(true);
      const res = await getReimbursements();
      if (res.success) {
        setReimburseClaims(res.claims || (res.data as any)?.claims || []);
        setReimburseBatches(res.batches || (res.data as any)?.batches || []);
        setCanManagePayouts(Boolean(res.canManagePayouts || (res.data as any)?.canManagePayouts));
      }
    } catch {
      // Ignore
    } finally {
      setLoadingReimburse(false);
    }
  }, []);

  const loadReports = useCallback(async () => {
    if (!canReports) return;
    try {
      setLoadingReport(true);
      const res = await getExpenseReportsSummary(reportFilters);
      if (res.success) {
        setReportData(res.data || res);
      }
    } catch {
      // Ignore
    } finally {
      setLoadingReport(false);
    }
  }, [canReports, reportFilters]);

  useEffect(() => {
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
    if (!canRead) return;
    loadMetadata();
    loadMyClaims();
  }, [canRead, currentCompanyId, loadMetadata, loadMyClaims]);

  useEffect(() => {
    if (!canRead) return;
    if (activeTab === 'approvals') loadApprovalQueue();
    if (activeTab === 'finance') loadFinanceQueue();
    if (activeTab === 'reimbursements') loadReimbursements();
    if (activeTab === 'reports') loadReports();
  }, [
    canRead,
    currentCompanyId,
    activeTab,
    loadApprovalQueue,
    loadFinanceQueue,
    loadReimbursements,
    loadReports,
  ]);

  const handleSelectCompany = async (comp: CompanyItem) => {
    try {
      setIsCompanyModalOpen(false);
      await switchCompanyApi(comp.id).catch(() => null);
      await storeSwitchCompany(comp.id).catch(() => null);
      setSelectedBatchIds([]);
      setCurrentCompanyId(comp.id);
    } catch (err) {
      console.error('Failed to switch workspace in expenses screen:', err);
    }
  };

  const openClaimForm = (claimId: number | null) => {
    setEditingClaimId(claimId);
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (route.params?.openCreate && canWrite) {
      openClaimForm(null);
    }
  }, [route.params?.openCreate, canWrite]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadMetadata();
      if (activeTab === 'mine') await loadMyClaims();
      else if (activeTab === 'approvals') await loadApprovalQueue();
      else if (activeTab === 'finance') await loadFinanceQueue();
      else if (activeTab === 'reimbursements') await loadReimbursements();
      else if (activeTab === 'reports') await loadReports();
    } finally {
      setRefreshing(false);
    }
  };

  const refreshActiveTab = () => {
    loadMyClaims();
    if (activeTab === 'approvals') loadApprovalQueue();
    if (activeTab === 'finance') loadFinanceQueue();
    if (activeTab === 'reimbursements') loadReimbursements();
    if (activeTab === 'reports') loadReports();
  };

  // Summary KPIs matching MyExpensesPage.jsx
  const mySummary = useMemo(() => {
    const baseCurr = allowances?.base_currency || meta.baseCurrency || 'INR';
    const pendingTotal = myClaims
      .filter((c) =>
        ['SUBMITTED', 'IN_REVIEW', 'FINANCE_REVIEW', 'CLARIFICATION_REQUESTED'].includes(c.status)
      )
      .reduce((s, c) => s + Number(c.total_base_amount || 0), 0);
    const approvedUnpaid = myClaims
      .filter((c) => ['APPROVED', 'REIMBURSEMENT_PROCESSING'].includes(c.status))
      .reduce((s, c) => s + Number(c.approved_base_amount || c.total_base_amount || 0), 0);
    const paidTotal = myClaims
      .filter((c) => c.status === 'PAID')
      .reduce((s, c) => s + Number(c.approved_base_amount || c.total_base_amount || 0), 0);
    const clarCount = myClaims.filter((c) => c.status === 'CLARIFICATION_REQUESTED').length;
    return { baseCurr, pendingTotal, approvedUnpaid, paidTotal, clarCount };
  }, [myClaims, allowances, meta.baseCurrency]);

  const filteredMyClaims = useMemo(() => {
    return myClaims.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (searchMine.trim()) {
        const q = searchMine.trim().toLowerCase();
        return (
          (c.claim_code || '').toLowerCase().includes(q) ||
          (c.title || '').toLowerCase().includes(q) ||
          (c.payment_reference || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [myClaims, statusFilter, searchMine]);

  // Quick Claim Actions
  const handleQuickSubmit = async (claimId: number) => {
    try {
      setActingId(claimId);
      const res = await submitExpenseClaim(claimId);
      if (res.success) {
        Alert.alert('Submitted', 'Claim submitted for approval');
        loadMyClaims();
      } else {
        Alert.alert('Notice', res.message || 'Failed to submit claim');
      }
    } catch {
      Alert.alert('Error', 'Failed to submit claim');
    } finally {
      setActingId(null);
    }
  };

  const handleCancelClaim = (claim: ExpenseClaim) => {
    Alert.alert('Cancel Claim', `Cancel expense claim ${claim.claim_code}?`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            setActingId(claim.id);
            const res = await cancelExpenseClaim(claim.id);
            if (res.success) {
              loadMyClaims();
            } else {
              Alert.alert('Notice', res.message || 'Failed to cancel claim');
            }
          } catch {
            Alert.alert('Error', 'Failed to cancel claim');
          } finally {
            setActingId(null);
          }
        },
      },
    ]);
  };

  // Approval Queue Decision
  const handleConfirmApprovalAction = async () => {
    if (!approvalModal) return;
    const { claim, action } = approvalModal;
    if ((action === 'reject' || action === 'clarify') && !approvalComment.trim()) {
      Alert.alert('Required', 'Please provide a comment');
      return;
    }
    setSubmittingDecision(true);
    try {
      let res: any;
      if (action === 'approve') {
        res = await approveExpenseClaim(claim.id, { comment: approvalComment.trim() || null });
      } else if (action === 'reject') {
        res = await rejectExpenseClaim(claim.id, { comment: approvalComment.trim() });
      } else {
        res = await requestExpenseClarification(claim.id, { comment: approvalComment.trim() });
      }
      if (res.success) {
        setApprovalModal(null);
        setApprovalComment('');
        loadApprovalQueue();
      } else {
        Alert.alert('Notice', res.message || 'Action failed');
      }
    } catch {
      Alert.alert('Error', 'Action failed');
    } finally {
      setSubmittingDecision(false);
    }
  };

  // Finance Audit Decision (matching FinanceReviewPage.jsx)
  const handleFinanceModalAction = async (actionType: 'approve' | 'clarify' | 'reject') => {
    if (!financeModal) return;
    if ((actionType === 'reject' || actionType === 'clarify') && !financeComment.trim()) {
      Alert.alert('Required', 'Comment is required for rejection or clarification.');
      return;
    }
    setSubmittingDecision(true);
    try {
      let res: any;
      if (actionType === 'approve') {
        res = await financeVerifyClaim(financeModal.id, {
          comment: financeComment.trim() || null,
          approved_base_amount: financeApprovedAmt !== '' ? Number(financeApprovedAmt) : null,
          override_duplicate: financeOverrideDup,
          override_reason: financeOverrideDup ? financeComment.trim() || 'Finance verified' : null,
        });
      } else if (actionType === 'clarify') {
        res = await requestExpenseClarification(financeModal.id, {
          comment: financeComment.trim(),
        });
      } else {
        res = await rejectExpenseClaim(financeModal.id, { comment: financeComment.trim() });
      }
      if (res.success) {
        setFinanceModal(null);
        setFinanceComment('');
        setFinanceApprovedAmt('');
        setFinanceOverrideDup(false);
        loadFinanceQueue();
      } else {
        Alert.alert('Notice', res.message || 'Finance action failed');
      }
    } catch {
      Alert.alert('Error', 'Finance action failed');
    } finally {
      setSubmittingDecision(false);
    }
  };

  // Accounting Exports
  const handleFinanceExport = async (
    format: 'CSV' | 'XLSX' | 'ERP_JOURNAL_CSV',
    extraFilters: Record<string, any> = {}
  ) => {
    try {
      if (format === 'XLSX') {
        const res = await exportFinanceExpenses({ format: 'XLSX', ...extraFilters });
        const rows = res.rows || (res.data as any)?.rows || [];
        if (!rows.length) {
          Alert.alert('Notice', 'No approved expense records to export for these filters.');
          return;
        }
        await shareExportRows(
          rows,
          `interlink-expenses-${new Date().toISOString().slice(0, 10)}.csv`
        );
      } else {
        const res = await exportFinanceExpensesText({ format, ...extraFilters });
        if (!res.success || !res.csvText) {
          Alert.alert('Export Failed', res.message || 'Unable to export expense records.');
          return;
        }
        await Share.share({
          title: `interlink-expenses-${format.toLowerCase()}.csv`,
          message: res.csvText,
        });
      }
      if (activeTab === 'finance') loadFinanceQueue();
    } catch {
      Alert.alert('Error', 'Export failed');
    }
  };

  // Payouts
  const handleCreateBatch = async () => {
    if (selectedBatchIds.length === 0) return;
    try {
      const res = await createReimbursementBatch({
        claim_ids: selectedBatchIds,
        payment_method: payMethod,
        notes: batchNotes,
      });
      if (res.success) {
        Alert.alert('Success', res.message || 'Reimbursement batch created');
        setBatchModalOpen(false);
        setSelectedBatchIds([]);
        setBatchNotes('');
        loadReimbursements();
      } else {
        Alert.alert('Notice', res.message || 'Failed to create payout batch');
      }
    } catch {
      Alert.alert('Error', 'Failed to create payout batch');
    }
  };

  const handleMarkPaidSubmit = async () => {
    if (!payModal || !payRef.trim()) {
      Alert.alert('Required', 'Payment reference is required');
      return;
    }
    try {
      const res =
        payModal.mode === 'batch'
          ? await markBatchPaid(payModal.item.id, { payment_reference: payRef.trim() })
          : await markReimbursementPaid(payModal.item.id, {
              payment_method: payMethod,
              payment_reference: payRef.trim(),
            });
      if (res.success) {
        Alert.alert('Success', 'Marked as reimbursed');
        setPayModal(null);
        setPayRef('');
        loadReimbursements();
      } else {
        Alert.alert('Notice', res.message || 'Failed to mark as paid');
      }
    } catch {
      Alert.alert('Error', 'Failed to update payout');
    }
  };

  if (!canRead) {
    return (
      <NoPermissionView
        moduleName="Expenses"
        headerTitle="Expenses"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  // Exact ExpenseSubNav items from web ExpenseBadges.jsx
  const subNavItems: Array<{
    key: string;
    label: string;
    Icon: any;
    visible: boolean;
    onPress: () => void;
    active: boolean;
  }> = [
    {
      key: 'approvals',
      label: 'Approval Queue',
      Icon: CheckCircle2,
      visible: canApprove,
      onPress: () => setActiveTab('approvals'),
      active: activeTab === 'approvals',
    },
    {
      key: 'finance',
      label: 'Finance Review',
      Icon: Scale,
      visible: canFinance,
      onPress: () => setActiveTab('finance'),
      active: activeTab === 'finance',
    },
    {
      key: 'settings',
      label: 'Allowance Settings',
      Icon: Sliders,
      visible: canSettings,
      onPress: () => setActiveTab('settings'),
      active: activeTab === 'settings',
    },
    {
      key: 'reports',
      label: 'Expense Reports',
      Icon: PieChart,
      visible: canReports,
      onPress: () => setActiveTab('reports'),
      active: activeTab === 'reports',
    },
  ].filter((t) => t.visible);

  const reportCurrency = reportData?.base_currency || meta.baseCurrency || 'INR';
  const reportKpis = reportData?.kpis || {};

  return (
    <ScreenWrapper dark={false} edges={['left', 'right']} statusBarStyle="light-content">
      <AppHeader
        title="Expenses"
        onBackPress={() => (activeTab !== 'mine' ? setActiveTab('mine') : navigation.goBack())}
        showBack
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          canWrite ? (
            <TouchableOpacity
              style={styles.headerAddBtn}
              onPress={() => openClaimForm(null)}
              activeOpacity={0.8}
            >
              <Plus size={18} color="#FFFFFF" />
            </TouchableOpacity>
          ) : undefined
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

      {/* Sub-navigation bar (only when reviewer/finance/settings/reports tabs exist) */}
      {subNavItems.length > 0 && (
        <View style={styles.subNavContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.subNavRow}
          >
            {subNavItems.map((tab) => {
              const IconComp = tab.Icon;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.subNavPill, tab.active && styles.subNavPillActive]}
                  onPress={tab.onPress}
                >
                  <IconComp size={13} color={tab.active ? '#FFFFFF' : '#475569'} />
                  <Text style={[styles.subNavText, tab.active && styles.subNavTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#0056CF']}
          />
        }
      >
        {activeTab !== 'mine' && (
          <TouchableOpacity
            style={styles.backToExpensesPill}
            onPress={() => setActiveTab('mine')}
            activeOpacity={0.8}
          >
            <ArrowLeft size={13} color="#17365D" />
            <Text style={styles.backToExpensesText}>Back to Expenses</Text>
          </TouchableOpacity>
        )}

        {/* ===================================================================== */}
        {/* TAB 1: MY EXPENSES (MyExpensesPage.jsx) */}
        {/* ===================================================================== */}
        {activeTab === 'mine' && (
          <View style={styles.tabBody}>
            {/* Clarification Banner */}
            {mySummary.clarCount > 0 && (
              <View style={styles.clarBannerCard}>
                <View style={styles.clarBannerTop}>
                  <View style={styles.clarIconBox}>
                    <HelpCircle size={17} color="#FFFFFF" />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.clarBannerTitle}>
                      {mySummary.clarCount} claim{mySummary.clarCount > 1 ? 's require' : ' requires'} your clarification
                    </Text>
                    <Text style={styles.clarBannerSub}>
                      Review reviewer questions, attach updated receipts if needed, and resubmit.
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.clarFilterBtn}
                  onPress={() => setStatusFilter('CLARIFICATION_REQUESTED')}
                >
                  <Text style={styles.clarFilterBtnText}>Filter Clarification Needed</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Your Active Allowance Limits & Balances + Reimbursements top-right corner */}
            {allowances?.policies && allowances.policies.length > 0 ? (
              <View style={styles.sectionCard}>
                <View style={styles.allowanceHeader}>
                  <View style={styles.allowanceTitleCol}>
                    <View style={styles.rowCenterGap6}>
                      <ShieldCheck size={15} color="#2563EB" />
                      <Text style={styles.sectionTitle} numberOfLines={2}>
                        Your Active Allowance Limits &amp; Balances
                      </Text>
                    </View>
                    <Text style={styles.baseCurrHint}>
                      Base currency: {allowances.base_currency}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.reimburseCornerBtn}
                    onPress={() => setActiveTab('reimbursements')}
                    activeOpacity={0.8}
                  >
                    <DollarSign size={12} color="#1D4ED8" strokeWidth={2.4} />
                    <Text style={styles.reimburseCornerText}>Reimbursements</Text>
                    <ChevronRight size={13} color="#1D4ED8" strokeWidth={2.4} />
                  </TouchableOpacity>
                </View>

                {allowances.policies.map((pol) => {
                  const pct =
                    pol.limit_amount > 0
                      ? Math.min(100, Math.round((pol.utilized_amount / pol.limit_amount) * 100))
                      : 0;
                  const accentColor =
                    pct >= 90 ? '#E11D48' : pct >= 70 ? '#F59E0B' : '#2563EB';
                  const borderTint =
                    pct >= 90 ? '#FDA4AF' : pct >= 70 ? '#FCD34D' : '#93C5FD';
                  return (
                    <View
                      key={pol.id}
                      style={[
                        styles.policyBox,
                        { borderColor: borderTint, borderLeftColor: accentColor },
                      ]}
                    >
                      <View style={styles.policyTopRow}>
                        <Text style={styles.policyName} numberOfLines={1}>
                          {pol.name}
                        </Text>
                        <View style={styles.policyPeriodBadge}>
                          <Text style={styles.policyPeriodText}>{pol.period_type}</Text>
                        </View>
                      </View>
                      <Text style={styles.policySubText}>
                        {pol.category_name || 'All Categories'} • Eligibility: {pol.matched_by || 'Matched'}
                      </Text>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              width: `${pct}%`,
                              backgroundColor:
                                pct >= 90 ? '#F43F5E' : pct >= 70 ? '#F59E0B' : '#2563EB',
                            },
                          ]}
                        />
                      </View>
                      <View style={styles.policyBottomRow}>
                        <Text style={styles.policyUsedText}>
                          Used: {formatExpenseMoney(pol.utilized_amount, pol.currency)}
                        </Text>
                        <Text style={styles.policyLeftText}>
                          Left: {formatExpenseMoney(pol.remaining_amount, pol.currency)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={styles.reimburseStandaloneRow}>
                <TouchableOpacity
                  style={styles.reimburseCornerBtn}
                  onPress={() => setActiveTab('reimbursements')}
                  activeOpacity={0.8}
                >
                  <DollarSign size={12} color="#1D4ED8" strokeWidth={2.4} />
                  <Text style={styles.reimburseCornerText}>Reimbursements</Text>
                  <ChevronRight size={13} color="#1D4ED8" strokeWidth={2.4} />
                </TouchableOpacity>
              </View>
            )}

            {/* Status Tabs + Search + Claims Card */}
            <View style={styles.tableWrapperCard}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.statusChipsRow}
              >
                {STATUS_TABS.map((t) => {
                  const active = statusFilter === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      style={[styles.darkChip, active && styles.darkChipActive]}
                      onPress={() => setStatusFilter(t.key)}
                    >
                      <Text style={[styles.darkChipText, active && styles.darkChipTextActive]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.searchWrap}>
                <Search size={14} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  value={searchMine}
                  onChangeText={setSearchMine}
                  placeholder="Search claim code, title, payment ref..."
                  placeholderTextColor="#94A3B8"
                />
              </View>

              {loadingMine ? (
                <Text style={styles.loadingMsg}>Loading your expense claims...</Text>
              ) : filteredMyClaims.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Receipt size={32} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>No expense claims found</Text>
                  <Text style={styles.emptySub}>
                    Create a new expense claim to submit receipts for reimbursement.
                  </Text>
                </View>
              ) : (
                filteredMyClaims.map((c) => {
                  const canEdit = ['DRAFT', 'CLARIFICATION_REQUESTED'].includes(c.status);
                  const canCancel = [
                    'DRAFT',
                    'SUBMITTED',
                    'IN_REVIEW',
                    'CLARIFICATION_REQUESTED',
                  ].includes(c.status);

                  return (
                    <View key={c.id} style={styles.claimRowCard}>
                      <TouchableOpacity onPress={() => setDetailClaimId(c.id)}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.claimCodeLink}>{c.claim_code}</Text>
                          <Text style={styles.claimAmtBold}>
                            {formatExpenseMoney(c.total_base_amount, c.base_currency)}
                          </Text>
                        </View>
                        <Text style={styles.claimTitleText}>{c.title}</Text>
                        <Text style={styles.claimUpdatedText}>
                          Updated {c.updated_at ? new Date(c.updated_at).toLocaleDateString() : '—'} •{' '}
                          {c.line_count || 0} line(s) • {c.receipt_count || 0} receipt(s)
                        </Text>
                      </TouchableOpacity>

                      <View style={styles.badgesInlineRow}>
                        <ClaimStatusBadge status={c.status} />
                        <ReimbursementStatusBadge status={c.reimbursement_status} />
                        {Boolean(c.has_duplicate_flags) && (
                          <View style={styles.dupPill}>
                            <Text style={styles.dupPillText}>Duplicate Alert</Text>
                          </View>
                        )}
                        {Boolean(c.has_policy_warnings) && (
                          <View style={styles.warnPill}>
                            <Text style={styles.warnPillText}>Policy Warning</Text>
                          </View>
                        )}
                      </View>

                      {c.payment_reference ? (
                        <Text style={styles.payRefText}>Ref: {c.payment_reference}</Text>
                      ) : null}

                      <View style={styles.actionsWrap}>
                        <TouchableOpacity
                          style={styles.outlineActionBtn}
                          onPress={() => setDetailClaimId(c.id)}
                        >
                          <Text style={styles.outlineActionText}>View / Receipts</Text>
                        </TouchableOpacity>
                        {canEdit && (
                          <>
                            <TouchableOpacity
                              style={styles.blueSoftBtn}
                              onPress={() => openClaimForm(c.id)}
                            >
                              <Edit2 size={12} color="#1D4ED8" />
                              <Text style={styles.blueSoftText}>Edit</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.emeraldBtn}
                              disabled={actingId === c.id}
                              onPress={() => handleQuickSubmit(c.id)}
                            >
                              <Send size={12} color="#FFFFFF" />
                              <Text style={styles.whiteBtnText}>Submit</Text>
                            </TouchableOpacity>
                          </>
                        )}
                        {canCancel && (
                          <TouchableOpacity
                            style={styles.roseGhostBtn}
                            disabled={actingId === c.id}
                            onPress={() => handleCancelClaim(c)}
                          >
                            <Trash2 size={12} color="#E11D48" />
                            <Text style={styles.roseGhostText}>Cancel</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </View>
        )}

        {/* ===================================================================== */}
        {/* TAB 2: APPROVAL QUEUE (ApprovalQueuePage.jsx) */}
        {/* ===================================================================== */}
        {activeTab === 'approvals' && canApprove && (
          <View style={styles.tabBody}>
            <View style={styles.pageHeaderBlock}>
              <Text style={styles.pageH2}>Approval Queue</Text>
              <Text style={styles.pageSubDesc}>
                Review employee expense claims routed to you — synced automatically with Central
                Approvals.
              </Text>
              <TouchableOpacity
                style={styles.centralApprovalsBtn}
                onPress={() => navigation.navigate('ApprovalsScreen')}
                activeOpacity={0.8}
              >
                <ExternalLink size={13} color="#17365D" />
                <Text style={styles.centralApprovalsText}>Open in Central Approvals</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.segmentedBar}>
              <TouchableOpacity
                style={[styles.segBtn, approvalView === 'pending' && styles.segBtnActive]}
                onPress={() => setApprovalView('pending')}
              >
                <Text
                  style={[styles.segText, approvalView === 'pending' && styles.segTextActive]}
                >
                  Awaiting My Action
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.segBtn, approvalView === 'acted' && styles.segBtnActive]}
                onPress={() => setApprovalView('acted')}
              >
                <Text style={[styles.segText, approvalView === 'acted' && styles.segTextActive]}>
                  Recently Reviewed
                </Text>
              </TouchableOpacity>
            </View>

            {loadingApprovals ? (
              <Text style={styles.loadingMsg}>Loading approval queue...</Text>
            ) : approvalQueue.length === 0 ? (
              <View style={styles.emptyBoxCard}>
                <CheckCircle2 size={30} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>
                  {approvalView === 'pending'
                    ? 'No expense claims awaiting your approval'
                    : 'No previously reviewed claims'}
                </Text>
              </View>
            ) : (
              approvalQueue.map((c) => (
                <View key={c.id} style={styles.card}>
                  <TouchableOpacity onPress={() => setDetailClaimId(c.id)}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.claimCodeLink}>{c.claim_code}</Text>
                      <Text style={styles.claimAmtBold}>
                        {formatExpenseMoney(c.total_base_amount, c.base_currency)}
                      </Text>
                    </View>
                    <Text style={styles.claimTitleText}>{c.title}</Text>
                    <Text style={styles.claimUpdatedText}>
                      {c.claimant_name || 'Employee'} •{' '}
                      {c.department_name || c.claimant_designation || '—'} • {c.line_count || 0}{' '}
                      line(s) • {c.receipt_count || 0} receipt(s)
                    </Text>
                  </TouchableOpacity>

                  <View style={styles.badgesInlineRow}>
                    <View style={styles.stepPillBlue}>
                      <Text style={styles.stepPillBlueText}>
                        Step {c.my_step_order || c.current_step_order || 1}:{' '}
                        {c.my_step_label || c.my_approver_type || 'Review'}
                      </Text>
                    </View>
                    <ClaimStatusBadge status={c.status} />
                    {Boolean(c.has_duplicate_flags) && (
                      <View style={styles.dupPill}>
                        <Text style={styles.dupPillText}>Duplicate</Text>
                      </View>
                    )}
                    {Boolean(c.has_policy_warnings) && (
                      <View style={styles.warnPill}>
                        <Text style={styles.warnPillText}>Over Policy</Text>
                      </View>
                    )}
                    {!c.has_duplicate_flags && !c.has_policy_warnings && (
                      <Text style={styles.withinPolicyText}>Within Policy</Text>
                    )}
                  </View>

                  <View style={styles.actionsWrap}>
                    <TouchableOpacity
                      style={styles.outlineActionBtn}
                      onPress={() => setDetailClaimId(c.id)}
                    >
                      <Text style={styles.outlineActionText}>Inspect Receipts</Text>
                    </TouchableOpacity>
                    {approvalView === 'pending' && (
                      <>
                        <TouchableOpacity
                          style={styles.emeraldBtn}
                          onPress={() => {
                            setApprovalComment('');
                            setApprovalModal({ claim: c, action: 'approve' });
                          }}
                        >
                          <Text style={styles.whiteBtnText}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.amberBtn}
                          onPress={() => {
                            setApprovalComment('');
                            setApprovalModal({ claim: c, action: 'clarify' });
                          }}
                        >
                          <Text style={styles.whiteBtnText}>Clarify</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.roseBtn}
                          onPress={() => {
                            setApprovalComment('');
                            setApprovalModal({ claim: c, action: 'reject' });
                          }}
                        >
                          <Text style={styles.whiteBtnText}>Reject</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* ===================================================================== */}
        {/* TAB 3: FINANCE REVIEW & ACCOUNTING EXPORT (FinanceReviewPage.jsx) */}
        {/* ===================================================================== */}
        {activeTab === 'finance' && canFinance && (
          <View style={styles.tabBody}>
            <View style={styles.pageHeaderBlock}>
              <Text style={styles.pageH2}>Finance Review &amp; Accounting Export</Text>
              <Text style={styles.pageSubDesc}>
                Audit receipts, resolve duplicate warnings, approve claims for payout, and export
                GL accounting journals.
              </Text>
            </View>

            {/* 3 Accounting Export Buttons matching FinanceReviewPage */}
            <View style={styles.exportBtnsRow}>
              <TouchableOpacity
                style={styles.exportWhiteBtn}
                onPress={() => handleFinanceExport('CSV')}
              >
                <Download size={13} color="#059669" />
                <Text style={styles.exportWhiteText}>Export CSV</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.exportWhiteBtn}
                onPress={() => handleFinanceExport('XLSX')}
              >
                <FileSpreadsheet size={13} color="#047857" />
                <Text style={styles.exportWhiteText}>Export Excel (.xlsx)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.exportDarkBtn}
                onPress={() => handleFinanceExport('ERP_JOURNAL_CSV')}
              >
                <Download size={13} color="#FFFFFF" />
                <Text style={styles.exportDarkText}>ERP Journal CSV</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.statusChipsRow}
            >
              {[
                { key: 'FINANCE_REVIEW', label: 'Pending Finance Audit' },
                { key: 'APPROVED', label: 'Approved (Ready for Payout)' },
                { key: 'PAID', label: 'Reimbursed / Paid' },
                { key: 'ALL', label: 'All Finance Records' },
              ].map((t) => {
                const active = financeStatusFilter === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    style={[styles.blueFilterPill, active && styles.blueFilterPillActive]}
                    onPress={() => setFinanceStatusFilter(t.key)}
                  >
                    <Text
                      style={[
                        styles.blueFilterPillText,
                        active && styles.blueFilterPillTextActive,
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {loadingFinance ? (
              <Text style={styles.loadingMsg}>Loading finance review queue...</Text>
            ) : financeQueue.length === 0 ? (
              <View style={styles.emptyBoxCard}>
                <Scale size={30} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>No claims in this finance view.</Text>
              </View>
            ) : (
              financeQueue.map((c) => (
                <View key={c.id} style={styles.card}>
                  <TouchableOpacity onPress={() => setDetailClaimId(c.id)}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.claimCodeLink}>{c.claim_code}</Text>
                      <Text style={styles.claimAmtBold}>
                        {formatExpenseMoney(c.total_base_amount, c.base_currency)}
                      </Text>
                    </View>
                    <Text style={styles.claimTitleText}>{c.title}</Text>
                    <Text style={styles.claimUpdatedText}>
                      {c.claimant_name || 'Employee'} • {c.department_name || '—'}
                      {c.cost_center_code ? ` (${c.cost_center_code})` : ''}
                    </Text>
                  </TouchableOpacity>

                  <View style={styles.badgesInlineRow}>
                    <ClaimStatusBadge status={c.status} />
                    <ReimbursementStatusBadge status={c.reimbursement_status} />
                    {Boolean(c.has_duplicate_flags) && (
                      <View style={styles.dupPill}>
                        <Text style={styles.dupPillText}>Duplicate Alert</Text>
                      </View>
                    )}
                    {Boolean(c.has_policy_warnings) && (
                      <View style={styles.warnPill}>
                        <Text style={styles.warnPillText}>Policy Warning</Text>
                      </View>
                    )}
                    {!c.has_duplicate_flags && !c.has_policy_warnings && (
                      <Text style={styles.withinPolicyText}>Verified</Text>
                    )}
                  </View>

                  <View style={styles.actionsWrap}>
                    <TouchableOpacity
                      style={styles.outlineActionBtn}
                      onPress={() => setDetailClaimId(c.id)}
                    >
                      <Text style={styles.outlineActionText}>Receipts</Text>
                    </TouchableOpacity>
                    {c.status === 'FINANCE_REVIEW' && canFinanceWrite && (
                      <TouchableOpacity
                        style={styles.primarySmallBtn}
                        onPress={() => {
                          setFinanceModal(c);
                          setFinanceApprovedAmt(String(c.total_base_amount || ''));
                          setFinanceOverrideDup(false);
                          setFinanceComment('');
                        }}
                      >
                        <Text style={styles.whiteBtnText}>Audit &amp; Decide</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))
            )}

            {/* Recent Accounting Exports */}
            {exportsHistory.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Recent Accounting Exports</Text>
                {exportsHistory.map((ex, idx) => (
                  <View key={ex.id || idx} style={styles.exportHistoryRow}>
                    <View style={styles.flex1}>
                      <View style={styles.rowCenterGap6}>
                        <View style={styles.formatPill}>
                          <Text style={styles.formatPillText}>{ex.export_format}</Text>
                        </View>
                        <Text style={styles.exportRecCount}>{ex.record_count} line(s)</Text>
                      </View>
                      <Text style={styles.exportByText}>
                        By {ex.exported_by_name || 'Finance'} •{' '}
                        {ex.created_at ? new Date(ex.created_at).toLocaleString() : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* ===================================================================== */}
        {/* TAB 4: REIMBURSEMENTS & PAYOUTS (ReimbursementStatusPage.jsx) */}
        {/* ===================================================================== */}
        {activeTab === 'reimbursements' && (
          <View style={styles.tabBody}>
            <View style={styles.pageHeaderBlock}>
              <Text style={styles.pageH2}>Reimbursement Status &amp; Payouts</Text>
              <Text style={styles.pageSubDesc}>
                Track reimbursement status, payout batches, and settlement payment references.
              </Text>
            </View>

            {canManagePayouts && selectedBatchIds.length > 0 && (
              <TouchableOpacity
                style={styles.newClaimPrimaryBtn}
                onPress={() => setBatchModalOpen(true)}
              >
                <DollarSign size={15} color="#FFFFFF" />
                <Text style={styles.newClaimPrimaryText}>
                  Create Payout Batch ({selectedBatchIds.length} selected)
                </Text>
              </TouchableOpacity>
            )}

            {canManagePayouts && reimburseBatches.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Reimbursement Batches</Text>
                {reimburseBatches.map((b) => (
                  <View key={b.id} style={styles.batchCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.batchCode}>{b.batch_code}</Text>
                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: b.status === 'PAID' ? '#D1FAE5' : '#CFFAFE' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusPillText,
                            { color: b.status === 'PAID' ? '#065F46' : '#155E75' },
                          ]}
                        >
                          {b.status}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.batchAmount}>
                      {formatExpenseMoney(b.total_amount, b.currency || meta.baseCurrency)}
                    </Text>
                    <Text style={styles.claimUpdatedText}>
                      {b.claim_count ?? b.claims_count ?? 0} claim(s) • {b.payment_method}
                    </Text>
                    {b.payment_reference ? (
                      <Text style={styles.payRefGreen}>Ref: {b.payment_reference}</Text>
                    ) : null}
                    {b.status !== 'PAID' && (
                      <TouchableOpacity
                        style={[styles.emeraldBtn, { alignSelf: 'stretch', justifyContent: 'center' }]}
                        onPress={() => {
                          setPayRef('');
                          setPayModal({ mode: 'batch', item: b });
                        }}
                      >
                        <Text style={styles.whiteBtnText}>Mark Batch Paid</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            )}

            {loadingReimburse ? (
              <Text style={styles.loadingMsg}>Loading reimbursements...</Text>
            ) : reimburseClaims.length === 0 ? (
              <View style={styles.emptyBoxCard}>
                <DollarSign size={30} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>
                  No approved or paid reimbursement records yet.
                </Text>
              </View>
            ) : (
              reimburseClaims.map((c) => {
                const canBatch =
                  canManagePayouts &&
                  c.status === 'APPROVED' &&
                  ['UNPAID', 'FAILED'].includes(c.reimbursement_status || 'UNPAID');
                const selected = selectedBatchIds.includes(c.id);

                return (
                  <View key={c.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <TouchableOpacity onPress={() => setDetailClaimId(c.id)}>
                        <Text style={styles.claimCodeLink}>{c.claim_code}</Text>
                      </TouchableOpacity>
                      <Text style={styles.claimAmtBold}>
                        {formatExpenseMoney(
                          c.approved_base_amount || c.total_base_amount,
                          c.base_currency
                        )}
                      </Text>
                    </View>
                    <Text style={styles.claimTitleText}>{c.title}</Text>
                    <Text style={styles.claimUpdatedText}>
                      {c.claimant_name || 'Employee'} • {c.department_name || '—'}
                      {c.batch_code ? ` • Batch: ${c.batch_code}` : ''}
                    </Text>

                    <View style={styles.badgesInlineRow}>
                      <ClaimStatusBadge status={c.status} />
                      <ReimbursementStatusBadge status={c.reimbursement_status} />
                    </View>

                    {c.payment_reference ? (
                      <Text style={styles.payRefGreen}>
                        Ref: {c.payment_reference} ({c.payment_method}
                        {c.paid_at ? ` • ${new Date(c.paid_at).toLocaleDateString()}` : ''})
                      </Text>
                    ) : null}

                    <View style={styles.actionsWrap}>
                      <TouchableOpacity
                        style={styles.outlineActionBtn}
                        onPress={() => setDetailClaimId(c.id)}
                      >
                        <Text style={styles.outlineActionText}>View</Text>
                      </TouchableOpacity>
                      {canBatch && (
                        <TouchableOpacity
                          style={[
                            styles.outlineActionBtn,
                            selected && styles.selectedBatchBtn,
                          ]}
                          onPress={() =>
                            setSelectedBatchIds((prev) =>
                              prev.includes(c.id)
                                ? prev.filter((x) => x !== c.id)
                                : [...prev, c.id]
                            )
                          }
                        >
                          {selected ? (
                            <CheckSquare size={12} color="#FFFFFF" />
                          ) : (
                            <Square size={12} color="#475569" />
                          )}
                          <Text
                            style={[
                              styles.outlineActionText,
                              selected && { color: '#FFFFFF' },
                            ]}
                          >
                            {selected ? 'Selected' : 'Select'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {canManagePayouts && c.reimbursement_status !== 'PAID' && (
                        <TouchableOpacity
                          style={styles.emeraldBtn}
                          onPress={() => {
                            setPayRef('');
                            setPayModal({ mode: 'claim', item: c });
                          }}
                        >
                          <Text style={styles.whiteBtnText}>Mark Paid</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* ===================================================================== */}
        {/* TAB 5: ALLOWANCE & POLICY SETTINGS (AllowanceSettingsPage.jsx) */}
        {/* ===================================================================== */}
        {activeTab === 'settings' && canSettings && (
          <View style={styles.tabBody}>
            <View style={styles.pageHeaderBlock}>
              <Text style={styles.pageH2}>Allowance &amp; Policy Settings</Text>
              <Text style={styles.pageSubDesc}>
                Configure expense categories, employee allowance limits, eligibility targeting,
                mileage/per-diem rates, and approval chains.
              </Text>
            </View>
            <AllowanceSettingsPanel key={currentCompanyId} onChanged={loadMetadata} />
          </View>
        )}

        {/* ===================================================================== */}
        {/* TAB 6: EXPENSE REPORTS (ExpenseReportsPage.jsx) */}
        {/* ===================================================================== */}
        {activeTab === 'reports' && canReports && (
          <View style={styles.tabBody}>
            <View style={styles.pageHeaderBlock}>
              <Text style={styles.pageH2}>Expense Analytics &amp; Reports</Text>
              <Text style={styles.pageSubDesc}>
                Analyze spend across categories, departments, projects, employees, policy breaches,
                and payout status.
              </Text>
            </View>

            <TouchableOpacity
              style={styles.exportDarkBtn}
              onPress={() => handleFinanceExport('XLSX', reportFilters)}
            >
              <FileSpreadsheet size={14} color="#34D399" />
              <Text style={styles.exportDarkText}>Export Filtered Excel</Text>
            </TouchableOpacity>

            {/* 5-Filter Card matching ExpenseReportsPage.jsx */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Filters</Text>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <DateTimePickerField
                    mode="date"
                    value={reportFilters.date_from}
                    onChange={(v) => setReportFilters((p) => ({ ...p, date_from: v }))}
                    placeholder="From Date"
                  />
                </View>
                <View style={styles.flex1}>
                  <DateTimePickerField
                    mode="date"
                    value={reportFilters.date_to}
                    onChange={(v) => setReportFilters((p) => ({ ...p, date_to: v }))}
                    placeholder="To Date"
                  />
                </View>
              </View>

              <OptionSelectField
                value={reportFilters.department_id}
                options={[
                  { value: '', label: 'All Departments' },
                  ...(meta.departments || []).map((d) => ({
                    value: String(d.id),
                    label: d.department_name,
                  })),
                ]}
                title="Department Filter"
                onChange={(v) => setReportFilters((p) => ({ ...p, department_id: v }))}
              />

              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <OptionSelectField
                    value={reportFilters.category_id}
                    options={[
                      { value: '', label: 'All Categories' },
                      ...(meta.categories || []).map((c) => ({
                        value: String(c.id),
                        label: c.name,
                      })),
                    ]}
                    title="Category Filter"
                    onChange={(v) => setReportFilters((p) => ({ ...p, category_id: v }))}
                  />
                </View>
                <View style={styles.flex1}>
                  <OptionSelectField
                    value={reportFilters.project_id}
                    options={[
                      { value: '', label: 'All Projects' },
                      ...(meta.projects || []).map((p) => ({
                        value: String(p.id),
                        label: p.code ? `${p.code} — ${p.name}` : p.name,
                      })),
                    ]}
                    title="Project Filter"
                    onChange={(v) => setReportFilters((p) => ({ ...p, project_id: v }))}
                  />
                </View>
              </View>
            </View>

            {loadingReport || !reportData ? (
              <Text style={styles.loadingMsg}>Loading expense analytics...</Text>
            ) : (
              <>
                {/* 5 KPI Cards */}
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLbl}>TOTAL CLAIMED</Text>
                    <Text style={styles.kpiVal}>
                      {formatExpenseMoney(reportKpis.total_claimed, reportCurrency)}
                    </Text>
                    <Text style={styles.kpiSub}>{reportKpis.total_claims || 0} claim(s)</Text>
                  </View>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLbl}>APPROVED</Text>
                    <Text style={[styles.kpiVal, { color: '#047857' }]}>
                      {formatExpenseMoney(reportKpis.total_approved, reportCurrency)}
                    </Text>
                    <Text style={styles.kpiSub}>Passed approval</Text>
                  </View>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLbl}>REIMBURSED (PAID)</Text>
                    <Text style={[styles.kpiVal, { color: '#0F766E' }]}>
                      {formatExpenseMoney(reportKpis.total_paid, reportCurrency)}
                    </Text>
                    <Text style={styles.kpiSub}>Settled payouts</Text>
                  </View>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLbl}>PENDING PAYOUT</Text>
                    <Text style={[styles.kpiVal, { color: '#1D4ED8' }]}>
                      {formatExpenseMoney(reportKpis.pending_reimbursement, reportCurrency)}
                    </Text>
                    <Text style={styles.kpiSub}>Awaiting payment</Text>
                  </View>
                  <View style={[styles.kpiCard, { width: '100%' }]}>
                    <Text style={styles.kpiLbl}>AUDIT ALERTS</Text>
                    <Text style={[styles.kpiVal, { color: '#BE123C' }]}>
                      {reportKpis.policy_flagged_claims || 0} /{' '}
                      {reportKpis.duplicate_flagged_claims || 0}
                    </Text>
                    <Text style={styles.kpiSub}>Policy / Duplicate flags</Text>
                  </View>
                </View>

                {/* Spend by Category */}
                {(reportData.byCategory || []).length > 0 && (
                  <View style={styles.sectionCard}>
                    <Text style={styles.sectionTitle}>Spend by Category</Text>
                    {(reportData.byCategory || []).map((c: any, idx: number) => {
                      const maxVal = Math.max(
                        1,
                        ...(reportData.byCategory || []).map((x: any) =>
                          Number(x.total_amount || 0)
                        )
                      );
                      const pct = Math.round((Number(c.total_amount || 0) / maxVal) * 100);
                      return (
                        <View key={c.id || c.code || idx} style={styles.barItem}>
                          <View style={styles.rowBetween}>
                            <Text style={styles.barLabel}>
                              {c.name || c.category_name || 'Other'}{' '}
                              <Text style={styles.monoMuted}>
                                ({c.gl_account_code || c.code || '—'})
                              </Text>
                            </Text>
                            <Text style={styles.barAmt}>
                              {formatExpenseMoney(c.total_amount, reportCurrency)}
                            </Text>
                          </View>
                          <View style={styles.barTrack}>
                            <View
                              style={[
                                styles.barFill,
                                { width: `${pct}%`, backgroundColor: '#2563EB' },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Spend by Department */}
                {(reportData.byDepartment || []).length > 0 && (
                  <View style={styles.sectionCard}>
                    <Text style={styles.sectionTitle}>Spend by Department</Text>
                    {(reportData.byDepartment || []).map((d: any, idx: number) => {
                      const maxVal = Math.max(
                        1,
                        ...(reportData.byDepartment || []).map((x: any) =>
                          Number(x.total_amount || 0)
                        )
                      );
                      const pct = Math.round((Number(d.total_amount || 0) / maxVal) * 100);
                      return (
                        <View key={d.id || idx} style={styles.barItem}>
                          <View style={styles.rowBetween}>
                            <Text style={styles.barLabel}>
                              {d.department_name}{' '}
                              {d.cost_center_code ? `(${d.cost_center_code})` : ''}
                            </Text>
                            <Text style={styles.barAmt}>
                              {formatExpenseMoney(d.total_amount, reportCurrency)}
                            </Text>
                          </View>
                          <View style={styles.barTrack}>
                            <View
                              style={[
                                styles.barFill,
                                { width: `${pct}%`, backgroundColor: '#4F46E5' },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Single Switchable Attribution Table matching ExpenseReportsPage.jsx */}
                <View style={styles.sectionCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.sectionTitle}>
                      {activeReportTable === 'projects'
                        ? 'Project Expense Attribution'
                        : 'Top Claimants'}
                    </Text>
                  </View>

                  <View style={styles.reportToggleRow}>
                    <TouchableOpacity
                      style={[
                        styles.reportTogglePill,
                        activeReportTable === 'projects' && styles.reportTogglePillActive,
                      ]}
                      onPress={() => {
                        setActiveReportTable('projects');
                        setReportSearch('');
                      }}
                    >
                      <Text
                        style={[
                          styles.reportToggleText,
                          activeReportTable === 'projects' && styles.reportToggleTextActive,
                        ]}
                      >
                        By Project ({(reportData.byProject || []).length})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.reportTogglePill,
                        activeReportTable === 'claimants' && styles.reportTogglePillActive,
                      ]}
                      onPress={() => {
                        setActiveReportTable('claimants');
                        setReportSearch('');
                      }}
                    >
                      <Text
                        style={[
                          styles.reportToggleText,
                          activeReportTable === 'claimants' && styles.reportToggleTextActive,
                        ]}
                      >
                        Top Claimants ({(reportData.byEmployee || []).length})
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.searchWrap}>
                    <Search size={14} color="#94A3B8" />
                    <TextInput
                      style={styles.searchInput}
                      value={reportSearch}
                      onChangeText={setReportSearch}
                      placeholder={
                        activeReportTable === 'projects'
                          ? 'Search projects...'
                          : 'Search employees...'
                      }
                      placeholderTextColor="#94A3B8"
                    />
                  </View>

                  {activeReportTable === 'projects' ? (
                    (() => {
                      const q = reportSearch.trim().toLowerCase();
                      const rows = (reportData.byProject || []).filter(
                        (p: any) =>
                          !q ||
                          (p.name || '').toLowerCase().includes(q) ||
                          (p.code || '').toLowerCase().includes(q)
                      );
                      return rows.length === 0 ? (
                        <Text style={styles.emptySub}>No project expense attribution records.</Text>
                      ) : (
                        rows.map((p: any, idx: number) => (
                          <View key={p.id || idx} style={styles.tableRowBox}>
                            <Text style={styles.tableRowTitle}>
                              {p.code ? `${p.code} — ` : ''}
                              {p.name}
                            </Text>
                            <View style={styles.rowBetween}>
                              <Text style={styles.tableRowSub}>
                                Total:{' '}
                                <Text style={styles.bold}>
                                  {formatExpenseMoney(p.total_amount, reportCurrency)}
                                </Text>
                              </Text>
                              <Text
                                style={[styles.tableRowSub, { color: '#047857', fontWeight: '700' }]}
                              >
                                Billable: {formatExpenseMoney(p.billable_amount, reportCurrency)}
                              </Text>
                            </View>
                          </View>
                        ))
                      );
                    })()
                  ) : (
                    (() => {
                      const q = reportSearch.trim().toLowerCase();
                      const rows = (reportData.byEmployee || []).filter(
                        (e: any) => !q || (e.name || '').toLowerCase().includes(q)
                      );
                      return rows.length === 0 ? (
                        <Text style={styles.emptySub}>No claimant records found.</Text>
                      ) : (
                        rows.map((e: any, idx: number) => (
                          <View key={e.id || idx} style={styles.tableRowBox}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.tableRowTitle}>{e.name}</Text>
                              <Text style={styles.tableRowSub}>{e.claim_count} claim(s)</Text>
                            </View>
                            <View style={styles.rowBetween}>
                              <Text style={styles.tableRowSub}>
                                Claimed:{' '}
                                <Text style={styles.bold}>
                                  {formatExpenseMoney(e.total_amount, reportCurrency)}
                                </Text>
                              </Text>
                              <Text
                                style={[styles.tableRowSub, { color: '#0F766E', fontWeight: '700' }]}
                              >
                                Paid: {formatExpenseMoney(e.paid_amount, reportCurrency)}
                              </Text>
                            </View>
                          </View>
                        ))
                      );
                    })()
                  )}
                </View>
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Detail + Built-In Receipt Viewer + Approval Chain + Audit Modal */}
      <ExpenseDetailModal
        claimId={detailClaimId}
        onClose={() => setDetailClaimId(null)}
        onEditClaim={(cid) => openClaimForm(cid)}
        onUpdated={refreshActiveTab}
      />

      {/* Multi-Line Claim Builder / Editor Modal */}
      <ExpenseClaimFormModal
        visible={isFormOpen}
        editClaimId={editingClaimId}
        meta={meta}
        onClose={() => setIsFormOpen(false)}
        onSaved={(savedClaim) => {
          refreshActiveTab();
          if (savedClaim?.id) setDetailClaimId(savedClaim.id);
        }}
      />

      {/* Approval Queue Action Modal */}
      <Modal
        visible={Boolean(approvalModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setApprovalModal(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlayCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalCenterCard, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {approvalModal?.action === 'clarify'
                  ? `Request Clarification — ${approvalModal?.claim.claim_code}`
                  : `${approvalModal?.action === 'approve' ? 'Approve' : 'Reject'} Expense Claim — ${approvalModal?.claim.claim_code}`}
              </Text>
              <TouchableOpacity onPress={() => setApprovalModal(null)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {approvalModal && (
              <View style={styles.modalBodyPad}>
                <Text style={styles.claimUpdatedText}>
                  {approvalModal.claim.claimant_name} •{' '}
                  {formatExpenseMoney(
                    approvalModal.claim.total_base_amount,
                    approvalModal.claim.base_currency
                  )}
                </Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  value={approvalComment}
                  onChangeText={setApprovalComment}
                  placeholder={
                    approvalModal.action === 'approve'
                      ? 'Optional approval comment...'
                      : 'Enter comment / reason (required)...'
                  }
                  placeholderTextColor="#94A3B8"
                  multiline
                />
                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setApprovalModal(null)}
                  >
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.confirmBtn,
                      {
                        backgroundColor:
                          approvalModal.action === 'approve'
                            ? '#059669'
                            : approvalModal.action === 'clarify'
                              ? '#D97706'
                              : '#E11D48',
                      },
                    ]}
                    disabled={submittingDecision}
                    onPress={handleConfirmApprovalAction}
                  >
                    <Text style={styles.whiteBtnText}>Confirm</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Finance Audit Decision Modal matching FinanceReviewPage.jsx */}
      <Modal
        visible={Boolean(financeModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setFinanceModal(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlayCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalCenterCard, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Finance Audit — {financeModal?.claim_code}
              </Text>
              <TouchableOpacity onPress={() => setFinanceModal(null)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {financeModal && (
              <View style={styles.modalBodyPad}>
                <Text style={styles.claimUpdatedText}>
                  {financeModal.claimant_name} • Claimed{' '}
                  {formatExpenseMoney(financeModal.total_base_amount, financeModal.base_currency)}
                </Text>

                <Text style={styles.subLbl}>
                  Approved Payout Amount ({financeModal.base_currency})
                </Text>
                <TextInput
                  style={[styles.textInput, { fontWeight: '800' }]}
                  keyboardType="decimal-pad"
                  value={financeApprovedAmt}
                  onChangeText={setFinanceApprovedAmt}
                />

                {Boolean(financeModal.has_duplicate_flags) && (
                  <TouchableOpacity
                    style={styles.dupOverrideBanner}
                    onPress={() => setFinanceOverrideDup(!financeOverrideDup)}
                  >
                    {financeOverrideDup ? (
                      <CheckSquare size={17} color="#881337" />
                    ) : (
                      <Square size={17} color="#881337" />
                    )}
                    <Text style={styles.dupOverrideBannerText}>
                      I inspected the flagged duplicate receipt(s) and confirm overriding the
                      duplicate alert.
                    </Text>
                  </TouchableOpacity>
                )}

                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  value={financeComment}
                  onChangeText={setFinanceComment}
                  placeholder="Audit notes, adjustment reason, or clarification question..."
                  placeholderTextColor="#94A3B8"
                  multiline
                />

                <View style={styles.financeModalActions}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setFinanceModal(null)}
                  >
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.roseBtn}
                    disabled={submittingDecision}
                    onPress={() => handleFinanceModalAction('reject')}
                  >
                    <Text style={styles.whiteBtnText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.amberBtn}
                    disabled={submittingDecision}
                    onPress={() => handleFinanceModalAction('clarify')}
                  >
                    <Text style={styles.whiteBtnText}>Clarify</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.emeraldBtn}
                    disabled={submittingDecision}
                    onPress={() => handleFinanceModalAction('approve')}
                  >
                    <Text style={styles.whiteBtnText}>Approve for Payout</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Payout Batch / Mark Paid Modal matching ReimbursementStatusPage.jsx */}
      <Modal
        visible={batchModalOpen || Boolean(payModal)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setBatchModalOpen(false);
          setPayModal(null);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlayCenter}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalCenterCard, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {batchModalOpen
                  ? `Create Reimbursement Batch (${selectedBatchIds.length} claims)`
                  : `Record Payment Reference — ${payModal?.mode === 'batch' ? payModal.item.batch_code : payModal?.item.claim_code}`}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setBatchModalOpen(false);
                  setPayModal(null);
                }}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <View style={styles.modalBodyPad}>
              {(batchModalOpen || payModal?.mode === 'claim') && (
                <>
                  <Text style={styles.subLbl}>Payment Method</Text>
                  <OptionSelectField
                    value={payMethod}
                    options={PAYMENT_METHODS.map((pm) => ({ value: pm.key, label: pm.label }))}
                    title="Payment Method"
                    onChange={setPayMethod}
                  />
                </>
              )}

              {batchModalOpen ? (
                <>
                  <Text style={styles.subLbl}>Batch Remarks</Text>
                  <TextInput
                    style={[styles.textInput, styles.textArea]}
                    value={batchNotes}
                    onChangeText={setBatchNotes}
                    placeholder="Batch remarks..."
                    placeholderTextColor="#94A3B8"
                    multiline
                  />
                </>
              ) : (
                <>
                  <Text style={styles.subLbl}>UTR / Wire Ref / Payroll Run ID *</Text>
                  <TextInput
                    style={styles.textInput}
                    value={payRef}
                    onChangeText={setPayRef}
                    placeholder="UTR / Wire Ref / Payroll Run ID"
                    placeholderTextColor="#94A3B8"
                  />
                </>
              )}

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => {
                    setBatchModalOpen(false);
                    setPayModal(null);
                  }}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.confirmBtn,
                    { backgroundColor: batchModalOpen ? '#0056CF' : '#059669' },
                  ]}
                  onPress={batchModalOpen ? handleCreateBatch : handleMarkPaidSubmit}
                >
                  <Text style={styles.whiteBtnText}>
                    {batchModalOpen ? 'Create Batch' : 'Confirm Paid'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Select Workspace / Company Modal */}
      <Modal
        visible={isCompanyModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsCompanyModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.workspaceModalOverlay}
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
                  Choose which company expense claims &amp; allowances to view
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
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  bold: { fontWeight: '800', color: '#0F172A' },
  monoMuted: { color: '#94A3B8', fontSize: 11 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowCenterGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  twoCol: { flexDirection: 'row', gap: 10 },
  headerAddBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subNavContainer: {
    marginHorizontal: 14,
    marginTop: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 5,
  },
  subNavRow: { gap: 5 },
  subNavPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
  },
  subNavPillActive: {
    backgroundColor: '#0056CF',
  },
  subNavText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  subNavTextActive: { color: '#FFFFFF' },
  mainScroll: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: 14 },
  tabBody: { gap: 12 },
  pageHeaderBlock: { gap: 2 },
  pageH2: { fontSize: 18, fontWeight: '900', color: '#0F172A' },
  pageSubDesc: { fontSize: 12, color: '#64748B', lineHeight: 17 },
  newClaimPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#0056CF',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  newClaimPrimaryText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  clarBannerCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 16,
    padding: 13,
    gap: 10,
  },
  clarBannerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  clarIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clarBannerTitle: { fontSize: 12.5, fontWeight: '800', color: '#78350F' },
  clarBannerSub: { fontSize: 11.5, color: '#B45309', marginTop: 1 },
  clarFilterBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#D97706',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  clarFilterBtnText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 13,
  },
  kpiLbl: { fontSize: 10, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.4 },
  kpiVal: { fontSize: 18, fontWeight: '900', color: '#0F172A', marginTop: 4 },
  kpiSub: { fontSize: 10.5, fontWeight: '600', color: '#64748B', marginTop: 4 },
  allowancePillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7 },
  allowChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  allowChipOn: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  allowChipOff: { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0' },
  allowChipText: { fontSize: 10, fontWeight: '700' },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  allowanceHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  allowanceTitleCol: {
    flex: 1,
    gap: 2,
  },
  reimburseStandaloneRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  reimburseCornerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  reimburseCornerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  backToExpensesPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 10,
  },
  backToExpensesText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
  },
  sectionTitle: { fontSize: 13.5, fontWeight: '800', color: '#1E293B' },
  baseCurrHint: { fontSize: 11, color: '#94A3B8' },
  policyBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.2,
    borderLeftWidth: 4,
    borderColor: '#93C5FD',
    borderLeftColor: '#2563EB',
    borderRadius: 12,
    padding: 11,
    gap: 5,
  },
  policyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  policyName: { fontSize: 12.5, fontWeight: '700', color: '#1E293B', flex: 1 },
  policyPeriodBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  policyPeriodText: { fontSize: 10, fontWeight: '700', color: '#1D4ED8' },
  policySubText: { fontSize: 11, color: '#64748B' },
  barTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
    marginTop: 2,
  },
  barFill: { height: '100%', borderRadius: 999 },
  policyBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  policyUsedText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  policyLeftText: { fontSize: 11, fontWeight: '700', color: '#047857' },
  tableWrapperCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  statusChipsRow: { gap: 6 },
  darkChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  darkChipActive: { backgroundColor: '#0F172A' },
  darkChipText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  darkChipTextActive: { color: '#FFFFFF' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  searchInput: { flex: 1, fontSize: 12.5, color: '#0F172A', padding: 0 },
  loadingMsg: { padding: 26, textAlign: 'center', fontSize: 13, color: '#94A3B8' },
  emptyBox: { padding: 28, alignItems: 'center', gap: 6 },
  emptyBoxCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: '#334155', textAlign: 'center' },
  emptySub: { fontSize: 12, color: '#94A3B8', textAlign: 'center' },
  claimRowCard: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 12,
    gap: 7,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  claimCodeLink: { fontSize: 12.5, fontWeight: '800', color: '#0056CF' },
  claimAmtBold: { fontSize: 14.5, fontWeight: '900', color: '#0F172A' },
  claimTitleText: { fontSize: 13.5, fontWeight: '700', color: '#1E293B' },
  claimUpdatedText: { fontSize: 11.5, color: '#64748B' },
  badgesInlineRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  dupPill: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dupPillText: { fontSize: 10, fontWeight: '700', color: '#BE123C' },
  warnPill: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  warnPillText: { fontSize: 10, fontWeight: '700', color: '#92400E' },
  withinPolicyText: { fontSize: 11, fontWeight: '700', color: '#059669' },
  payRefText: { fontSize: 10.5, color: '#64748B' },
  payRefGreen: { fontSize: 11, fontWeight: '700', color: '#047857' },
  actionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingTop: 2 },
  outlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  outlineActionText: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  selectedBatchBtn: { backgroundColor: '#0056CF', borderColor: '#0056CF' },
  blueSoftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
  },
  blueSoftText: { fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' },
  emeraldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#059669',
  },
  amberBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F59E0B',
  },
  roseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#E11D48',
  },
  primarySmallBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#0056CF',
  },
  whiteBtnText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  roseGhostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  roseGhostText: { fontSize: 11.5, fontWeight: '700', color: '#E11D48' },
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  segBtnActive: { backgroundColor: '#0F172A' },
  segText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  segTextActive: { color: '#FFFFFF' },
  stepPillBlue: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  stepPillBlueText: { fontSize: 10, fontWeight: '800', color: '#1E40AF' },
  exportBtnsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  exportWhiteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  exportWhiteText: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  exportDarkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    alignSelf: 'flex-start',
  },
  exportDarkText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  blueFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  blueFilterPillActive: { backgroundColor: '#0056CF', borderColor: '#0056CF' },
  blueFilterPillText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  blueFilterPillTextActive: { color: '#FFFFFF' },
  exportHistoryRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  formatPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  formatPillText: { fontSize: 10.5, fontWeight: '800', color: '#334155' },
  exportRecCount: { fontSize: 12, fontWeight: '700', color: '#1E293B' },
  exportByText: { fontSize: 11, color: '#64748B', marginTop: 2 },
  batchCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  batchCode: { fontSize: 12.5, fontWeight: '800', color: '#0F172A' },
  batchAmount: { fontSize: 16, fontWeight: '900', color: '#0F172A' },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  statusPillText: { fontSize: 10, fontWeight: '800' },
  barItem: { gap: 5 },
  barLabel: { fontSize: 12, fontWeight: '600', color: '#1E293B', flex: 1 },
  barAmt: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  tableRowBox: {
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 4,
  },
  tableRowTitle: { fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  tableRowSub: { fontSize: 11.5, color: '#475569' },
  modalOverlayCenter: {
    flex: 1,
    justifyContent: 'center',
    padding: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  modalCenterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  modalTitle: { fontSize: 14.5, fontWeight: '800', color: '#0F172A', flex: 1 },
  modalBodyPad: { padding: 16, gap: 10 },
  subLbl: { fontSize: 11, fontWeight: '800', color: '#475569' },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12.5,
    color: '#0F172A',
  },
  textArea: { minHeight: 72, textAlignVertical: 'top' },
  dupOverrideBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 11,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  dupOverrideBannerText: { fontSize: 11.5, fontWeight: '700', color: '#881337', flex: 1 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 4 },
  financeModalActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 7,
    paddingTop: 4,
  },
  modalCancelBtn: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  modalCancelText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  confirmBtn: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 10,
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
  workspaceModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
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
  centralApprovalsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  centralApprovalsText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17365D',
  },
  reportToggleRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  reportTogglePill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  reportTogglePillActive: {
    backgroundColor: '#2878C7',
  },
  reportToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  reportToggleTextActive: {
    color: '#FFFFFF',
  },
});
