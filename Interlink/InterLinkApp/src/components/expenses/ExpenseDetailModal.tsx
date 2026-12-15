import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Check,
  X,
  HelpCircle,
  AlertTriangle,
  Copy,
  Paperclip,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  Send,
  FileText,
  CheckSquare,
  Square,
} from 'lucide-react-native';
import {
  getExpenseClaimById,
  submitExpenseClaim,
  replyExpenseClarification,
  approveExpenseClaim,
  rejectExpenseClaim,
  requestExpenseClarification,
  financeVerifyClaim,
  formatExpenseMoney,
  resolveExpenseReceiptUrl,
  ExpenseClaim,
  ExpenseReceipt,
  ExpenseLineItem,
} from '../../api/expenseApi';
import { ClaimStatusBadge, ReimbursementStatusBadge } from './ExpenseUiShared';
import { ReceiptViewerModal } from './ReceiptViewerModal';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';

interface ExpenseDetailModalProps {
  claimId: number | null;
  onClose: () => void;
  onEditClaim: (claimId: number) => void;
  onUpdated: () => void;
}

export const ExpenseDetailModal: React.FC<ExpenseDetailModalProps> = ({
  claimId,
  onClose,
  onEditClaim,
  onUpdated,
}) => {
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin } = usePermissionStore();

  const role = (user?.role || '').toLowerCase();
  const isAdmin =
    role === 'admin' ||
    role === 'super admin' ||
    role === 'super_admin' ||
    role === 'developer' ||
    isPermAdmin;

  const [activeId, setActiveId] = useState<number | null>(claimId);
  const [claim, setClaim] = useState<ExpenseClaim | null>(null);
  const [loading, setLoading] = useState(false);

  const [selectedReceiptIdx, setSelectedReceiptIdx] = useState(0);
  const [resolvedUrl, setResolvedUrl] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const [fullViewerModal, setFullViewerModal] = useState<{
    receipts: ExpenseReceipt[];
    initialIndex: number;
    lineItem: ExpenseLineItem | null;
  } | null>(null);

  const [actionComment, setActionComment] = useState('');
  const [clarifyReply, setClarifyReply] = useState('');
  const [overrideDup, setOverrideDup] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setActiveId(claimId);
    setSelectedReceiptIdx(0);
    setZoom(1);
    setRotation(0);
    setActionComment('');
    setClarifyReply('');
    setOverrideDup(false);
  }, [claimId]);

  const loadClaim = useCallback(async () => {
    if (!activeId) return;
    setLoading(true);
    try {
      const res = await getExpenseClaimById(activeId);
      const loaded = res.claim || (res.data as any)?.claim || null;
      if (res.success && loaded) {
        setClaim(loaded);
      } else {
        setClaim(null);
      }
    } catch {
      Alert.alert('Error', 'Failed to load expense claim');
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    if (activeId) loadClaim();
    else setClaim(null);
  }, [activeId, loadClaim]);

  const allReceipts = claim?.receipts || [];
  const activeReceipt = allReceipts[selectedReceiptIdx] || allReceipts[0] || null;
  const activeExt = activeReceipt
    ? (activeReceipt.file_name || '').split('.').pop()?.toLowerCase() || ''
    : '';
  const activeIsPdf = Boolean(
    activeReceipt &&
      (activeExt === 'pdf' || (activeReceipt.mime_type || '').includes('pdf'))
  );

  useEffect(() => {
    let alive = true;
    const resolve = async () => {
      if (!activeReceipt?.file_path) {
        if (alive) setResolvedUrl('');
        return;
      }
      const u = await resolveExpenseReceiptUrl(activeReceipt.file_path);
      if (alive) setResolvedUrl(u);
    };
    resolve();
    return () => {
      alive = false;
    };
  }, [activeReceipt?.file_path]);

  const visible = Boolean(activeId);
  if (!visible) return null;

  const isOwner = Boolean(claim && Number(claim.user_id) === Number(user?.id));
  const activeStep = (claim?.approval_steps || []).find((s) => s.status === 'ACTIVE');
  const canActOnStep = Boolean(
    activeStep &&
      (isAdmin ||
        Number(activeStep.assigned_user_id) === Number(user?.id) ||
        (activeStep.assigned_user_type_id &&
          Number(activeStep.assigned_user_type_id) === Number((user as any)?.user_type_id)) ||
        (activeStep.approver_type === 'FINANCE_REVIEWER' &&
          hasPermission('expense_finance', 'write')))
  );
  const isFinanceStage = Boolean(
    claim &&
      claim.status === 'FINANCE_REVIEW' &&
      (isAdmin || hasPermission('expense_finance', 'write'))
  );

  const auditHistory = claim?.audit_history || claim?.history || [];

  const handleSubmitDraft = async () => {
    if (!claim) return;
    setBusy(true);
    try {
      const res = await submitExpenseClaim(claim.id);
      if (res.success) {
        Alert.alert('Submitted', 'Claim submitted for approval');
        loadClaim();
        onUpdated();
      } else {
        Alert.alert('Notice', res.message || 'Submit failed');
      }
    } catch {
      Alert.alert('Error', 'Submit failed');
    } finally {
      setBusy(false);
    }
  };

  const handleClarifyReply = async () => {
    if (!claim || !clarifyReply.trim()) {
      Alert.alert('Required', 'Enter your response');
      return;
    }
    setBusy(true);
    try {
      const res = await replyExpenseClarification(claim.id, { comment: clarifyReply.trim() });
      if (res.success) {
        Alert.alert('Sent', 'Clarification reply submitted');
        setClarifyReply('');
        loadClaim();
        onUpdated();
      } else {
        Alert.alert('Notice', res.message || 'Failed to send reply');
      }
    } catch {
      Alert.alert('Error', 'Failed to send reply');
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (type: 'finance_approve' | 'approve' | 'reject' | 'clarify') => {
    if (!claim) return;
    if ((type === 'reject' || type === 'clarify') && !actionComment.trim()) {
      Alert.alert(
        'Comment Required',
        'Please enter a comment before rejecting or requesting clarification.'
      );
      return;
    }
    setBusy(true);
    try {
      let res: any;
      if (type === 'finance_approve') {
        res = await financeVerifyClaim(claim.id, {
          comment: actionComment.trim() || null,
          override_duplicate: overrideDup,
          override_reason: overrideDup ? actionComment.trim() || 'Verified by Finance' : null,
        });
      } else if (type === 'approve') {
        res = await approveExpenseClaim(claim.id, { comment: actionComment.trim() || null });
      } else if (type === 'reject') {
        res = await rejectExpenseClaim(claim.id, { comment: actionComment.trim() });
      } else {
        res = await requestExpenseClarification(claim.id, { comment: actionComment.trim() });
      }

      if (res.success) {
        setActionComment('');
        loadClaim();
        onUpdated();
      } else {
        Alert.alert('Notice', res.message || 'Action failed');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.pageRoot, { paddingTop: Math.max(insets.top, 8) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Navigation Header matching ExpenseDetailPage.jsx */}
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={onClose}>
            <ArrowLeft size={16} color="#475569" />
            <Text style={styles.backText}>Back</Text>
          </TouchableOpacity>

          {claim && isOwner && ['DRAFT', 'CLARIFICATION_REQUESTED'].includes(claim.status) && (
            <View style={styles.ownerActions}>
              <TouchableOpacity
                style={styles.editBtn}
                onPress={() => {
                  onClose();
                  onEditClaim(claim.id);
                }}
              >
                <Text style={styles.editBtnText}>Edit Lines &amp; Receipts</Text>
              </TouchableOpacity>
              {claim.status === 'DRAFT' && (
                <TouchableOpacity
                  style={styles.submitGreenBtn}
                  disabled={busy}
                  onPress={handleSubmitDraft}
                >
                  <Text style={styles.submitGreenText}>Submit Claim</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {loading ? (
          <View style={styles.loaderCenter}>
            <ActivityIndicator size="large" color="#0056CF" />
            <Text style={styles.loaderSub}>Loading expense claim &amp; receipts...</Text>
          </View>
        ) : !claim ? (
          <View style={styles.loaderCenter}>
            <Text style={styles.notFoundTitle}>Expense claim not found or access denied.</Text>
            <TouchableOpacity style={styles.backHomeBtn} onPress={onClose}>
              <Text style={styles.submitGreenText}>Back to My Expenses</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: Math.max(insets.bottom, 20) + 16 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {/* Title + Badges Header Block */}
            <View style={styles.headerBlock}>
              <View style={styles.badgesRow}>
                <View style={styles.codeBadge}>
                  <Text style={styles.codeBadgeText}>{claim.claim_code}</Text>
                </View>
                <ClaimStatusBadge status={claim.status} />
                <ReimbursementStatusBadge status={claim.reimbursement_status} />
              </View>
              <Text style={styles.claimTitle}>{claim.title}</Text>
              <Text style={styles.claimSubMeta}>
                Claimant: <Text style={styles.boldDark}>{claim.claimant_name || 'Employee'}</Text>
                {claim.department_name ? ` • ${claim.department_name}` : ''}
                {claim.matched_rule_name ? ` • Rule: ${claim.matched_rule_name}` : ''}
              </Text>
              {claim.description ? (
                <Text style={styles.claimDesc}>{claim.description}</Text>
              ) : null}
            </View>

            {/* 4-cell Totals & Payout Info */}
            <View style={styles.summaryGrid}>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLbl}>CLAIMED TOTAL</Text>
                <Text style={styles.summaryVal}>
                  {formatExpenseMoney(claim.total_base_amount, claim.base_currency)}
                </Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLbl}>APPROVED AMOUNT</Text>
                <Text style={[styles.summaryVal, { color: '#047857' }]}>
                  {Number(claim.approved_base_amount || 0) > 0
                    ? formatExpenseMoney(claim.approved_base_amount, claim.base_currency)
                    : 'Pending'}
                </Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLbl}>PAYMENT REF</Text>
                <Text style={styles.summaryMono}>{claim.payment_reference || '—'}</Text>
              </View>
              <View style={styles.summaryCell}>
                <Text style={styles.summaryLbl}>FLAGS</Text>
                <View style={styles.flagsWrap}>
                  {Boolean(claim.has_duplicate_flags) && (
                    <View style={styles.dupPill}>
                      <Text style={styles.dupPillText}>Duplicate</Text>
                    </View>
                  )}
                  {Boolean(claim.has_policy_warnings) && (
                    <View style={styles.warnPill}>
                      <Text style={styles.warnPillText}>Policy Warn</Text>
                    </View>
                  )}
                  {!claim.has_duplicate_flags && !claim.has_policy_warnings && (
                    <Text style={styles.cleanText}>Clean</Text>
                  )}
                </View>
              </View>
            </View>

            {/* Line Items Section */}
            <View style={styles.card}>
              <Text style={styles.cardHeading}>
                Expense Line Items ({claim.items?.length || 0})
              </Text>
              {(claim.items || []).map((it, idx) => (
                <View key={it.id || idx} style={styles.lineBox}>
                  <View style={styles.lineTop}>
                    <View style={styles.lineLeft}>
                      <View style={styles.lineBadgeRow}>
                        <View style={styles.lineNumPill}>
                          <Text style={styles.lineNumText}>
                            #{it.line_number || idx + 1}
                          </Text>
                        </View>
                        <Text style={styles.lineCat}>{it.category_name || 'Expense'}</Text>
                        <View style={styles.lineTypePill}>
                          <Text style={styles.lineTypeText}>{it.line_type}</Text>
                        </View>
                        {Boolean(it.is_billable) && (
                          <View style={styles.billablePill}>
                            <Text style={styles.billablePillText}>Billable</Text>
                          </View>
                        )}
                      </View>
                    </View>
                    <View style={styles.lineRight}>
                      <Text style={styles.lineAmt}>
                        {formatExpenseMoney(it.base_amount ?? it.amount, claim.base_currency)}
                      </Text>
                      {it.currency !== claim.base_currency && (
                        <Text style={styles.lineOrig}>
                          Orig: {formatExpenseMoney(it.amount, it.currency)} @ {it.fx_rate}
                        </Text>
                      )}
                    </View>
                  </View>

                  {it.description ? (
                    <Text style={styles.lineDesc}>{it.description}</Text>
                  ) : null}

                  <Text style={styles.lineMeta}>
                    Date: {String(it.expense_date || '').slice(0, 10)}
                    {it.merchant_name ? ` • Merchant: ${it.merchant_name}` : ''}
                    {it.project_name
                      ? ` • Project: ${it.project_code || ''} (${it.project_name})`
                      : ''}
                    {it.task_title ? ` • Task: ${it.task_code || it.task_title}` : ''}
                  </Text>

                  {it.line_type === 'MILEAGE' && (
                    <Text style={styles.mileageLineInfo}>
                      {it.distance_units} {it.distance_unit || ''} × {it.rate_applied}
                      {it.origin_location || it.destination_location
                        ? ` (${it.origin_location || '?'} → ${it.destination_location || '?'})`
                        : ''}
                    </Text>
                  )}

                  {it.line_type === 'PER_DIEM' && (
                    <Text style={styles.perDiemLineInfo}>
                      {it.per_diem_days} day(s) × {it.rate_applied}/day
                    </Text>
                  )}

                  {it.policy_warning ? (
                    <View style={styles.inlineWarnBox}>
                      <AlertTriangle size={12} color="#D97706" />
                      <Text style={styles.inlineWarnText}>{it.policy_warning}</Text>
                    </View>
                  ) : null}

                  {it.duplicate_flag && it.duplicate_flag !== 'NONE' ? (
                    <View style={styles.inlineDupBox}>
                      <View style={styles.inlineDupHeader}>
                        <Copy size={12} color="#BE123C" />
                        <Text style={styles.inlineDupTitle}>
                          Duplicate Flag: {it.duplicate_flag.replace(/_/g, ' ')}
                        </Text>
                      </View>
                      {(it.duplicate_details_json || []).map((m, mIdx) => (
                        <TouchableOpacity
                          key={mIdx}
                          onPress={() => {
                            if (m.claim_id) setActiveId(m.claim_id);
                          }}
                        >
                          <Text style={styles.inlineDupMatch}>
                            Matches{' '}
                            <Text style={{ textDecorationLine: 'underline', fontWeight: '800' }}>
                              {m.claim_code || `Claim #${m.claim_id}`}
                            </Text>{' '}
                            ({m.claim_status})
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}

                  {it.receipts && it.receipts.length > 0 && (
                    <View style={styles.lineReceiptsRow}>
                      {it.receipts.map((rec) => {
                        const globalIdx = allReceipts.findIndex((r) => r.id === rec.id);
                        const isSelected = globalIdx === selectedReceiptIdx;
                        return (
                          <TouchableOpacity
                            key={rec.id}
                            style={[styles.lineRecBtn, isSelected && styles.lineRecBtnActive]}
                            onPress={() => {
                              if (globalIdx >= 0) setSelectedReceiptIdx(globalIdx);
                              setZoom(1);
                              setRotation(0);
                              setFullViewerModal({
                                receipts: allReceipts,
                                initialIndex: globalIdx >= 0 ? globalIdx : 0,
                                lineItem: it,
                              });
                            }}
                          >
                            <Paperclip size={11} color={isSelected ? '#FFFFFF' : '#334155'} />
                            <Text
                              style={[
                                styles.lineRecText,
                                isSelected && { color: '#FFFFFF' },
                              ]}
                              numberOfLines={1}
                            >
                              {rec.file_name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              ))}
            </View>

            {/* Clarification Response Box for Claimant */}
            {isOwner && claim.status === 'CLARIFICATION_REQUESTED' && (
              <View style={styles.clarifyCard}>
                <Text style={styles.clarifyCardTitle}>Respond to Clarification Request</Text>
                <TextInput
                  style={styles.clarifyInput}
                  value={clarifyReply}
                  onChangeText={setClarifyReply}
                  placeholder="Provide details or explanation for the reviewer..."
                  placeholderTextColor="#94A3B8"
                  multiline
                />
                <View style={styles.clarifyBtnsRow}>
                  <TouchableOpacity
                    style={styles.clarifySendBtn}
                    disabled={busy}
                    onPress={handleClarifyReply}
                  >
                    <Send size={13} color="#FFFFFF" />
                    <Text style={styles.clarifySendText}>Send Reply &amp; Re-Queue</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.clarifyEditBtn}
                    onPress={() => {
                      onClose();
                      onEditClaim(claim.id);
                    }}
                  >
                    <Text style={styles.clarifyEditText}>Edit Claim Lines / Receipts</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Reviewer / Finance Decision Console */}
            {(canActOnStep || isFinanceStage) &&
              ['IN_REVIEW', 'SUBMITTED', 'FINANCE_REVIEW'].includes(claim.status) && (
                <View style={styles.decisionCard}>
                  <Text style={styles.cardHeading}>
                    {isFinanceStage
                      ? 'Finance Review Decision'
                      : `Approval Decision (${activeStep?.step_label || 'Reviewer'})`}
                  </Text>
                  <TextInput
                    style={styles.decisionInput}
                    value={actionComment}
                    onChangeText={setActionComment}
                    placeholder="Add approval note, clarification question, or rejection reason..."
                    placeholderTextColor="#94A3B8"
                    multiline
                  />
                  {isFinanceStage && Boolean(claim.has_duplicate_flags) && (
                    <TouchableOpacity
                      style={styles.dupOverrideRow}
                      onPress={() => setOverrideDup(!overrideDup)}
                    >
                      {overrideDup ? (
                        <CheckSquare size={17} color="#BE123C" />
                      ) : (
                        <Square size={17} color="#BE123C" />
                      )}
                      <Text style={styles.dupOverrideText}>
                        Confirm &amp; override duplicate receipt flag after verification
                      </Text>
                    </TouchableOpacity>
                  )}

                  <View style={styles.decisionBtnsRow}>
                    <TouchableOpacity
                      style={styles.decApproveBtn}
                      disabled={busy}
                      onPress={() =>
                        handleDecision(isFinanceStage ? 'finance_approve' : 'approve')
                      }
                    >
                      <Check size={13} color="#FFFFFF" />
                      <Text style={styles.decBtnText}>
                        {isFinanceStage ? 'Verify & Approve for Payout' : 'Approve Step'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.decClarifyBtn}
                      disabled={busy}
                      onPress={() => handleDecision('clarify')}
                    >
                      <HelpCircle size={13} color="#FFFFFF" />
                      <Text style={styles.decBtnText}>Request Clarification</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.decRejectBtn}
                      disabled={busy}
                      onPress={() => handleDecision('reject')}
                    >
                      <X size={13} color="#FFFFFF" />
                      <Text style={styles.decBtnText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

            {/* Built-In Receipt Viewer Panel (matches right column of ExpenseDetailPage.jsx) */}
            <View style={styles.viewerPanel}>
              <View style={styles.viewerTopBar}>
                <View style={styles.viewerTitleRow}>
                  <FileText size={14} color="#60A5FA" />
                  <Text style={styles.viewerTitleText}>
                    Receipt Viewer ({allReceipts.length})
                  </Text>
                </View>
                {activeReceipt && (
                  <View style={styles.viewerControls}>
                    {!activeIsPdf && (
                      <>
                        <TouchableOpacity
                          style={styles.viewerToolBtn}
                          onPress={() =>
                            setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
                          }
                        >
                          <ZoomOut size={12} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.viewerToolBtn}
                          onPress={() =>
                            setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))
                          }
                        >
                          <ZoomIn size={12} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.viewerToolBtn}
                          onPress={() => setRotation((r) => (r + 90) % 360)}
                        >
                          <RotateCw size={12} color="#FFFFFF" />
                        </TouchableOpacity>
                      </>
                    )}
                    <TouchableOpacity
                      style={styles.expandBtn}
                      onPress={() =>
                        setFullViewerModal({
                          receipts: allReceipts,
                          initialIndex: selectedReceiptIdx,
                          lineItem:
                            (claim.items || []).find(
                              (it) => it.id === activeReceipt.claim_item_id
                            ) || null,
                        })
                      }
                    >
                      <Maximize2 size={11} color="#FFFFFF" />
                      <Text style={styles.expandBtnText}>Expand</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {!activeReceipt ? (
                <Text style={styles.noReceiptsText}>
                  No receipts attached to this claim.
                </Text>
              ) : (
                <>
                  <View style={styles.viewerStage}>
                    {activeIsPdf ? (
                      <TouchableOpacity
                        style={styles.pdfBox}
                        onPress={() =>
                          setFullViewerModal({
                            receipts: allReceipts,
                            initialIndex: selectedReceiptIdx,
                            lineItem:
                              (claim.items || []).find(
                                (it) => it.id === activeReceipt.claim_item_id
                              ) || null,
                          })
                        }
                      >
                        <FileText size={32} color="#60A5FA" />
                        <Text style={styles.pdfName}>{activeReceipt.file_name}</Text>
                        <Text style={styles.pdfAction}>Tap to open PDF viewer</Text>
                      </TouchableOpacity>
                    ) : resolvedUrl ? (
                      <Image
                        source={{ uri: resolvedUrl }}
                        resizeMode="contain"
                        style={[
                          styles.inlineReceiptImg,
                          {
                            transform: [{ scale: zoom }, { rotate: `${rotation}deg` }],
                          },
                        ]}
                      />
                    ) : (
                      <ActivityIndicator size="small" color="#60A5FA" />
                    )}
                  </View>
                  <View style={styles.viewerFooter}>
                    <Text style={styles.viewerHash} numberOfLines={1}>
                      {activeReceipt.file_name} • SHA-256:{' '}
                      {activeReceipt.sha256_hash
                        ? `${activeReceipt.sha256_hash.slice(0, 14)}...`
                        : '—'}
                    </Text>
                    {allReceipts.length > 1 && (
                      <View style={styles.receiptSwitcher}>
                        {allReceipts.map((r, idx) => (
                          <TouchableOpacity
                            key={r.id}
                            style={[
                              styles.switchBtn,
                              idx === selectedReceiptIdx && styles.switchBtnActive,
                            ]}
                            onPress={() => {
                              setSelectedReceiptIdx(idx);
                              setZoom(1);
                              setRotation(0);
                            }}
                          >
                            <Text
                              style={[
                                styles.switchBtnText,
                                idx === selectedReceiptIdx && { color: '#FFFFFF' },
                              ]}
                            >
                              #{idx + 1}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                </>
              )}
            </View>

            {/* Approval Chain Progress */}
            <View style={styles.card}>
              <Text style={styles.cardHeading}>Approval Chain</Text>
              {(claim.approval_steps || []).length === 0 ? (
                <Text style={styles.emptyChainText}>
                  Approval steps will be generated upon submission.
                </Text>
              ) : (
                (claim.approval_steps || []).map((s) => {
                  const badgeStyle =
                    s.status === 'APPROVED'
                      ? { bg: '#D1FAE5', text: '#065F46' }
                      : s.status === 'ACTIVE'
                        ? { bg: '#DBEAFE', text: '#1E40AF' }
                        : s.status === 'REJECTED'
                          ? { bg: '#FFE4E6', text: '#9F1239' }
                          : s.status === 'CLARIFICATION_REQUESTED'
                            ? { bg: '#FEF3C7', text: '#92400E' }
                            : { bg: '#E2E8F0', text: '#475569' };

                  return (
                    <View key={s.id} style={styles.stepCard}>
                      <View style={styles.flex1}>
                        <Text style={styles.stepTitle}>
                          Step {s.step_order}: {s.step_label || s.approver_type}
                        </Text>
                        <Text style={styles.stepAssigned}>
                          Assigned:{' '}
                          {s.assigned_user_name ||
                            s.assigned_user_type_name ||
                            (s.approver_type === 'FINANCE_REVIEWER'
                              ? 'Finance Team'
                              : 'Auto-skipped')}
                          {s.acted_by_name ? ` • Acted by: ${s.acted_by_name}` : ''}
                        </Text>
                        {s.comment ? (
                          <Text style={styles.stepComment}>"{s.comment}"</Text>
                        ) : null}
                      </View>
                      <View style={[styles.stepBadge, { backgroundColor: badgeStyle.bg }]}>
                        <Text style={[styles.stepBadgeText, { color: badgeStyle.text }]}>
                          {s.status}
                        </Text>
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            {/* Audit History & Comments */}
            <View style={styles.card}>
              <Text style={styles.cardHeading}>Audit History &amp; Comments</Text>
              {auditHistory.length === 0 ? (
                <Text style={styles.emptyChainText}>No audit log entries yet.</Text>
              ) : (
                auditHistory.map((h: any, idx: number) => (
                  <View key={h.id || idx} style={styles.auditRow}>
                    <View style={styles.auditTop}>
                      <View style={styles.auditActorWrap}>
                        <Text style={styles.auditActor}>{h.actor_name || 'System'}</Text>
                        <View style={styles.auditActionPill}>
                          <Text style={styles.auditActionText}>
                            {String(h.action_type || '').replace(/_/g, ' ')}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.auditTime}>
                        {h.created_at ? new Date(h.created_at).toLocaleString() : ''}
                      </Text>
                    </View>
                    {h.comment ? <Text style={styles.auditComment}>{h.comment}</Text> : null}
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        )}

        <ReceiptViewerModal
          visible={Boolean(fullViewerModal)}
          receipts={fullViewerModal?.receipts || []}
          initialIndex={fullViewerModal?.initialIndex || 0}
          lineItem={fullViewerModal?.lineItem || null}
          baseCurrency={claim?.base_currency || 'INR'}
          onClose={() => setFullViewerModal(null)}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  boldDark: { fontWeight: '700', color: '#334155' },
  pageRoot: { flex: 1, backgroundColor: '#F8FAFC' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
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
  },
  backText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  ownerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
  },
  editBtnText: { fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' },
  submitGreenBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#059669',
  },
  submitGreenText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
  loaderCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  loaderSub: { fontSize: 13, color: '#64748B', fontWeight: '600' },
  notFoundTitle: { fontSize: 15, fontWeight: '700', color: '#334155', textAlign: 'center' },
  backHomeBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#2563EB',
  },
  scrollContent: { padding: 14, gap: 14 },
  headerBlock: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 6,
  },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  codeBadge: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  codeBadgeText: { fontSize: 11.5, fontWeight: '900', color: '#FFFFFF' },
  claimTitle: { fontSize: 17, fontWeight: '900', color: '#0F172A', marginTop: 2 },
  claimSubMeta: { fontSize: 11.5, color: '#64748B' },
  claimDesc: { fontSize: 12, color: '#334155', marginTop: 2, lineHeight: 17 },
  summaryGrid: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  summaryCell: { width: '47%' },
  summaryLbl: { fontSize: 10, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.4 },
  summaryVal: { fontSize: 15, fontWeight: '900', color: '#0F172A', marginTop: 3 },
  summaryMono: { fontSize: 12, fontWeight: '700', color: '#1E293B', marginTop: 5 },
  flagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  dupPill: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  dupPillText: { fontSize: 10, fontWeight: '700', color: '#BE123C' },
  warnPill: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  warnPillText: { fontSize: 10, fontWeight: '700', color: '#92400E' },
  cleanText: { fontSize: 12, fontWeight: '700', color: '#059669' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  cardHeading: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  lineBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 6,
  },
  lineTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  lineLeft: { flex: 1 },
  lineRight: { alignItems: 'flex-end' },
  lineBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  lineNumPill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  lineNumText: { fontSize: 10.5, fontWeight: '800', color: '#1D4ED8' },
  lineCat: { fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  lineTypePill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  lineTypeText: { fontSize: 9.5, fontWeight: '700', color: '#334155' },
  billablePill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  billablePillText: { fontSize: 9.5, fontWeight: '700', color: '#047857' },
  lineAmt: { fontSize: 13.5, fontWeight: '900', color: '#0F172A' },
  lineOrig: { fontSize: 10, color: '#64748B', marginTop: 1 },
  lineDesc: { fontSize: 12, color: '#334155', fontWeight: '500' },
  lineMeta: { fontSize: 11, color: '#64748B' },
  mileageLineInfo: { fontSize: 11, fontWeight: '600', color: '#1D4ED8' },
  perDiemLineInfo: { fontSize: 11, fontWeight: '600', color: '#4338CA' },
  inlineWarnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  inlineWarnText: { fontSize: 11, fontWeight: '600', color: '#78350F', flex: 1 },
  inlineDupBox: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    gap: 3,
  },
  inlineDupHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  inlineDupTitle: { fontSize: 11, fontWeight: '800', color: '#881337' },
  inlineDupMatch: { fontSize: 11, color: '#BE123C' },
  lineReceiptsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 2 },
  lineRecBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    maxWidth: 190,
  },
  lineRecBtnActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  lineRecText: { fontSize: 11, fontWeight: '600', color: '#334155', flexShrink: 1 },
  clarifyCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  clarifyCardTitle: { fontSize: 13.5, fontWeight: '800', color: '#78350F' },
  clarifyInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 12,
    padding: 10,
    minHeight: 60,
    fontSize: 12.5,
    color: '#0F172A',
    textAlignVertical: 'top',
  },
  clarifyBtnsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  clarifySendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#D97706',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  clarifySendText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  clarifyEditBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  clarifyEditText: { fontSize: 12, fontWeight: '700', color: '#78350F' },
  decisionCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#BFDBFE',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  decisionInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 10,
    minHeight: 64,
    fontSize: 12.5,
    color: '#0F172A',
    textAlignVertical: 'top',
  },
  dupOverrideRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dupOverrideText: { fontSize: 12, fontWeight: '700', color: '#BE123C', flex: 1 },
  decisionBtnsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  decApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  decClarifyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F59E0B',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  decRejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E11D48',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  decBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  viewerPanel: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  viewerTopBar: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  viewerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  viewerTitleText: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  viewerControls: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  viewerToolBtn: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#1E293B',
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#2563EB',
  },
  expandBtnText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  noReceiptsText: {
    padding: 26,
    textAlign: 'center',
    fontSize: 12,
    color: '#94A3B8',
  },
  viewerStage: {
    backgroundColor: '#020617',
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    overflow: 'hidden',
  },
  inlineReceiptImg: { width: '100%', height: '100%', borderRadius: 6 },
  pdfBox: { alignItems: 'center', gap: 6 },
  pdfName: { fontSize: 12.5, fontWeight: '700', color: '#F8FAFC' },
  pdfAction: { fontSize: 11, fontWeight: '600', color: '#60A5FA' },
  viewerFooter: {
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    padding: 10,
    gap: 8,
  },
  viewerHash: { fontSize: 10.5, color: '#64748B' },
  receiptSwitcher: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  switchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  switchBtnActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  switchBtnText: { fontSize: 11, fontWeight: '700', color: '#334155' },
  emptyChainText: { fontSize: 12, color: '#94A3B8' },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  stepTitle: { fontSize: 12.5, fontWeight: '700', color: '#1E293B' },
  stepAssigned: { fontSize: 11, color: '#64748B', marginTop: 2 },
  stepComment: { fontSize: 11, color: '#334155', fontStyle: 'italic', marginTop: 3 },
  stepBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  stepBadgeText: { fontSize: 10, fontWeight: '800' },
  auditRow: {
    padding: 10,
    borderRadius: 11,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    gap: 4,
  },
  auditTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  auditActorWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  auditActor: { fontSize: 12, fontWeight: '700', color: '#1E293B' },
  auditActionPill: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  auditActionText: { fontSize: 9.5, fontWeight: '700', color: '#334155' },
  auditTime: { fontSize: 10, color: '#94A3B8' },
  auditComment: { fontSize: 11.5, color: '#334155' },
});
