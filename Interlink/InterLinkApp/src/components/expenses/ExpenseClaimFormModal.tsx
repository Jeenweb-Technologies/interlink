import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pick, types, isErrorWithCode, errorCodes } from '@react-native-documents/picker';
import {
  Plus,
  Trash2,
  Paperclip,
  Send,
  X,
  AlertTriangle,
  Copy,
  CheckSquare,
  Square,
  ArrowLeft,
} from 'lucide-react-native';
import { DateTimePickerField } from '../common/DateTimePickerField';
import { OptionSelectField, SelectOptionItem } from './ExpenseUiShared';
import { ReceiptViewerModal } from './ReceiptViewerModal';
import {
  getExpenseClaimById,
  createExpenseClaim,
  updateExpenseClaim,
  uploadExpenseReceipt,
  deleteExpenseReceipt,
  formatExpenseMoney,
  ExpenseMetadata,
  ExpenseReceipt,
  ExpenseClaim,
} from '../../api/expenseApi';
import { useAuthStore } from '../../store/authStore';

export interface FormLineState {
  tempId: string;
  line_type: 'STANDARD' | 'MILEAGE' | 'PER_DIEM';
  expense_date: string;
  category_id: string;
  project_id: string;
  task_id: string;
  is_billable: boolean;
  merchant_name: string;
  description: string;
  currency: string;
  amount: string;
  fx_rate: string;
  distance_units: string;
  per_diem_days: string;
  origin_location: string;
  destination_location: string;
  receipts: ExpenseReceipt[];
  duplicateMatches: any[];
}

const getTodayYmd = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const makeEmptyLine = (defaultCurrency = 'INR', defaultCategoryId = ''): FormLineState => ({
  tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  line_type: 'STANDARD',
  expense_date: getTodayYmd(),
  category_id: defaultCategoryId,
  project_id: '',
  task_id: '',
  is_billable: false,
  merchant_name: '',
  description: '',
  currency: defaultCurrency,
  amount: '',
  fx_rate: '1',
  distance_units: '',
  per_diem_days: '',
  origin_location: '',
  destination_location: '',
  receipts: [],
  duplicateMatches: [],
});

interface ExpenseClaimFormModalProps {
  visible: boolean;
  editClaimId: number | null;
  meta: ExpenseMetadata;
  onClose: () => void;
  onSaved: (savedClaim?: ExpenseClaim | null) => void;
}

export const ExpenseClaimFormModal: React.FC<ExpenseClaimFormModalProps> = ({
  visible,
  editClaimId,
  meta,
  onClose,
  onSaved,
}) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const isEdit = Boolean(editClaimId);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingLineId, setUploadingLineId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    receipts: ExpenseReceipt[];
    initialIndex: number;
    lineItem: any;
  } | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [replyComment, setReplyComment] = useState('');
  const [claimStatus, setClaimStatus] = useState('DRAFT');
  const [lines, setLines] = useState<FormLineState[]>([]);
  const [policyConfirmOpen, setPolicyConfirmOpen] = useState(false);

  const baseCurrency = meta.baseCurrency || 'INR';
  const activeCategories = useMemo(
    () => (meta.categories || []).filter((c) => Boolean(c.is_active)),
    [meta.categories]
  );

  const allowMileage = Boolean(meta.allowanceProfile?.allow_mileage);
  const allowPerDiem = Boolean(meta.allowanceProfile?.allow_per_diem);
  const mileageRate = Number(meta.allowanceProfile?.mileage_rate_per_unit || 0.45);
  const mileageUnit = meta.allowanceProfile?.mileage_unit || 'KM';
  const perDiemRate = Number(meta.allowanceProfile?.per_diem_daily_rate || 65);

  const lookupFxRate = (fromCurr: string, toCurr: string): number => {
    const from = String(fromCurr || 'INR').toUpperCase();
    const to = String(toCurr || 'INR').toUpperCase();
    if (from === to) return 1;
    const fxList = meta.fxRates || [];
    const direct = fxList.find((f) => f.from_currency === from && f.to_currency === to);
    if (direct) return Number(direct.rate);
    const inv = fxList.find((f) => f.from_currency === to && f.to_currency === from);
    if (inv && Number(inv.rate) > 0) return Number((1 / Number(inv.rate)).toFixed(6));
    return 1;
  };

  useEffect(() => {
    if (!visible) return;
    let alive = true;

    const init = async () => {
      const defCatId = activeCategories[0]?.id ? String(activeCategories[0].id) : '';
      if (!editClaimId) {
        setTitle('');
        setDescription('');
        setDepartmentId((user as any)?.department_id ? String((user as any).department_id) : '');
        setReplyComment('');
        setClaimStatus('DRAFT');
        setLines([makeEmptyLine(baseCurrency, defCatId)]);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const cRes = await getExpenseClaimById(editClaimId);
        const c: ExpenseClaim | undefined = cRes.claim || (cRes.data as any)?.claim;
        if (!alive) return;
        if (!cRes.success || !c) {
          Alert.alert('Notice', 'Claim not found');
          onClose();
          return;
        }
        setTitle(c.title || '');
        setDescription(c.description || '');
        setDepartmentId(c.department_id ? String(c.department_id) : '');
        setReplyComment('');
        setClaimStatus(c.status || 'DRAFT');
        setLines(
          (c.items || []).map((it) => ({
            tempId: `item-${it.id || Math.random()}`,
            line_type: (it.line_type as any) || 'STANDARD',
            expense_date: String(it.expense_date || getTodayYmd()).slice(0, 10),
            category_id: String(it.category_id || defCatId),
            project_id: it.project_id ? String(it.project_id) : '',
            task_id: it.task_id ? String(it.task_id) : '',
            is_billable: Boolean(it.is_billable),
            merchant_name: it.merchant_name || '',
            description: it.description || '',
            currency: it.currency || baseCurrency,
            amount: String(it.amount ?? ''),
            fx_rate: String(it.fx_rate ?? 1),
            distance_units: it.distance_units ? String(it.distance_units) : '',
            per_diem_days: it.per_diem_days ? String(it.per_diem_days) : '',
            origin_location: it.origin_location || '',
            destination_location: it.destination_location || '',
            receipts: it.receipts || [],
            duplicateMatches: Array.isArray(it.duplicate_details_json)
              ? it.duplicate_details_json
              : [],
          }))
        );
      } catch {
        if (alive) {
          Alert.alert('Error', 'Failed to load claim form details');
          onClose();
        }
      } finally {
        if (alive) setLoading(false);
      }
    };

    init();
    return () => {
      alive = false;
    };
  }, [visible, editClaimId]);

  const updateLine = (tempId: string, patch: Partial<FormLineState>) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.tempId !== tempId) return line;
        const next: FormLineState = { ...line, ...patch };

        if (patch.project_id !== undefined && patch.project_id !== line.project_id) {
          next.task_id = '';
        }
        if (patch.currency !== undefined) {
          next.fx_rate = String(lookupFxRate(patch.currency, baseCurrency));
        }
        if (patch.line_type === 'MILEAGE') {
          const milCat = activeCategories.find((c) => c.category_type === 'MILEAGE');
          if (milCat) next.category_id = String(milCat.id);
          next.currency = baseCurrency;
          next.fx_rate = '1';
          const dist = Number(next.distance_units || 0);
          next.amount = dist > 0 ? (dist * mileageRate).toFixed(2) : '';
        } else if (patch.line_type === 'PER_DIEM') {
          const pdCat = activeCategories.find((c) => c.category_type === 'PER_DIEM');
          if (pdCat) next.category_id = String(pdCat.id);
          next.currency = baseCurrency;
          next.fx_rate = '1';
          const days = Number(next.per_diem_days || 0);
          next.amount = days > 0 ? (days * perDiemRate).toFixed(2) : '';
        }

        if (next.line_type === 'MILEAGE' && patch.distance_units !== undefined) {
          const dist = Number(patch.distance_units || 0);
          next.amount = dist > 0 ? (dist * mileageRate).toFixed(2) : '';
        }
        if (next.line_type === 'PER_DIEM' && patch.per_diem_days !== undefined) {
          const days = Number(patch.per_diem_days || 0);
          next.amount = days > 0 ? (days * perDiemRate).toFixed(2) : '';
        }
        return next;
      })
    );
  };

  const handleUploadReceipt = async (tempId: string) => {
    try {
      const picked = await pick({
        type: [types.images, types.pdf, types.allFiles],
        allowMultiSelection: false,
      });
      if (!picked || picked.length === 0) return;
      const f = picked[0];
      setUploadingLineId(tempId);

      const res = await uploadExpenseReceipt(
        {
          uri: f.uri,
          name: f.name || 'receipt.jpg',
          type: f.type || 'image/jpeg',
        },
        isEdit && editClaimId ? { claim_id: editClaimId } : {}
      );

      if (res.success && res.receipt) {
        const { receipt, duplicateCheck } = res;
        setLines((prev) =>
          prev.map((l) =>
            l.tempId === tempId
              ? {
                  ...l,
                  receipts: [...l.receipts, receipt],
                  duplicateMatches: duplicateCheck?.isDuplicate
                    ? [...l.duplicateMatches, ...(duplicateCheck.matches || [])]
                    : l.duplicateMatches,
                }
              : l
          )
        );
        if (duplicateCheck?.isDuplicate) {
          Alert.alert(
            'Duplicate Receipt Detected',
            'Same file hash already exists on another claim.'
          );
        }
      } else {
        Alert.alert('Upload Failed', res.message || 'Failed to upload receipt');
      }
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return;
      Alert.alert('Error', 'Failed to upload receipt');
    } finally {
      setUploadingLineId(null);
    }
  };

  const handleRemoveReceipt = async (tempId: string, receiptId: number) => {
    try {
      await deleteExpenseReceipt(receiptId);
      setLines((prev) =>
        prev.map((l) =>
          l.tempId === tempId
            ? { ...l, receipts: l.receipts.filter((r) => r.id !== receiptId) }
            : l
        )
      );
    } catch {
      Alert.alert('Error', 'Failed to remove receipt');
    }
  };

  interface LineEvaluation {
    tempId: string;
    lineNum: number;
    dateError: string;
    amountError: string;
    fxError: string;
    hasInvalidNumber: boolean;
    hasValidationError: boolean;
    baseAmount: number;
    warnings: string[];
    isOverLimit: boolean;
  }

  const lineEvaluations = useMemo<LineEvaluation[]>(() => {
    const categories = meta.categories || [];
    const policies = meta.allowanceProfile?.policies || [];
    const today = getTodayYmd();
    const runningPolicyAdditions = new Map<number, number>();

    return lines.map((line, index) => {
      const lineNum = index + 1;
      const rawAmt =
        line.amount === '' || line.amount === null || line.amount === undefined
          ? null
          : Number(line.amount);
      const rawDist =
        line.distance_units === '' ||
        line.distance_units === null ||
        line.distance_units === undefined
          ? null
          : Number(line.distance_units);
      const rawDays =
        line.per_diem_days === '' ||
        line.per_diem_days === null ||
        line.per_diem_days === undefined
          ? null
          : Number(line.per_diem_days);
      const fxRate = Number(line.fx_rate);

      let dateError = '';
      if (line.expense_date && line.expense_date > today) {
        dateError = 'Expense date cannot be in the future.';
      }

      let amountError = '';
      if (line.line_type === 'MILEAGE') {
        if (rawDist !== null && (!Number.isFinite(rawDist) || rawDist <= 0)) {
          amountError =
            'Distance must be greater than zero (negative values are not allowed).';
        }
      } else if (line.line_type === 'PER_DIEM') {
        if (rawDays !== null && (!Number.isFinite(rawDays) || rawDays <= 0)) {
          amountError =
            'Number of days must be greater than zero (negative values are not allowed).';
        }
      } else if (rawAmt !== null && (!Number.isFinite(rawAmt) || rawAmt <= 0)) {
        amountError =
          'Amount must be greater than zero (negative values are not allowed).';
      }

      let fxError = '';
      if (line.fx_rate !== '' && (!Number.isFinite(fxRate) || fxRate <= 0)) {
        fxError = 'FX rate must be greater than zero.';
      }

      const validAmount =
        rawAmt !== null && Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 0;
      const validFx = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
      const baseAmount =
        amountError || fxError ? 0 : Number((validAmount * validFx).toFixed(2));

      const warnings: string[] = [];
      let isOverLimit = false;

      if (!amountError && !fxError && baseAmount > 0) {
        const cat = categories.find(
          (c) => Number(c.id) === Number(line.category_id)
        );
        const matchingPolicy =
          policies.find((p) => Number(p.category_id) === Number(line.category_id)) ||
          policies.find((p) => !p.category_id) ||
          null;

        if (
          cat?.default_per_transaction_limit &&
          baseAmount > Number(cat.default_per_transaction_limit)
        ) {
          isOverLimit = true;
          warnings.push(
            `Exceeds ${cat.name} transaction limit (${formatExpenseMoney(
              cat.default_per_transaction_limit,
              baseCurrency
            )})`
          );
        }

        if (matchingPolicy) {
          const polCurrency = matchingPolicy.currency || baseCurrency;
          if (
            matchingPolicy.per_transaction_limit !== null &&
            matchingPolicy.per_transaction_limit !== undefined &&
            baseAmount > Number(matchingPolicy.per_transaction_limit)
          ) {
            isOverLimit = true;
            warnings.push(
              `Exceeds per-transaction policy limit (${formatExpenseMoney(
                matchingPolicy.per_transaction_limit,
                polCurrency
              )})`
            );
          }

          const prevAdded = runningPolicyAdditions.get(matchingPolicy.id) || 0;
          const nextAdded = prevAdded + baseAmount;
          runningPolicyAdditions.set(matchingPolicy.id, nextAdded);

          if (matchingPolicy.period_type === 'PER_CLAIM') {
            if (nextAdded > Number(matchingPolicy.limit_amount)) {
              isOverLimit = true;
              warnings.push(
                `Exceeds per-claim allowance (${formatExpenseMoney(
                  matchingPolicy.limit_amount,
                  polCurrency
                )})`
              );
            }
          } else if (nextAdded > Number(matchingPolicy.remaining_amount)) {
            isOverLimit = true;
            warnings.push(
              `Exceeds remaining ${String(
                matchingPolicy.period_type || 'MONTHLY'
              ).toLowerCase()} allowance (${formatExpenseMoney(
                matchingPolicy.remaining_amount,
                polCurrency
              )} left)`
            );
          }
        }

        const hasReceipt =
          Array.isArray(line.receipts) && line.receipts.length > 0;
        const receiptThreshold = matchingPolicy
          ? Number(matchingPolicy.require_receipt_above || 0)
          : Number(cat?.receipt_threshold_amount || 0);
        if (
          cat?.requires_receipt &&
          line.line_type === 'STANDARD' &&
          baseAmount >= receiptThreshold &&
          !hasReceipt
        ) {
          warnings.push(
            `Receipt required for amounts >= ${formatExpenseMoney(
              receiptThreshold,
              baseCurrency
            )}`
          );
        }
      }

      return {
        tempId: line.tempId,
        lineNum,
        dateError,
        amountError,
        fxError,
        hasInvalidNumber: Boolean(amountError || fxError),
        hasValidationError: Boolean(dateError || amountError || fxError),
        baseAmount,
        warnings,
        isOverLimit,
      };
    });
  }, [lines, meta.categories, meta.allowanceProfile, baseCurrency]);

  const evaluationByTempId = useMemo(() => {
    const map = new Map<string, LineEvaluation>();
    for (const ev of lineEvaluations) {
      map.set(ev.tempId, ev);
    }
    return map;
  }, [lineEvaluations]);

  const totalBaseAmount = useMemo(
    () => lineEvaluations.reduce((sum, ev) => sum + ev.baseAmount, 0),
    [lineEvaluations]
  );

  const hasInvalidLineErrors = useMemo(
    () => lineEvaluations.some((ev) => ev.hasValidationError),
    [lineEvaluations]
  );

  const hasInvalidLineNumbers = useMemo(
    () => lineEvaluations.some((ev) => ev.hasInvalidNumber),
    [lineEvaluations]
  );

  const policyAlerts = useMemo(
    () => lineEvaluations.filter((ev) => ev.warnings.length > 0),
    [lineEvaluations]
  );

  const hasPolicyBreach = useMemo(
    () => lineEvaluations.some((ev) => ev.isOverLimit),
    [lineEvaluations]
  );

  const hasAnyDuplicate = useMemo(
    () => lines.some((l) => l.duplicateMatches.length > 0),
    [lines]
  );

  const executeSave = async (submitNow: boolean) => {
    const payload = {
      title: title.trim(),
      description: description.trim() || null,
      department_id: departmentId ? parseInt(departmentId, 10) : null,
      submitNow,
      reply_comment: replyComment.trim() || null,
      items: lines.map((l) => ({
        line_type: l.line_type,
        expense_date: l.expense_date,
        category_id: parseInt(l.category_id, 10),
        project_id: l.project_id ? parseInt(l.project_id, 10) : null,
        task_id: l.task_id ? parseInt(l.task_id, 10) : null,
        is_billable: l.is_billable,
        merchant_name: l.merchant_name,
        description: l.description,
        currency: l.currency,
        amount: Number(l.amount || 0),
        fx_rate: Number(l.fx_rate || 1),
        distance_units:
          l.line_type === 'MILEAGE' ? Number(l.distance_units || 0) : null,
        per_diem_days:
          l.line_type === 'PER_DIEM' ? Number(l.per_diem_days || 0) : null,
        origin_location: l.origin_location || null,
        destination_location: l.destination_location || null,
        receipt_ids: l.receipts.map((r) => r.id),
      })),
    };

    setSaving(true);
    try {
      const res =
        isEdit && editClaimId
          ? await updateExpenseClaim(editClaimId, payload)
          : await createExpenseClaim(payload);
      if (res.success) {
        const savedClaim = res.claim || (res.data as any)?.claim || null;
        Alert.alert('Saved', res.message || (submitNow ? 'Submitted!' : 'Draft saved!'));
        onClose();
        onSaved(savedClaim);
      } else {
        Alert.alert('Notice', res.message || 'Failed to save expense claim');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save expense claim');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (submitNow: boolean) => {
    if (!title.trim()) {
      Alert.alert('Required', 'Please enter a claim title');
      return;
    }
    if (lines.length === 0) {
      Alert.alert('Required', 'Add at least one expense line item');
      return;
    }

    const today = getTodayYmd();
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const num = i + 1;
      if (!l.category_id) {
        Alert.alert('Required', `Line #${num}: Please select an expense category.`);
        return;
      }
      if (!l.expense_date) {
        Alert.alert('Required', `Line #${num}: Expense date is required.`);
        return;
      }
      if (l.expense_date > today) {
        Alert.alert('Invalid Date', `Line #${num}: Expense date cannot be in the future.`);
        return;
      }
      if (l.line_type === 'MILEAGE') {
        const dist = Number(l.distance_units);
        if (!l.distance_units || !Number.isFinite(dist) || dist <= 0) {
          Alert.alert('Invalid Distance', `Line #${num}: Distance must be greater than zero.`);
          return;
        }
      } else if (l.line_type === 'PER_DIEM') {
        const days = Number(l.per_diem_days);
        if (!l.per_diem_days || !Number.isFinite(days) || days <= 0) {
          Alert.alert('Invalid Days', `Line #${num}: Number of days must be greater than zero.`);
          return;
        }
      } else {
        const amt = Number(l.amount);
        if (l.amount === '' || !Number.isFinite(amt) || amt <= 0) {
          Alert.alert(
            'Invalid Amount',
            `Line #${num}: Amount must be greater than zero (negative or zero amounts are not allowed).`
          );
          return;
        }
      }
      const fx = Number(l.fx_rate);
      if (!Number.isFinite(fx) || fx <= 0) {
        Alert.alert('Invalid FX Rate', `Line #${num}: FX rate must be greater than zero.`);
        return;
      }
    }

    if (submitNow && policyAlerts.length > 0) {
      setPolicyConfirmOpen(true);
      return;
    }

    await executeSave(submitNow);
  };

  const deptOptions: SelectOptionItem[] = [
    { value: '', label: 'Select Department' },
    ...(meta.departments || []).map((d) => ({
      value: String(d.id),
      label: `${d.department_name}${d.cost_center_code ? ` (${d.cost_center_code})` : ''}`,
    })),
  ];

  const categoryOptions: SelectOptionItem[] = [
    { value: '', label: 'Select Category' },
    ...activeCategories.map((cat) => ({
      value: String(cat.id),
      label: cat.code ? `${cat.name} (${cat.code})` : cat.name,
    })),
  ];

  const projectOptions: SelectOptionItem[] = [
    { value: '', label: 'No Project' },
    ...(meta.projects || []).map((p) => ({
      value: String(p.id),
      label: p.code ? `${p.code} — ${p.name}` : p.name,
    })),
  ];

  const lineTypeOptions: SelectOptionItem[] = [
    { value: 'STANDARD', label: 'Standard Expense' },
    {
      value: 'MILEAGE',
      label: `Mileage ${!allowMileage ? '(Policy Approval Required)' : `(${mileageRate}/${mileageUnit})`}`,
      disabled: !allowMileage,
    },
    {
      value: 'PER_DIEM',
      label: `Per Diem ${!allowPerDiem ? '(Policy Approval Required)' : `(${perDiemRate}/day)`}`,
      disabled: !allowPerDiem,
    },
  ];

  const currencyOptions: SelectOptionItem[] = (
    meta.currencies || ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD']
  ).map((cur) => ({ value: cur, label: cur }));

  const bottomPad = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.pageRoot, { paddingTop: Math.max(insets.top, 8) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Bar matching ExpenseClaimFormPage.jsx */}
        <View style={styles.topHeader}>
          <View style={styles.flex1}>
            <Text style={styles.pageTitle}>
              {isEdit ? 'Edit Expense Claim' : 'New Multi-Line Expense Claim'}
            </Text>
          </View>
          <TouchableOpacity style={styles.backBtn} onPress={onClose}>
            <ArrowLeft size={14} color="#475569" />
            <Text style={styles.backBtnText}>Back to My Expenses</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.loaderCenter}>
            <ActivityIndicator size="large" color="#0056CF" />
            <Text style={styles.loaderText}>Loading claim builder...</Text>
          </View>
        ) : (
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={styles.scrollPad}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Duplicate Alert Banner */}
            {hasAnyDuplicate && (
              <View style={styles.dupAlertCard}>
                <Copy size={18} color="#E11D48" style={{ marginTop: 2 }} />
                <View style={styles.flex1}>
                  <Text style={styles.dupAlertTitle}>Duplicate Receipt File Detected</Text>
                  <Text style={styles.dupAlertBody}>
                    One or more uploaded receipts match an existing receipt file hash in your
                    organization.
                    {meta.settings?.block_duplicate_receipts
                      ? ' Your company policy blocks submitting duplicate receipts — please replace the file.'
                      : ' Submitting will attach a duplicate alert flag for Finance review.'}
                  </Text>
                </View>
              </View>
            )}

            {/* Header Info Card */}
            <View style={styles.card}>
              <Text style={styles.fieldLabel}>
                CLAIM TITLE <Text style={styles.reqStar}>*</Text>
              </Text>
              <TextInput
                style={styles.textInput}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Client Onsite Visit - Mumbai / Q4 Software Tools"
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.fieldLabel}>DEPARTMENT / COST CENTER</Text>
              <OptionSelectField
                value={departmentId}
                options={deptOptions}
                placeholder="Select Department"
                title="Department / Cost Center"
                searchable
                onChange={setDepartmentId}
              />

              <Text style={styles.fieldLabel}>BUSINESS PURPOSE / NOTES</Text>
              <TextInput
                style={[styles.textInput, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholder="Summarize the trip, client engagement, or operational reason..."
                placeholderTextColor="#94A3B8"
                multiline
              />

              {claimStatus === 'CLARIFICATION_REQUESTED' && (
                <View style={styles.clarBox}>
                  <Text style={styles.clarLabel}>
                    Clarification Response Note (sent on resubmit)
                  </Text>
                  <TextInput
                    style={[styles.textInput, { borderColor: '#FCD34D', backgroundColor: '#FFFFFF' }]}
                    value={replyComment}
                    onChangeText={setReplyComment}
                    placeholder="Explain updated receipts or line-item adjustments..."
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              )}
            </View>

            {/* Line Items Section Header */}
            <View style={styles.linesSectionHeader}>
              <View style={styles.flex1}>
                <Text style={styles.linesHeading}>Expense Line Items ({lines.length})</Text>
                <Text style={styles.policyNote}>
                  Mileage ({allowMileage ? `Approved @ ${mileageRate}/${mileageUnit}` : 'Locked by Policy'}) •{' '}
                  Per Diem ({allowPerDiem ? `Approved @ ${perDiemRate}/day` : 'Locked by Policy'})
                </Text>
                {(meta.allowanceProfile?.policies || []).length > 0 && (
                  <View style={styles.allowancePillsRow}>
                    {meta.allowanceProfile!.policies!.map((pol) => (
                      <View key={pol.id} style={styles.allowancePillChip}>
                        <Text style={styles.allowancePillText}>
                          {pol.name}: {formatExpenseMoney(pol.remaining_amount, pol.currency || baseCurrency)} left
                          {pol.per_transaction_limit !== null &&
                          pol.per_transaction_limit !== undefined
                            ? ` (Max ${formatExpenseMoney(
                                pol.per_transaction_limit,
                                pol.currency || baseCurrency
                              )}/tx)`
                            : ''}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
              <TouchableOpacity
                style={styles.addLineBtn}
                onPress={() =>
                  setLines((prev) => [
                    ...prev,
                    makeEmptyLine(baseCurrency, activeCategories[0]?.id ? String(activeCategories[0].id) : ''),
                  ])
                }
              >
                <Plus size={14} color="#FFFFFF" />
                <Text style={styles.addLineBtnText}>Add Expense Line</Text>
              </TouchableOpacity>
            </View>

            {/* Expense Lines */}
            {lines.map((line, index) => {
              const projectTasks = (meta.tasks || []).filter(
                (t) => line.project_id && Number(t.project_id) === Number(line.project_id)
              );
              const taskOptions: SelectOptionItem[] = [
                {
                  value: '',
                  label: line.project_id ? 'Select Task' : 'Select project first',
                },
                ...projectTasks.map((t) => ({
                  value: String(t.id),
                  label: t.task_code ? `${t.task_code} — ${t.title}` : t.title,
                })),
              ];
              const lineEval = evaluationByTempId.get(line.tempId) || {
                tempId: line.tempId,
                lineNum: index + 1,
                dateError: '',
                amountError: '',
                fxError: '',
                hasInvalidNumber: false,
                hasValidationError: false,
                baseAmount: 0,
                warnings: [],
                isOverLimit: false,
              };
              const baseAmt = lineEval.baseAmount;

              return (
                <View
                  key={line.tempId}
                  style={[
                    styles.lineCard,
                    lineEval.hasValidationError && styles.lineCardError,
                    !lineEval.hasValidationError && lineEval.isOverLimit && styles.lineCardWarn,
                  ]}
                >
                  <View style={styles.lineCardTop}>
                    <View style={styles.lineBadgeRow}>
                      <View style={styles.lineNumPill}>
                        <Text style={styles.lineNumText}>Line #{index + 1}</Text>
                      </View>
                      <View style={{ minWidth: 160, flex: 1 }}>
                        <OptionSelectField
                          value={line.line_type}
                          options={lineTypeOptions}
                          title={`Line #${index + 1} Type`}
                          onChange={(val) => updateLine(line.tempId, { line_type: val as any })}
                        />
                      </View>
                      {lineEval.isOverLimit && (
                        <View style={styles.policyBreachPill}>
                          <AlertTriangle size={10} color="#92400E" />
                          <Text style={styles.policyBreachPillText}>Policy Breach</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.lineBaseTrash}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {lineEval.dateError ? (
                          <View style={styles.lineErrorBadge}>
                            <Text style={styles.lineErrorBadgeText}>Future Date Blocked</Text>
                          </View>
                        ) : null}
                        {lineEval.hasInvalidNumber ? (
                          <View style={styles.lineErrorBadge}>
                            <Text style={styles.lineErrorBadgeText}>Invalid Amount</Text>
                          </View>
                        ) : (
                          <Text style={styles.baseAmtLabel}>
                            Base: {formatExpenseMoney(baseAmt, baseCurrency)}
                          </Text>
                        )}
                      </View>
                      {lines.length > 1 && (
                        <TouchableOpacity
                          onPress={() =>
                            setLines((prev) => prev.filter((x) => x.tempId !== line.tempId))
                          }
                          style={styles.trashBtn}
                        >
                          <Trash2 size={15} color="#E11D48" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={styles.flex1}>
                      <Text style={styles.subLabel}>EXPENSE DATE *</Text>
                      <DateTimePickerField
                        mode="date"
                        value={line.expense_date}
                        onChange={(d) => updateLine(line.tempId, { expense_date: d })}
                      />
                      {lineEval.dateError ? (
                        <Text style={styles.fieldErrorText}>{lineEval.dateError}</Text>
                      ) : null}
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.subLabel}>CATEGORY *</Text>
                      <OptionSelectField
                        value={line.category_id}
                        options={categoryOptions}
                        placeholder="Select Category"
                        title="Select Expense Category"
                        searchable
                        onChange={(v) => updateLine(line.tempId, { category_id: v })}
                      />
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={styles.flex1}>
                      <Text style={styles.subLabel}>PROJECT (OPTIONAL)</Text>
                      <OptionSelectField
                        value={line.project_id}
                        options={projectOptions}
                        placeholder="No Project"
                        title="Select Project"
                        searchable
                        onChange={(v) => updateLine(line.tempId, { project_id: v })}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.subLabel}>TASK (OPTIONAL)</Text>
                      <OptionSelectField
                        value={line.task_id}
                        options={taskOptions}
                        disabled={!line.project_id}
                        placeholder={line.project_id ? 'Select Task' : 'Select project first'}
                        title="Select Task"
                        searchable
                        onChange={(v) => updateLine(line.tempId, { task_id: v })}
                      />
                    </View>
                  </View>

                  {/* Line Type Specific Fields matching ExpenseClaimFormPage */}
                  {line.line_type === 'MILEAGE' ? (
                    <View style={styles.mileageBox}>
                      <View style={styles.twoCol}>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>DISTANCE ({mileageUnit}) *</Text>
                          <TextInput
                            style={[
                              styles.textInput,
                              styles.whiteBg,
                              lineEval.amountError && styles.textInputError,
                            ]}
                            keyboardType="decimal-pad"
                            value={line.distance_units}
                            onChangeText={(v) => updateLine(line.tempId, { distance_units: v })}
                            placeholder="e.g. 42.5"
                            placeholderTextColor="#94A3B8"
                          />
                          {lineEval.amountError ? (
                            <Text style={styles.fieldErrorText}>{lineEval.amountError}</Text>
                          ) : null}
                        </View>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>COMPUTED ({baseCurrency})</Text>
                          <View style={styles.readOnlyField}>
                            <Text style={styles.readOnlyText}>{line.amount || '0.00'}</Text>
                          </View>
                        </View>
                      </View>
                      <View style={styles.twoCol}>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>ORIGIN</Text>
                          <TextInput
                            style={[styles.textInput, styles.whiteBg]}
                            value={line.origin_location}
                            onChangeText={(v) => updateLine(line.tempId, { origin_location: v })}
                            placeholder="Office HQ"
                            placeholderTextColor="#94A3B8"
                          />
                        </View>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>DESTINATION</Text>
                          <TextInput
                            style={[styles.textInput, styles.whiteBg]}
                            value={line.destination_location}
                            onChangeText={(v) =>
                              updateLine(line.tempId, { destination_location: v })
                            }
                            placeholder="Client Site"
                            placeholderTextColor="#94A3B8"
                          />
                        </View>
                      </View>
                    </View>
                  ) : line.line_type === 'PER_DIEM' ? (
                    <View style={styles.perDiemBox}>
                      <Text style={styles.subLabel}>NUMBER OF DAYS *</Text>
                      <TextInput
                        style={[
                          styles.textInput,
                          styles.whiteBg,
                          lineEval.amountError && styles.textInputError,
                        ]}
                        keyboardType="decimal-pad"
                        value={line.per_diem_days}
                        onChangeText={(v) => updateLine(line.tempId, { per_diem_days: v })}
                        placeholder="e.g. 3"
                        placeholderTextColor="#94A3B8"
                      />
                      {lineEval.amountError ? (
                        <Text style={styles.fieldErrorText}>{lineEval.amountError}</Text>
                      ) : null}
                      <View style={styles.twoCol}>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>APPROVED DAILY RATE</Text>
                          <View style={styles.readOnlyField}>
                            <Text style={styles.readOnlySubText}>
                              {baseCurrency} {perDiemRate.toFixed(2)} / day
                            </Text>
                          </View>
                        </View>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>COMPUTED TOTAL</Text>
                          <View style={styles.readOnlyField}>
                            <Text style={styles.readOnlyText}>
                              {baseCurrency} {line.amount || '0.00'}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>
                  ) : (
                    <>
                      <Text style={styles.subLabel}>MERCHANT / VENDOR</Text>
                      <TextInput
                        style={styles.textInput}
                        value={line.merchant_name}
                        onChangeText={(v) => updateLine(line.tempId, { merchant_name: v })}
                        placeholder="e.g. Uber, Hilton, AWS"
                        placeholderTextColor="#94A3B8"
                      />
                      <View style={styles.threeCol}>
                        <View style={{ width: 96 }}>
                          <Text style={styles.subLabel}>CURRENCY</Text>
                          <OptionSelectField
                            value={line.currency}
                            options={currencyOptions}
                            title="Currency"
                            onChange={(v) => updateLine(line.tempId, { currency: v })}
                          />
                        </View>
                        <View style={styles.flex1}>
                          <Text style={styles.subLabel}>AMOUNT *</Text>
                          <TextInput
                            style={[
                              styles.textInput,
                              { fontWeight: '700' },
                              lineEval.amountError && styles.textInputError,
                            ]}
                            keyboardType="decimal-pad"
                            value={line.amount}
                            onChangeText={(v) => updateLine(line.tempId, { amount: v })}
                            placeholder="0.00"
                            placeholderTextColor="#94A3B8"
                          />
                          {lineEval.amountError ? (
                            <Text style={styles.fieldErrorText}>{lineEval.amountError}</Text>
                          ) : null}
                        </View>
                        <View style={{ width: 95 }}>
                          <Text style={styles.subLabel}>FX ({baseCurrency})</Text>
                          <TextInput
                            style={[styles.textInput, lineEval.fxError && styles.textInputError]}
                            keyboardType="decimal-pad"
                            value={line.fx_rate}
                            onChangeText={(v) => updateLine(line.tempId, { fx_rate: v })}
                            placeholder="1"
                            placeholderTextColor="#94A3B8"
                          />
                          {lineEval.fxError ? (
                            <Text style={styles.fieldErrorText}>{lineEval.fxError}</Text>
                          ) : null}
                        </View>
                      </View>
                    </>
                  )}

                  <Text style={styles.subLabel}>DESCRIPTION *</Text>
                  <TextInput
                    style={styles.textInput}
                    value={line.description}
                    onChangeText={(v) => updateLine(line.tempId, { description: v })}
                    placeholder="Describe the expense item..."
                    placeholderTextColor="#94A3B8"
                  />

                  <TouchableOpacity
                    style={styles.billableRow}
                    activeOpacity={0.7}
                    onPress={() => updateLine(line.tempId, { is_billable: !line.is_billable })}
                  >
                    {line.is_billable ? (
                      <CheckSquare size={18} color="#2563EB" />
                    ) : (
                      <Square size={18} color="#94A3B8" />
                    )}
                    <Text style={styles.billableText}>Billable to Client</Text>
                  </TouchableOpacity>

                  {/* Receipts Attachment */}
                  <Text style={styles.subLabel}>RECEIPT ATTACHMENT (JPG, PNG, PDF)</Text>
                  <View style={styles.receiptActionRow}>
                    <TouchableOpacity
                      style={styles.attachDashedBtn}
                      disabled={uploadingLineId === line.tempId}
                      onPress={() => handleUploadReceipt(line.tempId)}
                    >
                      {uploadingLineId === line.tempId ? (
                        <ActivityIndicator size="small" color="#1D4ED8" />
                      ) : (
                        <>
                          <Paperclip size={14} color="#1D4ED8" />
                          <Text style={styles.attachDashedText}>Attach Receipt</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>

                  {line.receipts.map((rec, rIdx) => (
                    <View key={rec.id} style={styles.receiptChipRow}>
                      <TouchableOpacity
                        style={styles.flex1}
                        onPress={() =>
                          setPreviewModal({
                            receipts: line.receipts,
                            initialIndex: rIdx,
                            lineItem: {
                              ...line,
                              base_amount: baseAmt,
                            },
                          })
                        }
                      >
                        <Text style={styles.receiptChipName} numberOfLines={1}>
                          {rec.file_name}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleRemoveReceipt(line.tempId, rec.id)}>
                        <X size={14} color="#64748B" />
                      </TouchableOpacity>
                    </View>
                  ))}

                  {line.duplicateMatches.length > 0 && (
                    <View style={styles.lineDupWarn}>
                      <AlertTriangle size={12} color="#E11D48" />
                      <Text style={styles.lineDupText}>
                        Duplicate match:{' '}
                        {line.duplicateMatches
                          .map((m) => m.claim_code || `Claim #${m.claim_id}`)
                          .join(', ')}
                      </Text>
                    </View>
                  )}

                  {lineEval.warnings.length > 0 && (
                    <View style={styles.linePolicyWarnBox}>
                      <AlertTriangle size={14} color="#D97706" style={{ marginTop: 1 }} />
                      <View style={styles.flex1}>
                        <Text style={styles.linePolicyWarnTitle}>
                          {lineEval.isOverLimit
                            ? 'Allowance / Policy Breach Warning'
                            : 'Policy Requirement Notice'}
                        </Text>
                        <Text style={styles.linePolicyWarnBody}>
                          {lineEval.warnings.join(' • ')}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}

            {/* Pre-Submit Policy Breach / Warnings Summary */}
            {policyAlerts.length > 0 && (
              <View style={styles.summaryPolicyCard}>
                <AlertTriangle size={16} color="#D97706" style={{ marginTop: 2 }} />
                <View style={styles.flex1}>
                  <Text style={styles.summaryPolicyTitle}>
                    {hasPolicyBreach
                      ? 'Policy Breach Detected Before Submit'
                      : 'Policy Warnings Detected'}
                  </Text>
                  {policyAlerts.map((alert) => (
                    <Text key={alert.tempId} style={styles.summaryPolicyLine}>
                      • <Text style={{ fontWeight: '800' }}>Line #{alert.lineNum}:</Text>{' '}
                      {alert.warnings.join('; ')}
                    </Text>
                  ))}
                  <Text style={styles.summaryPolicyHint}>
                    Submitting this claim will attach a policy breach flag for Manager &amp;
                    Finance review.
                  </Text>
                </View>
              </View>
            )}
          </ScrollView>
        )}

        {/* Footer Totals & Submit Bar matching web ExpenseClaimFormPage */}
        <View style={[styles.footerBar, { paddingBottom: bottomPad }]}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>CLAIM TOTAL ({baseCurrency})</Text>
            <Text style={styles.totalVal}>
              {formatExpenseMoney(totalBaseAmount, baseCurrency)}
            </Text>
          </View>
          {hasInvalidLineErrors && (
            <Text style={styles.footerErrorHint}>
              {hasInvalidLineNumbers
                ? 'Fix invalid or negative line amounts and dates before saving or submitting.'
                : 'Fix future or invalid expense dates before saving or submitting.'}
            </Text>
          )}
          <View style={styles.footerBtns}>
            <TouchableOpacity
              style={[styles.draftBtn, saving && styles.disabledBtn]}
              disabled={saving}
              onPress={() => handleSave(false)}
            >
              <Text style={styles.draftBtnText}>Save as Draft</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitBtn, saving && styles.disabledBtn]}
              disabled={saving}
              onPress={() => handleSave(true)}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Send size={13} color="#FFFFFF" />
                  <Text style={styles.submitBtnText}>
                    {claimStatus === 'CLARIFICATION_REQUESTED'
                      ? 'Save & Resubmit'
                      : 'Submit for Approval'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <ReceiptViewerModal
          visible={Boolean(previewModal)}
          receipts={previewModal?.receipts || []}
          initialIndex={previewModal?.initialIndex || 0}
          lineItem={previewModal?.lineItem || null}
          baseCurrency={baseCurrency}
          onClose={() => setPreviewModal(null)}
        />

        {/* Policy / Allowance Breach Confirmation Modal */}
        <Modal
          visible={policyConfirmOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setPolicyConfirmOpen(false)}
        >
          <View style={styles.policyConfirmOverlay}>
            <View style={styles.policyConfirmCard}>
              <View style={styles.policyConfirmHeader}>
                <View style={styles.policyConfirmIcon}>
                  <AlertTriangle size={18} color="#D97706" />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.policyConfirmTitle}>
                    {hasPolicyBreach
                      ? 'Confirm Submit Above Allowance?'
                      : 'Confirm Submit with Policy Notice?'}
                  </Text>
                  <Text style={styles.policyConfirmSub}>
                    One or more line items trigger a company expense policy warning:
                  </Text>
                </View>
              </View>

              <ScrollView style={styles.policyConfirmList}>
                {policyAlerts.map((alert) => (
                  <Text key={alert.tempId} style={styles.policyConfirmItem}>
                    <Text style={{ fontWeight: '800' }}>Line #{alert.lineNum}: </Text>
                    {alert.warnings.join('; ')}
                  </Text>
                ))}
              </ScrollView>

              <View style={styles.policyConfirmActions}>
                <TouchableOpacity
                  style={styles.policyConfirmBackBtn}
                  onPress={() => setPolicyConfirmOpen(false)}
                >
                  <Text style={styles.policyConfirmBackText}>Go Back &amp; Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.policyConfirmGoBtn, saving && styles.disabledBtn]}
                  disabled={saving}
                  onPress={async () => {
                    setPolicyConfirmOpen(false);
                    await executeSave(true);
                  }}
                >
                  <Text style={styles.policyConfirmGoText}>Submit with Policy Flag</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  whiteBg: { backgroundColor: '#FFFFFF' },
  pageRoot: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  pageTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0F172A',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  backBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  loaderCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loaderText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  scrollPad: {
    padding: 14,
    paddingBottom: 28,
    gap: 12,
  },
  dupAlertCard: {
    flexDirection: 'row',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  dupAlertTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#881337',
  },
  dupAlertBody: {
    fontSize: 11.5,
    color: '#BE123C',
    marginTop: 2,
    lineHeight: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 6,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.4,
    marginTop: 6,
  },
  subLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.4,
    marginTop: 8,
    marginBottom: 4,
  },
  reqStar: {
    color: '#F43F5E',
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  textArea: {
    minHeight: 62,
    textAlignVertical: 'top',
  },
  clarBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: 6,
  },
  clarLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#78350F',
  },
  linesSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 4,
  },
  linesHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  policyNote: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  addLineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0F172A',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  addLineBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  lineCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  lineCardTop: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  lineBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lineNumPill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  lineNumText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  lineBaseTrash: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  baseAmtLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  trashBtn: {
    padding: 5,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  threeCol: {
    flexDirection: 'row',
    gap: 8,
  },
  mileageBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 246, 255, 0.75)',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  perDiemBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(238, 242, 255, 0.75)',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  readOnlyField: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  readOnlyText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  readOnlySubText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#334155',
  },
  billableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    marginBottom: 4,
  },
  billableText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#334155',
  },
  receiptActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  attachDashedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#60A5FA',
    backgroundColor: 'rgba(239, 246, 255, 0.7)',
  },
  attachDashedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  receiptChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  receiptChipName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  lineDupWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  lineDupText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E11D48',
    flex: 1,
  },
  footerBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  totalVal: {
    fontSize: 20,
    fontWeight: '900',
    color: '#0F172A',
  },
  footerBtns: {
    flexDirection: 'row',
    gap: 10,
  },
  draftBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  draftBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  submitBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#0056CF',
  },
  submitBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabledBtn: {
    opacity: 0.55,
  },
  allowancePillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 6,
  },
  allowancePillChip: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  allowancePillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E40AF',
  },
  lineCardError: {
    borderColor: '#FDA4AF',
  },
  lineCardWarn: {
    borderColor: '#FCD34D',
  },
  policyBreachPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  policyBreachPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#92400E',
  },
  lineErrorBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FFE4E6',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  lineErrorBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#BE123C',
  },
  textInputError: {
    borderColor: '#F43F5E',
    backgroundColor: 'rgba(255, 241, 242, 0.5)',
    color: '#BE123C',
  },
  fieldErrorText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#E11D48',
    marginTop: 4,
  },
  linePolicyWarnBox: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  linePolicyWarnTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#78350F',
  },
  linePolicyWarnBody: {
    fontSize: 11,
    color: '#92400E',
    marginTop: 2,
    lineHeight: 15,
  },
  summaryPolicyCard: {
    flexDirection: 'row',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  summaryPolicyTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#78350F',
    marginBottom: 4,
  },
  summaryPolicyLine: {
    fontSize: 11.5,
    color: '#92400E',
    lineHeight: 16,
  },
  summaryPolicyHint: {
    fontSize: 11,
    fontWeight: '600',
    color: '#B45309',
    marginTop: 5,
  },
  footerErrorHint: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E11D48',
  },
  policyConfirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  policyConfirmCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  policyConfirmHeader: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  policyConfirmIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  policyConfirmTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  policyConfirmSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  policyConfirmList: {
    maxHeight: 180,
    borderRadius: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 10,
  },
  policyConfirmItem: {
    fontSize: 12,
    color: '#78350F',
    marginBottom: 4,
    lineHeight: 17,
  },
  policyConfirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  policyConfirmBackBtn: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  policyConfirmBackText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  policyConfirmGoBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#D97706',
  },
  policyConfirmGoText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
