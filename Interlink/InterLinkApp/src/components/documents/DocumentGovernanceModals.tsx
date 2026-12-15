import React, { useState, useEffect, useCallback } from 'react';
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
  KeyboardAvoidingView,
} from 'react-native';
import {
  ArrowLeft,
  X,
  Check,
  CheckCircle2,
  XCircle,
  MessageSquareWarning,
  ShieldCheck,
  ShieldAlert,
  Scale,
  Play,
  RotateCw,
  HardDrive,
  Search,
  Save,
  Droplets,
  UserX,
  Laptop,
  BarChart3,
} from 'lucide-react-native';
import {
  fetchAccessRequestsApi,
  decideAccessRequestApi,
  fetchAccessReviewsApi,
  createAccessReviewCampaignApi,
  fetchAccessReviewItemsApi,
  decideAccessReviewItemApi,
  fetchDocumentApprovalsApi,
  decideDocumentApprovalApi,
  fetchRetentionDashboardApi,
  createRetentionPolicyApi,
  createLegalHoldApi,
  releaseLegalHoldApi,
  triggerGovernanceSweepApi,
  fetchDocAuditLogsApi,
  fetchDlpDashboardApi,
  updateDlpPolicyApi,
  updateSecurityAlertStatusApi,
  revokeUserDocSessionsApi,
  syncMdmDeviceApi,
  fetchClassificationPoliciesApi,
  updateClassificationPolicyApi,
  fetchWatermarkPolicyApi,
  updateWatermarkPolicyApi,
  fetchDocumentReportApi,
  fetchStoragePoliciesApi,
  upsertStoragePolicyApi,
  searchDocumentsApi,
  DocAccessRequestItem,
  DocApprovalWorkflow,
  DocRetentionPolicy,
  DocLegalHold,
  DocItem,
  DocAuditLogItem,
  DocSecurityAlert,
  DocDlpPolicy,
  DocClassificationPolicy,
  DocWatermarkPolicy,
} from '../../api/documentApi';
import { ClassificationBadge, formatBytes } from './docTheme';

export type GovScreenType =
  | null
  | 'access_requests'
  | 'approvals'
  | 'retention'
  | 'audit'
  | 'dlp'
  | 'reports'
  | 'classifications'
  | 'watermark'
  | 'storage_policy';

interface Props {
  activeScreen: GovScreenType;
  companyId: number;
  isAdmin: boolean;
  hasPermission: (mod: string, act?: 'read' | 'write' | 'update' | 'delete') => boolean;
  onClose: () => void;
  onOpenDocument?: (docId: number) => void;
  onPolicySaved?: () => void;
}

const AUDIT_ACTIONS = [
  { value: '', label: 'All Actions' },
  { value: 'view_granted', label: 'View Granted' },
  { value: 'view_denied', label: 'View Denied' },
  { value: 'download_completed', label: 'Download Completed' },
  { value: 'share_created', label: 'Share Created' },
  { value: 'permission_changed', label: 'Permission Changed' },
  { value: 'version_uploaded', label: 'Version Uploaded' },
  { value: 'approval_decision', label: 'Approval Decision' },
  { value: 'legal_hold_placed', label: 'Legal Hold Placed' },
];

const REPORT_TABS = [
  { key: 'storage', label: 'Storage' },
  { key: 'access_history', label: 'Access History' },
  { key: 'sharing', label: 'Sharing' },
  { key: 'expiring', label: 'Expiring' },
  { key: 'pending_approvals', label: 'Approvals' },
  { key: 'version_activity', label: 'Versions' },
  { key: 'classification_inventory', label: 'Classifications' },
  { key: 'security_incidents', label: 'Incidents' },
];

const WATERMARK_TOKENS = [
  '{user_name}',
  '{employee_id}',
  '{company_name}',
  '{email}',
  '{doc_code}',
  '{timestamp}',
  '{ip_address}',
];

export const DocumentGovernanceModals: React.FC<Props> = ({
  activeScreen,
  companyId,
  isAdmin,
  hasPermission,
  onClose,
  onOpenDocument,
  onPolicySaved,
}) => {
  const [loading, setLoading] = useState(false);

  // DOC-12 Access Requests & Reviews
  const [arTab, setArTab] = useState<'incoming' | 'outgoing' | 'reviews'>('incoming');
  const [incoming, setIncoming] = useState<DocAccessRequestItem[]>([]);
  const [outgoing, setOutgoing] = useState<DocAccessRequestItem[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [selectedReviewId, setSelectedReviewId] = useState<number | null>(null);
  const [reviewItems, setReviewItems] = useState<any[]>([]);
  const [newCampaignName, setNewCampaignName] = useState('');

  // DOC-10 Approvals
  const [appFilter, setAppFilter] = useState<'pending' | 'all'>('pending');
  const [workflows, setWorkflows] = useState<DocApprovalWorkflow[]>([]);
  const [noteMap, setNoteMap] = useState<Record<number, string>>({});

  // DOC-15 Retention & Legal Hold
  const [retTab, setRetTab] = useState<'policies' | 'expiring' | 'holds'>('policies');
  const [retPolicies, setRetPolicies] = useState<DocRetentionPolicy[]>([]);
  const [retExpiring, setRetExpiring] = useState<DocItem[]>([]);
  const [retHolds, setRetHolds] = useState<DocLegalHold[]>([]);
  const [allDocsForHold, setAllDocsForHold] = useState<DocItem[]>([]);
  const [polName, setPolName] = useState('');
  const [polDays, setPolDays] = useState('365');
  const [polAction, setPolAction] = useState('archive');
  const [holdMatter, setHoldMatter] = useState('');
  const [holdCaseRef, setHoldCaseRef] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [holdDocId, setHoldDocId] = useState('');

  // DOC-13 Audit Center
  const [auditLogs, setAuditLogs] = useState<DocAuditLogItem[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditOutcome, setAuditOutcome] = useState('');
  const [auditAction, setAuditAction] = useState('');

  // DOC-14 DLP & Security Alerts
  const [dlpTab, setDlpTab] = useState<'alerts' | 'rules' | 'mdm'>('alerts');
  const [dlpAlerts, setDlpAlerts] = useState<DocSecurityAlert[]>([]);
  const [dlpPolicies, setDlpPolicies] = useState<DocDlpPolicy[]>([]);
  const [mdmDevices, setMdmDevices] = useState<any[]>([]);
  const [dlpFilter, setDlpFilter] = useState('all');
  const [mdmDeviceId, setMdmDeviceId] = useState('');
  const [mdmDeviceName, setMdmDeviceName] = useState('');

  // DOC-07 Classifications
  const [clsPolicies, setClsPolicies] = useState<DocClassificationPolicy[]>([]);
  const [savingClsKey, setSavingClsKey] = useState('');

  // DOC-08 Watermark
  const [wmPolicy, setWmPolicy] = useState<DocWatermarkPolicy>({
    enabled: true,
    template_text: '{user_name} ({employee_id}) • {company_name} • {doc_code} • {timestamp}',
    privacy_mask_email: false,
    privacy_mask_ip: true,
    privacy_hide_employee_id: false,
    opacity_percent: 22,
    rotation_deg: -30,
    font_size_px: 14,
    color_hex: '#17365D',
    density: 'medium',
  });
  const [savingWm, setSavingWm] = useState(false);

  // Reports
  const [repTab, setRepTab] = useState('storage');
  const [repRows, setRepRows] = useState<any[]>([]);

  // Storage Quotas & File Policies
  const [stScope, setStScope] = useState('tenant');
  const [stStorageGb, setStStorageGb] = useState('50');
  const [stMaxFileMb, setStMaxFileMb] = useState('50');
  const [stBlocked, setStBlocked] = useState('.exe, .dll, .bat, .cmd, .sh, .ps1');
  const [stAllowed, setStAllowed] = useState('');
  const [stUnsupported, setStUnsupported] = useState('store_no_preview');

  const canManageReviews = isAdmin || hasPermission('document_policies', 'read');
  const canUpdateCls = isAdmin || hasPermission('document_policies', 'update');
  const canWriteRetention = isAdmin || hasPermission('document_retention', 'write');
  const canUpdateRetention = isAdmin || hasPermission('document_retention', 'update');
  const canUpdateDlp = isAdmin || hasPermission('document_audit', 'update');

  const loadScreen = useCallback(async () => {
    if (!activeScreen) return;
    setLoading(true);
    try {
      if (activeScreen === 'access_requests') {
        const res = await fetchAccessRequestsApi(companyId);
        setIncoming(res.incoming || []);
        setOutgoing(res.outgoing || []);
        if (canManageReviews) {
          const r2 = await fetchAccessReviewsApi(companyId).catch(() => null);
          setCampaigns(r2?.campaigns || []);
        }
      } else if (activeScreen === 'approvals') {
        const res = await fetchDocumentApprovalsApi(companyId);
        setWorkflows(res.workflows || []);
      } else if (activeScreen === 'retention') {
        const [d, docs] = await Promise.all([
          fetchRetentionDashboardApi(companyId),
          searchDocumentsApi({ viewMode: 'all' }, companyId).catch(() => null),
        ]);
        setRetPolicies(d.policies || []);
        setRetExpiring(d.expiring || []);
        setRetHolds(d.holds || []);
        setAllDocsForHold(docs?.documents || []);
      } else if (activeScreen === 'audit') {
        const res = await fetchDocAuditLogsApi(
          { q: auditSearch.trim() || undefined, outcome: auditOutcome || undefined, action: auditAction || undefined },
          companyId
        );
        setAuditLogs(res.logs || []);
      } else if (activeScreen === 'dlp') {
        const res = await fetchDlpDashboardApi(companyId);
        setDlpAlerts(res.alerts || []);
        setDlpPolicies(res.policies || []);
        setMdmDevices(res.mdmDevices || []);
      } else if (activeScreen === 'classifications') {
        const res = await fetchClassificationPoliciesApi(companyId);
        setClsPolicies(res.policies || []);
      } else if (activeScreen === 'watermark') {
        const res = await fetchWatermarkPolicyApi(companyId);
        if (res.policy) setWmPolicy(res.policy);
      } else if (activeScreen === 'reports') {
        const res = await fetchDocumentReportApi(repTab, companyId);
        setRepRows(res.rows || []);
      } else if (activeScreen === 'storage_policy') {
        const res = await fetchStoragePoliciesApi(companyId);
        const list = res.policies || [];
        const p = list.find((x: any) => x.scope_type === 'tenant') || list[0];
        if (p) {
          setStScope(p.scope_type || 'tenant');
          setStStorageGb(
            String(Math.max(1, Math.round(Number(p.max_storage_bytes || 0) / (1024 * 1024 * 1024))))
          );
          setStMaxFileMb(
            String(Math.max(1, Math.round(Number(p.max_file_size_bytes || 0) / (1024 * 1024))))
          );
          setStBlocked((p.blocked_extensions || []).join(', '));
          setStAllowed((p.allowed_extensions || []).join(', '));
          setStUnsupported(p.unsupported_handling_mode || 'store_no_preview');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [activeScreen, companyId, canManageReviews, auditSearch, auditOutcome, auditAction, repTab]);

  useEffect(() => {
    if (activeScreen) loadScreen();
  }, [activeScreen, loadScreen]);

  if (!activeScreen) return null;

  const titles: Record<Exclude<GovScreenType, null>, { code: string; title: string }> = {
    access_requests: { code: 'DOC-12', title: 'Access Requests & Periodic Reviews' },
    approvals: { code: 'DOC-10', title: 'Document Approval Center' },
    retention: { code: 'DOC-15', title: 'Retention, Expiry & Legal Hold' },
    audit: { code: 'DOC-13', title: 'Enterprise Document Audit Center' },
    dlp: { code: 'DOC-14', title: 'DLP Policies & Security Alerts' },
    reports: { code: 'REPORT', title: 'Enterprise Document Reports' },
    classifications: { code: 'DOC-07', title: 'Classification Policies' },
    watermark: { code: 'DOC-08', title: 'Dynamic Watermark Settings' },
    storage_policy: { code: 'POLICY', title: 'Storage Quotas & File Policies' },
  };
  const headerMeta = titles[activeScreen];

  return (
    <Modal visible={Boolean(activeScreen)} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalOverlay}
      >
        <View style={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <TouchableOpacity style={styles.backBtn} onPress={onClose}>
              <ArrowLeft size={16} color="#2878C7" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <View style={styles.kickerRow}>
                <View style={styles.codePill}>
                  <Text style={styles.codePillText}>{headerMeta.code}</Text>
                </View>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {headerMeta.title}
                </Text>
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={loadScreen}>
              <RotateCw size={16} color="#2878C7" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            {loading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color="#17365D" />
              </View>
            ) : (
              <>
                {/* ================= DOC-12 ACCESS REQUESTS ================= */}
                {activeScreen === 'access_requests' && (
                  <View style={{ gap: 12 }}>
                    <View style={styles.wrapRow}>
                      <TouchableOpacity
                        style={[styles.tabPill, arTab === 'incoming' && styles.tabPillActive]}
                        onPress={() => setArTab('incoming')}
                      >
                        <Text style={[styles.tabText, arTab === 'incoming' && styles.tabTextActive]}>
                          Approvals ({incoming.filter((r) => r.status === 'pending').length})
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.tabPill, arTab === 'outgoing' && styles.tabPillActive]}
                        onPress={() => setArTab('outgoing')}
                      >
                        <Text style={[styles.tabText, arTab === 'outgoing' && styles.tabTextActive]}>
                          My Requests ({outgoing.length})
                        </Text>
                      </TouchableOpacity>
                      {canManageReviews && (
                        <TouchableOpacity
                          style={[styles.tabPill, arTab === 'reviews' && styles.tabPillActive]}
                          onPress={() => setArTab('reviews')}
                        >
                          <Text style={[styles.tabText, arTab === 'reviews' && styles.tabTextActive]}>
                            Access Reviews ({campaigns.length})
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {arTab === 'incoming' &&
                      (incoming.length === 0 ? (
                        <View style={styles.card}>
                          <Text style={styles.mutedText}>No incoming access requests.</Text>
                        </View>
                      ) : (
                        incoming.map((r) => (
                          <View key={r.id} style={styles.card}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{r.document_title}</Text>
                              <ClassificationBadge level={r.classification_key} />
                            </View>
                            <Text style={styles.mutedText}>
                              Requester: {r.requester_name} ({r.requester_email}) • {r.status}
                            </Text>
                            <Text style={styles.quoteBox}>"{r.justification}"</Text>
                            {r.status === 'pending' && (
                              <View style={styles.rowGap}>
                                <TouchableOpacity
                                  style={[styles.emeraldBtn, { flex: 1 }]}
                                  onPress={async () => {
                                    await decideAccessRequestApi(r.id, 'approve', companyId);
                                    loadScreen();
                                  }}
                                >
                                  <CheckCircle2 size={13} color="#FFFFFF" />
                                  <Text style={styles.btnTextWhite}>Approve</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.roseBtn, { flex: 1 }]}
                                  onPress={async () => {
                                    await decideAccessRequestApi(r.id, 'deny', companyId);
                                    loadScreen();
                                  }}
                                >
                                  <XCircle size={13} color="#FFFFFF" />
                                  <Text style={styles.btnTextWhite}>Deny</Text>
                                </TouchableOpacity>
                              </View>
                            )}
                          </View>
                        ))
                      ))}

                    {arTab === 'outgoing' &&
                      (outgoing.length === 0 ? (
                        <View style={styles.card}>
                          <Text style={styles.mutedText}>No outgoing requests yet.</Text>
                        </View>
                      ) : (
                        outgoing.map((r) => (
                          <View key={r.id} style={styles.card}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{r.document_title}</Text>
                              <Text style={styles.statusUpper}>{r.status}</Text>
                            </View>
                            <Text style={styles.mutedText}>
                              Owner: {r.owner_name} • {r.justification}
                            </Text>
                            {r.status === 'approved' && onOpenDocument && (
                              <TouchableOpacity
                                style={styles.primaryBlueBtn}
                                onPress={() => {
                                  onClose();
                                  onOpenDocument(r.document_id);
                                }}
                              >
                                <Text style={styles.btnTextWhite}>Open Document</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ))
                      ))}

                    {arTab === 'reviews' && (
                      <View style={{ gap: 10 }}>
                        <View style={styles.card}>
                          <Text style={styles.cardTitle}>Create Review Campaign</Text>
                          <TextInput
                            style={styles.input}
                            placeholder="Campaign Name (e.g. Q4 Security Access Review)"
                            value={newCampaignName}
                            onChangeText={setNewCampaignName}
                          />
                          <TouchableOpacity
                            style={styles.primaryBtn}
                            onPress={async () => {
                              if (!newCampaignName.trim()) return;
                              await createAccessReviewCampaignApi(newCampaignName.trim(), companyId);
                              setNewCampaignName('');
                              loadScreen();
                            }}
                          >
                            <Text style={styles.btnTextWhite}>Create Campaign</Text>
                          </TouchableOpacity>
                        </View>
                        {campaigns.map((c) => (
                          <TouchableOpacity
                            key={c.id}
                            style={styles.card}
                            onPress={async () => {
                              setSelectedReviewId(c.id);
                              const itRes = await fetchAccessReviewItemsApi(c.id, companyId);
                              setReviewItems(itRes.items || []);
                            }}
                          >
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{c.campaign_name}</Text>
                              <Text style={styles.linkText}>Inspect</Text>
                            </View>
                            <Text style={styles.mutedText}>{c.status}</Text>
                          </TouchableOpacity>
                        ))}
                        {selectedReviewId &&
                          reviewItems.map((it) => (
                            <View key={it.id} style={[styles.card, { backgroundColor: '#EFF6FF' }]}>
                              <Text style={styles.cardTitle}>
                                {it.document_title} • {it.principal_label}
                              </Text>
                              <Text style={styles.mutedText}>Decision: {it.decision}</Text>
                              {it.decision === 'pending' && (
                                <View style={styles.rowGap}>
                                  <TouchableOpacity
                                    style={[styles.emeraldBtn, { flex: 1 }]}
                                    onPress={async () => {
                                      await decideAccessReviewItemApi(it.id, 'confirm', companyId);
                                      const itRes = await fetchAccessReviewItemsApi(
                                        selectedReviewId,
                                        companyId
                                      );
                                      setReviewItems(itRes.items || []);
                                    }}
                                  >
                                    <Text style={styles.btnTextWhite}>Confirm</Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    style={[styles.roseBtn, { flex: 1 }]}
                                    onPress={async () => {
                                      await decideAccessReviewItemApi(it.id, 'revoke', companyId);
                                      const itRes = await fetchAccessReviewItemsApi(
                                        selectedReviewId,
                                        companyId
                                      );
                                      setReviewItems(itRes.items || []);
                                    }}
                                  >
                                    <Text style={styles.btnTextWhite}>Revoke</Text>
                                  </TouchableOpacity>
                                </View>
                              )}
                            </View>
                          ))}
                      </View>
                    )}
                  </View>
                )}

                {/* ================= DOC-10 APPROVALS ================= */}
                {activeScreen === 'approvals' && (
                  <View style={{ gap: 12 }}>
                    <View style={styles.wrapRow}>
                      <TouchableOpacity
                        style={[styles.tabPill, appFilter === 'pending' && styles.tabPillActive]}
                        onPress={() => setAppFilter('pending')}
                      >
                        <Text
                          style={[styles.tabText, appFilter === 'pending' && styles.tabTextActive]}
                        >
                          Pending ({workflows.filter((w) => w.status === 'pending').length})
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.tabPill, appFilter === 'all' && styles.tabPillActive]}
                        onPress={() => setAppFilter('all')}
                      >
                        <Text style={[styles.tabText, appFilter === 'all' && styles.tabTextActive]}>
                          All ({workflows.length})
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {(appFilter === 'pending'
                      ? workflows.filter((w) => w.status === 'pending')
                      : workflows
                    ).length === 0 ? (
                      <View style={styles.card}>
                        <Text style={styles.mutedText}>No approvals found.</Text>
                      </View>
                    ) : (
                      (appFilter === 'pending'
                        ? workflows.filter((w) => w.status === 'pending')
                        : workflows
                      ).map((wf) => (
                        <View key={wf.id} style={styles.card}>
                          <View style={styles.rowBetween}>
                            <Text style={[styles.cardTitle, { flex: 1 }]}>
                              {wf.document_title || wf.doc_code}
                            </Text>
                            {wf.classification_key && (
                              <ClassificationBadge level={wf.classification_key} />
                            )}
                          </View>
                          <Text style={styles.mutedText}>
                            {wf.doc_code} • By {wf.submitted_by_name || wf.requester_name || 'User'} • Stage{' '}
                            {wf.current_step}/{wf.total_steps} ({wf.status})
                          </Text>

                          {(wf.steps || []).map((st) => (
                            <View
                              key={st.id}
                              style={[
                                styles.stepBox,
                                st.step_order === wf.current_step &&
                                  wf.status === 'pending' && {
                                    borderColor: '#2878C7',
                                    backgroundColor: '#EFF6FF',
                                  },
                              ]}
                            >
                              <View style={styles.rowBetween}>
                                <Text style={styles.stepTitle}>
                                  {st.step_label || `Stage ${st.step_order}`}
                                </Text>
                                <Text style={styles.statusUpper}>{st.status}</Text>
                              </View>
                              <Text style={styles.mutedText}>
                                Approver: {st.approver_name || `User #${st.approver_id}`}
                              </Text>
                              {Boolean(st.decision_note) && (
                                <Text style={styles.quoteBox}>"{st.decision_note}"</Text>
                              )}
                            </View>
                          ))}

                          {wf.status === 'pending' && (
                            <View style={{ gap: 8, marginTop: 4 }}>
                              <TextInput
                                style={styles.input}
                                placeholder="Optional review note or reason..."
                                value={noteMap[wf.id] || ''}
                                onChangeText={(txt) => setNoteMap((m) => ({ ...m, [wf.id]: txt }))}
                              />
                              <View style={styles.wrapRow}>
                                <TouchableOpacity
                                  style={styles.emeraldBtn}
                                  onPress={async () => {
                                    await decideDocumentApprovalApi(
                                      wf.id,
                                      'approved',
                                      noteMap[wf.id] || '',
                                      companyId
                                    );
                                    loadScreen();
                                  }}
                                >
                                  <CheckCircle2 size={13} color="#FFFFFF" />
                                  <Text style={styles.btnTextWhite}>Approve</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={styles.amberBtn}
                                  onPress={async () => {
                                    await decideDocumentApprovalApi(
                                      wf.id,
                                      'changes_requested',
                                      noteMap[wf.id] || '',
                                      companyId
                                    );
                                    loadScreen();
                                  }}
                                >
                                  <MessageSquareWarning size={13} color="#FFFFFF" />
                                  <Text style={styles.btnTextWhite}>Changes</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={styles.roseBtn}
                                  onPress={async () => {
                                    await decideDocumentApprovalApi(
                                      wf.id,
                                      'rejected',
                                      noteMap[wf.id] || '',
                                      companyId
                                    );
                                    loadScreen();
                                  }}
                                >
                                  <XCircle size={13} color="#FFFFFF" />
                                  <Text style={styles.btnTextWhite}>Reject</Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          )}
                        </View>
                      ))
                    )}
                  </View>
                )}

                {/* ================= DOC-15 RETENTION & LEGAL HOLD ================= */}
                {activeScreen === 'retention' && (
                  <View style={{ gap: 12 }}>
                    <View style={styles.wrapRow}>
                      {canUpdateRetention && (
                        <TouchableOpacity
                          style={styles.outlineBtn}
                          onPress={async () => {
                            await triggerGovernanceSweepApi(companyId);
                            Alert.alert('Sweep Done', 'Governance retention sweep executed.');
                            loadScreen();
                          }}
                        >
                          <Play size={13} color="#2878C7" />
                          <Text style={styles.outlineBtnText}>Run Sweep Now</Text>
                        </TouchableOpacity>
                      )}
                      {(['policies', 'expiring', 'holds'] as const).map((t) => (
                        <TouchableOpacity
                          key={t}
                          style={[styles.tabPill, retTab === t && styles.tabPillActive]}
                          onPress={() => setRetTab(t)}
                        >
                          <Text style={[styles.tabText, retTab === t && styles.tabTextActive]}>
                            {t === 'policies'
                              ? `Policies (${retPolicies.length})`
                              : t === 'expiring'
                                ? `Expiring (${retExpiring.length})`
                                : `Holds (${retHolds.filter((h) => h.status === 'active').length})`}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {retTab === 'policies' && (
                      <View style={{ gap: 10 }}>
                        {canWriteRetention && (
                          <View style={styles.card}>
                            <Text style={styles.cardTitle}>Create Retention Policy</Text>
                            <TextInput
                              style={styles.input}
                              placeholder="Policy Name (e.g. 7-Year Tax Records)"
                              value={polName}
                              onChangeText={setPolName}
                            />
                            <TextInput
                              style={styles.input}
                              placeholder="Retention Days (e.g. 365)"
                              keyboardType="number-pad"
                              value={polDays}
                              onChangeText={setPolDays}
                            />
                            <View style={styles.wrapRow}>
                              {['archive', 'delete', 'notify_only'].map((act) => (
                                <TouchableOpacity
                                  key={act}
                                  style={[styles.tabPill, polAction === act && styles.tabPillActive]}
                                  onPress={() => setPolAction(act)}
                                >
                                  <Text
                                    style={[
                                      styles.tabText,
                                      polAction === act && styles.tabTextActive,
                                    ]}
                                  >
                                    {act}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                            <TouchableOpacity
                              style={styles.primaryBtn}
                              onPress={async () => {
                                if (!polName.trim()) return;
                                await createRetentionPolicyApi(
                                  {
                                    name: polName.trim(),
                                    scopeType: 'classification',
                                    scopeValue: 'confidential',
                                    retentionDays: Number(polDays) || 365,
                                    postRetentionAction: polAction,
                                  },
                                  companyId
                                );
                                setPolName('');
                                loadScreen();
                              }}
                            >
                              <Text style={styles.btnTextWhite}>Create Policy</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                        {retPolicies.map((rp) => (
                          <View key={rp.id} style={styles.card}>
                            <Text style={styles.cardTitle}>{rp.name}</Text>
                            <Text style={styles.mutedText}>
                              {rp.retention_days} days • Action: {rp.post_retention_action}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}

                    {retTab === 'expiring' &&
                      (retExpiring.length === 0 ? (
                        <View style={styles.card}>
                          <Text style={styles.mutedText}>No expiring documents.</Text>
                        </View>
                      ) : (
                        retExpiring.map((d) => (
                          <View key={d.id} style={styles.card}>
                            <Text style={styles.cardTitle}>{d.title}</Text>
                            <Text style={styles.mutedText}>
                              {d.doc_code} • Expires:{' '}
                              {d.expires_at ? new Date(d.expires_at).toLocaleDateString() : '—'}
                            </Text>
                          </View>
                        ))
                      ))}

                    {retTab === 'holds' && (
                      <View style={{ gap: 10 }}>
                        {canWriteRetention && (
                          <View style={styles.card}>
                            <View style={styles.rowGap}>
                              <Scale size={14} color="#2878C7" />
                              <Text style={styles.cardTitle}>Place Legal Hold</Text>
                            </View>
                            <TextInput
                              style={styles.input}
                              placeholder="Matter Name *"
                              value={holdMatter}
                              onChangeText={setHoldMatter}
                            />
                            <TextInput
                              style={styles.input}
                              placeholder="Case Reference"
                              value={holdCaseRef}
                              onChangeText={setHoldCaseRef}
                            />
                            <TextInput
                              style={styles.input}
                              placeholder="Reason"
                              value={holdReason}
                              onChangeText={setHoldReason}
                            />
                            {allDocsForHold.length > 0 && (
                              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View style={{ flexDirection: 'row', gap: 6 }}>
                                  {allDocsForHold.slice(0, 12).map((d) => (
                                    <TouchableOpacity
                                      key={d.id}
                                      style={[
                                        styles.tabPill,
                                        holdDocId === String(d.id) && styles.tabPillActive,
                                      ]}
                                      onPress={() =>
                                        setHoldDocId(holdDocId === String(d.id) ? '' : String(d.id))
                                      }
                                    >
                                      <Text
                                        style={[
                                          styles.tabText,
                                          holdDocId === String(d.id) && styles.tabTextActive,
                                        ]}
                                      >
                                        {d.doc_code || d.title}
                                      </Text>
                                    </TouchableOpacity>
                                  ))}
                                </View>
                              </ScrollView>
                            )}
                            <TouchableOpacity
                              style={styles.primaryBtn}
                              onPress={async () => {
                                if (!holdMatter.trim()) return;
                                await createLegalHoldApi(
                                  {
                                    matterName: holdMatter.trim(),
                                    caseReference: holdCaseRef.trim(),
                                    reason: holdReason.trim(),
                                    documentIds: holdDocId ? [Number(holdDocId)] : [],
                                  },
                                  companyId
                                );
                                setHoldMatter('');
                                setHoldCaseRef('');
                                setHoldReason('');
                                setHoldDocId('');
                                loadScreen();
                              }}
                            >
                              <Text style={styles.btnTextWhite}>Place Legal Hold</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                        {retHolds.map((h) => (
                          <View key={h.id} style={styles.card}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{h.matter_name}</Text>
                              <Text style={styles.statusUpper}>{h.status}</Text>
                            </View>
                            <Text style={styles.mutedText}>
                              Ref: {h.case_reference || '—'} • {h.reason || ''}
                            </Text>
                            {h.status === 'active' && canUpdateRetention && (
                              <TouchableOpacity
                                style={styles.outlineBtn}
                                onPress={async () => {
                                  await releaseLegalHoldApi(h.id, companyId);
                                  loadScreen();
                                }}
                              >
                                <Text style={styles.outlineBtnText}>Release Hold</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}

                {/* ================= DOC-13 AUDIT CENTER ================= */}
                {activeScreen === 'audit' && (
                  <View style={{ gap: 12 }}>
                    <View style={styles.card}>
                      <View style={styles.rowGap}>
                        <Search size={14} color="#5B6573" />
                        <TextInput
                          style={[styles.input, { flex: 1 }]}
                          placeholder="Search actor, doc code, title..."
                          value={auditSearch}
                          onChangeText={setAuditSearch}
                        />
                      </View>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                          {['', 'success', 'denied', 'blocked'].map((oc) => (
                            <TouchableOpacity
                              key={oc || 'all'}
                              style={[styles.tabPill, auditOutcome === oc && styles.tabPillActive]}
                              onPress={() => setAuditOutcome(oc)}
                            >
                              <Text
                                style={[styles.tabText, auditOutcome === oc && styles.tabTextActive]}
                              >
                                {oc ? oc.toUpperCase() : 'All Outcomes'}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </ScrollView>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                          {AUDIT_ACTIONS.map((a) => (
                            <TouchableOpacity
                              key={a.value || 'all'}
                              style={[styles.tabPill, auditAction === a.value && styles.tabPillActive]}
                              onPress={() => setAuditAction(a.value)}
                            >
                              <Text
                                style={[
                                  styles.tabText,
                                  auditAction === a.value && styles.tabTextActive,
                                ]}
                              >
                                {a.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </ScrollView>
                    </View>

                    {auditLogs.length === 0 ? (
                      <View style={styles.card}>
                        <Text style={styles.mutedText}>No audit log entries matched.</Text>
                      </View>
                    ) : (
                      auditLogs.slice(0, 60).map((lg) => (
                        <View key={lg.id} style={styles.card}>
                          <View style={styles.rowBetween}>
                            <Text style={styles.cardTitle}>{lg.action}</Text>
                            <Text style={styles.statusUpper}>{lg.outcome}</Text>
                          </View>
                          <Text style={styles.mutedText}>
                            Actor: {lg.actor_name || 'System'} • {lg.doc_code || ''}{' '}
                            {lg.document_title || ''}
                          </Text>
                          <Text style={styles.mutedText}>
                            Trust: {lg.device_trust_status || 'unknown'} • IP:{' '}
                            {lg.ip_address || '—'} •{' '}
                            {lg.created_at ? new Date(lg.created_at).toLocaleString() : ''}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                )}

                {/* ================= DOC-14 DLP & SECURITY ALERTS ================= */}
                {activeScreen === 'dlp' && (
                  <View style={{ gap: 12 }}>
                    <View style={styles.wrapRow}>
                      {(['alerts', 'rules', 'mdm'] as const).map((t) => (
                        <TouchableOpacity
                          key={t}
                          style={[styles.tabPill, dlpTab === t && styles.tabPillActive]}
                          onPress={() => setDlpTab(t)}
                        >
                          <Text style={[styles.tabText, dlpTab === t && styles.tabTextActive]}>
                            {t === 'alerts'
                              ? `Alerts (${dlpAlerts.length})`
                              : t === 'rules'
                                ? `DLP Rules (${dlpPolicies.length})`
                                : `MDM Devices (${mdmDevices.length})`}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {dlpTab === 'alerts' && (
                      <View style={{ gap: 10 }}>
                        <View style={styles.wrapRow}>
                          {['all', 'open', 'investigating', 'resolved'].map((sf) => (
                            <TouchableOpacity
                              key={sf}
                              style={[styles.tabPill, dlpFilter === sf && styles.tabPillActive]}
                              onPress={() => setDlpFilter(sf)}
                            >
                              <Text style={[styles.tabText, dlpFilter === sf && styles.tabTextActive]}>
                                {sf}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        {dlpAlerts
                          .filter((a) => dlpFilter === 'all' || a.status === dlpFilter)
                          .map((al) => (
                            <View key={al.id} style={styles.card}>
                              <View style={styles.rowBetween}>
                                <Text style={styles.cardTitle}>
                                  {al.summary || al.rule_type}
                                </Text>
                                <Text style={styles.statusUpper}>{al.severity}</Text>
                              </View>
                              <Text style={styles.mutedText}>
                                {al.actor_name || ''} • Status: {al.status}
                              </Text>
                              {canUpdateDlp && (
                                <View style={styles.wrapRow}>
                                  <TouchableOpacity
                                    style={styles.emeraldBtn}
                                    onPress={async () => {
                                      await updateSecurityAlertStatusApi(al.id, 'resolved', companyId);
                                      loadScreen();
                                    }}
                                  >
                                    <Text style={styles.btnTextWhite}>Resolve</Text>
                                  </TouchableOpacity>
                                  {Boolean(al.user_id) && (
                                    <TouchableOpacity
                                      style={styles.roseBtn}
                                      onPress={async () => {
                                        await revokeUserDocSessionsApi(al.user_id!, companyId);
                                        Alert.alert('Revoked', 'User viewer sessions revoked.');
                                      }}
                                    >
                                      <UserX size={12} color="#FFFFFF" />
                                      <Text style={styles.btnTextWhite}>Revoke Sessions</Text>
                                    </TouchableOpacity>
                                  )}
                                </View>
                              )}
                            </View>
                          ))}
                      </View>
                    )}

                    {dlpTab === 'rules' &&
                      dlpPolicies.map((dp) => (
                        <View key={dp.id} style={styles.card}>
                          <View style={styles.rowBetween}>
                            <Text style={[styles.cardTitle, { flex: 1 }]}>
                              {dp.display_name || dp.rule_key}
                            </Text>
                            <TouchableOpacity
                              style={[
                                styles.tabPill,
                                Boolean(dp.is_enabled) && {
                                  backgroundColor: '#059669',
                                  borderColor: '#059669',
                                },
                              ]}
                              onPress={async () => {
                                if (!canUpdateDlp) return;
                                await updateDlpPolicyApi(
                                  dp.id,
                                  { is_enabled: dp.is_enabled ? 0 : 1 },
                                  companyId
                                );
                                loadScreen();
                              }}
                            >
                              <Text
                                style={[
                                  styles.tabText,
                                  Boolean(dp.is_enabled) && { color: '#FFFFFF' },
                                ]}
                              >
                                {dp.is_enabled ? 'Enabled' : 'Disabled'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                          <Text style={styles.mutedText}>{dp.description}</Text>
                        </View>
                      ))}

                    {dlpTab === 'mdm' && (
                      <View style={{ gap: 10 }}>
                        {canUpdateDlp && (
                          <View style={styles.card}>
                            <View style={styles.rowGap}>
                              <Laptop size={14} color="#2878C7" />
                              <Text style={styles.cardTitle}>Sync MDM Device</Text>
                            </View>
                            <TextInput
                              style={styles.input}
                              placeholder="Device ID *"
                              value={mdmDeviceId}
                              onChangeText={setMdmDeviceId}
                            />
                            <TextInput
                              style={styles.input}
                              placeholder="Device Name"
                              value={mdmDeviceName}
                              onChangeText={setMdmDeviceName}
                            />
                            <TouchableOpacity
                              style={styles.primaryBtn}
                              onPress={async () => {
                                if (!mdmDeviceId.trim()) return;
                                await syncMdmDeviceApi(
                                  {
                                    deviceId: mdmDeviceId.trim(),
                                    deviceName: mdmDeviceName.trim(),
                                    provider: 'intune',
                                    isManaged: true,
                                    isCompliant: true,
                                  },
                                  companyId
                                );
                                setMdmDeviceId('');
                                setMdmDeviceName('');
                                loadScreen();
                              }}
                            >
                              <Text style={styles.btnTextWhite}>Sync Device</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                        {mdmDevices.map((md, idx) => (
                          <View key={idx} style={styles.card}>
                            <Text style={styles.cardTitle}>
                              {md.device_name || md.device_id}
                            </Text>
                            <Text style={styles.mutedText}>
                              Provider: {md.provider} • Compliant: {md.is_compliant ? 'Yes' : 'No'}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}

                {/* ================= DOC-07 CLASSIFICATION POLICIES ================= */}
                {activeScreen === 'classifications' && (
                  <View style={{ gap: 12 }}>
                    {clsPolicies.map((p) => (
                      <View key={p.level_key} style={styles.card}>
                        <View style={styles.rowBetween}>
                          <View style={styles.rowGap}>
                            <ClassificationBadge level={p.level_key} />
                            <Text style={styles.cardTitle}>{p.display_name}</Text>
                          </View>
                          {canUpdateCls && (
                            <TouchableOpacity
                              style={styles.primaryBtn}
                              disabled={savingClsKey === p.level_key}
                              onPress={async () => {
                                setSavingClsKey(p.level_key);
                                await updateClassificationPolicyApi(p.level_key, p, companyId);
                                setSavingClsKey('');
                                Alert.alert('Saved', `${p.display_name} policy updated.`);
                              }}
                            >
                              <Save size={12} color="#FFFFFF" />
                              <Text style={styles.btnTextWhite}>Save</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        <Text style={styles.mutedText}>{p.description}</Text>
                        <View style={styles.wrapRow}>
                          {(
                            [
                              ['require_watermark', 'Watermark'],
                              ['allow_download_default', 'Allow Download'],
                              ['allow_print_default', 'Allow Print'],
                              ['allow_copy_default', 'Allow Copy'],
                              ['allow_external_share', 'External Share'],
                              ['require_mfa_view', 'MFA to View'],
                              ['force_rendered_preview_only', 'Preview Only'],
                            ] as [keyof DocClassificationPolicy, string][]
                          ).map(([f, lbl]) => {
                            const active = Boolean(p[f]);
                            return (
                              <TouchableOpacity
                                key={String(f)}
                                style={[styles.tabPill, active && styles.tabPillActive]}
                                onPress={() => {
                                  if (!canUpdateCls) return;
                                  setClsPolicies((prev) =>
                                    prev.map((row) =>
                                      row.level_key === p.level_key
                                        ? { ...row, [f]: active ? 0 : 1 }
                                        : row
                                    )
                                  );
                                }}
                              >
                                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                                  {lbl}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                {/* ================= DOC-08 WATERMARK SETTINGS ================= */}
                {activeScreen === 'watermark' && (
                  <View style={styles.card}>
                    <View style={styles.rowBetween}>
                      <View style={styles.rowGap}>
                        <Droplets size={16} color="#2878C7" />
                        <Text style={styles.cardTitle}>Watermark Configuration</Text>
                      </View>
                      <TouchableOpacity
                        style={[
                          styles.tabPill,
                          Boolean(wmPolicy.enabled) && {
                            backgroundColor: '#2878C7',
                            borderColor: '#2878C7',
                          },
                        ]}
                        onPress={() =>
                          setWmPolicy((w) => ({ ...w, enabled: w.enabled ? 0 : 1 }))
                        }
                      >
                        <Text
                          style={[
                            styles.tabText,
                            Boolean(wmPolicy.enabled) && { color: '#FFFFFF' },
                          ]}
                        >
                          {wmPolicy.enabled ? 'Enabled Globally' : 'Disabled'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.fieldLabel}>Watermark Template</Text>
                    <TextInput
                      style={[styles.input, { minHeight: 56 }]}
                      multiline
                      value={wmPolicy.template_text}
                      onChangeText={(t) => setWmPolicy((w) => ({ ...w, template_text: t }))}
                    />
                    <View style={styles.wrapRow}>
                      {WATERMARK_TOKENS.map((tok) => (
                        <TouchableOpacity
                          key={tok}
                          style={styles.tabPill}
                          onPress={() =>
                            setWmPolicy((w) => ({
                              ...w,
                              template_text: w.template_text.includes(tok)
                                ? w.template_text
                                : `${w.template_text} • ${tok}`.trim(),
                            }))
                          }
                        >
                          <Text style={styles.tabText}>{tok}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <View style={styles.wrapRow}>
                      {(
                        [
                          ['privacy_mask_email', 'Mask Email'],
                          ['privacy_mask_ip', 'Mask IP'],
                          ['privacy_hide_employee_id', 'Hide Emp ID'],
                        ] as [keyof DocWatermarkPolicy, string][]
                      ).map(([f, lbl]) => {
                        const on = Boolean(wmPolicy[f]);
                        return (
                          <TouchableOpacity
                            key={String(f)}
                            style={[styles.tabPill, on && styles.tabPillActive]}
                            onPress={() => setWmPolicy((w) => ({ ...w, [f]: on ? 0 : 1 }))}
                          >
                            <Text style={[styles.tabText, on && styles.tabTextActive]}>{lbl}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      disabled={savingWm}
                      onPress={async () => {
                        setSavingWm(true);
                        await updateWatermarkPolicyApi(wmPolicy, companyId);
                        setSavingWm(false);
                        Alert.alert('Saved', 'Watermark settings saved.');
                      }}
                    >
                      <Save size={13} color="#FFFFFF" />
                      <Text style={styles.btnTextWhite}>
                        {savingWm ? 'Saving...' : 'Save Watermark Settings'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* ================= REPORTS ================= */}
                {activeScreen === 'reports' && (
                  <View style={{ gap: 12 }}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {REPORT_TABS.map((rt) => (
                          <TouchableOpacity
                            key={rt.key}
                            style={[styles.tabPill, repTab === rt.key && styles.tabPillActive]}
                            onPress={() => setRepTab(rt.key)}
                          >
                            <BarChart3
                              size={12}
                              color={repTab === rt.key ? '#FFFFFF' : '#5B6573'}
                            />
                            <Text
                              style={[styles.tabText, repTab === rt.key && styles.tabTextActive]}
                            >
                              {rt.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </ScrollView>
                    {repRows.length === 0 ? (
                      <View style={styles.card}>
                        <Text style={styles.mutedText}>No records for this report.</Text>
                      </View>
                    ) : (
                      repRows.slice(0, 50).map((r, i) => (
                        <View key={i} style={styles.card}>
                          {Object.entries(r)
                            .filter(([k]) => k !== 'sha256_hash')
                            .slice(0, 6)
                            .map(([k, v]) => (
                              <View key={k} style={styles.rowBetween}>
                                <Text style={styles.mutedText}>{k}</Text>
                                <Text style={styles.cardTitle}>
                                  {k.includes('bytes')
                                    ? formatBytes(Number(v))
                                    : v === null || v === undefined
                                      ? '—'
                                      : String(v)}
                                </Text>
                              </View>
                            ))}
                        </View>
                      ))
                    )}
                  </View>
                )}

                {/* ================= STORAGE POLICY (ADMIN) ================= */}
                {activeScreen === 'storage_policy' && (
                  <View style={styles.card}>
                    <View style={styles.rowGap}>
                      <HardDrive size={15} color="#2878C7" />
                      <Text style={styles.cardTitle}>Storage Quotas &amp; File Type Policies</Text>
                    </View>
                    <Text style={styles.fieldLabel}>Max Storage Quota (GB)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="number-pad"
                      value={stStorageGb}
                      onChangeText={setStStorageGb}
                    />
                    <Text style={styles.fieldLabel}>Max File Size (MB)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="number-pad"
                      value={stMaxFileMb}
                      onChangeText={setStMaxFileMb}
                    />
                    <Text style={styles.fieldLabel}>Blocked Extensions</Text>
                    <TextInput
                      style={styles.input}
                      value={stBlocked}
                      onChangeText={setStBlocked}
                    />
                    <Text style={styles.fieldLabel}>Allowed Extensions Allowlist (optional)</Text>
                    <TextInput
                      style={styles.input}
                      placeholder=".pdf, .docx, .xlsx, .png"
                      value={stAllowed}
                      onChangeText={setStAllowed}
                    />
                    <Text style={styles.fieldLabel}>Unsupported Format Handling</Text>
                    <View style={styles.wrapRow}>
                      {[
                        ['store_no_preview', 'Store Safely'],
                        ['block_upload', 'Block Upload'],
                        ['quarantine', 'Quarantine'],
                      ].map(([val, lbl]) => (
                        <TouchableOpacity
                          key={val}
                          style={[styles.tabPill, stUnsupported === val && styles.tabPillActive]}
                          onPress={() => setStUnsupported(val)}
                        >
                          <Text
                            style={[
                              styles.tabText,
                              stUnsupported === val && styles.tabTextActive,
                            ]}
                          >
                            {lbl}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={async () => {
                        await upsertStoragePolicyApi(
                          {
                            scopeType: stScope,
                            maxStorageBytes: (Number(stStorageGb) || 50) * 1024 * 1024 * 1024,
                            maxFileSizeBytes: (Number(stMaxFileMb) || 50) * 1024 * 1024,
                            blockedExtensions: stBlocked
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                            allowedExtensions: stAllowed
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                            unsupportedHandlingMode: stUnsupported,
                          },
                          companyId
                        );
                        Alert.alert('Saved', 'Storage quota & file policy saved.');
                        onPolicySaved?.();
                        onClose();
                      }}
                    >
                      <Text style={styles.btnTextWhite}>Save Policy</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#F6F8FB',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '92%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    padding: 4,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codePill: {
    backgroundColor: '#17365D',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  codePillText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    flex: 1,
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    padding: 14,
    paddingBottom: 34,
    gap: 10,
  },
  centerBox: {
    padding: 40,
    alignItems: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 8,
  },
  cardTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#17212F',
  },
  mutedText: {
    fontSize: 11.5,
    color: '#5B6573',
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17212F',
  },
  input: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    color: '#17212F',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    alignItems: 'center',
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  tabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#5B6573',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#17365D',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  primaryBlueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2878C7',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  emeraldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  amberBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#F59E0B',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  roseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#E11D48',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  outlineBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17365D',
  },
  btnTextWhite: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  quoteBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 8,
    fontSize: 11.5,
    color: '#17212F',
    fontStyle: 'italic',
  },
  statusUpper: {
    fontSize: 10,
    fontWeight: '800',
    color: '#17212F',
    textTransform: 'uppercase',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  stepBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  stepTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  linkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2878C7',
  },
});
