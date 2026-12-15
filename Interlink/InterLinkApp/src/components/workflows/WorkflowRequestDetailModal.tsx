import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  GitBranch,
  History,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react-native';
import {
  approveWorkflowTask,
  getWorkflowInstanceDetail,
  reassignWorkflowTask,
  rejectWorkflowTask,
  requestChangesWorkflowTask,
  resubmitWorkflowInstance,
  WorkflowActionGuard,
  WorkflowAuditLog,
  WorkflowInstance,
  WorkflowInstanceStep,
  WorkflowUser,
} from '../../api/workflowApi';
import {
  APPROVER_SOURCE_LABEL_MAP,
  formatDateTime,
  formatSlaCountdown,
  getSourceEntityMobileTarget,
  ProcessBadge,
  WF_COLORS,
  WorkflowSelectField,
  WorkflowStatusBadge,
} from './WorkflowUiShared';
import type { RootStackParamList } from '../../navigation/types';

interface WorkflowRequestDetailModalProps {
  visible: boolean;
  instanceId: number | null;
  users: WorkflowUser[];
  onClose: () => void;
  onUpdated: () => void;
  onNavigateSource?: (screen: keyof RootStackParamList) => void;
}

export const WorkflowRequestDetailModal: React.FC<
  WorkflowRequestDetailModalProps
> = ({
  visible,
  instanceId,
  users,
  onClose,
  onUpdated,
  onNavigateSource,
}) => {
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [instance, setInstance] = useState<WorkflowInstance | null>(null);
  const [steps, setSteps] = useState<WorkflowInstanceStep[]>([]);
  const [auditLogs, setAuditLogs] = useState<WorkflowAuditLog[]>([]);
  const [actionGuard, setActionGuard] = useState<WorkflowActionGuard | null>(
    null
  );
  const [comment, setComment] = useState('');
  const [showReassign, setShowReassign] = useState(false);
  const [reassignTargetId, setReassignTargetId] = useState('');
  const [showLogs, setShowLogs] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!instanceId) return;
    setLoading(true);
    try {
      const res = await getWorkflowInstanceDetail(instanceId);
      setInstance(res.instance || res.data?.instance || null);
      setSteps(res.steps || res.data?.steps || []);
      setAuditLogs(res.auditLogs || res.data?.auditLogs || []);
      setActionGuard(res.actionGuard || res.data?.actionGuard || null);
    } catch (err: any) {
      Alert.alert(
        'Error',
        err?.message || 'Failed to load workflow request details.'
      );
    } finally {
      setLoading(false);
    }
  }, [instanceId]);

  useEffect(() => {
    if (visible && instanceId) {
      setComment('');
      setShowReassign(false);
      setReassignTargetId('');
      setShowLogs(false);
      loadDetail();
    }
  }, [visible, instanceId, loadDetail]);

  const activeTaskId = actionGuard?.activeTaskId || actionGuard?.taskId || null;

  const handleAction = async (
    actionType: 'approve' | 'reject' | 'request-changes'
  ) => {
    if (!instanceId || !activeTaskId) return;
    if (
      (actionType === 'reject' || actionType === 'request-changes') &&
      !comment.trim()
    ) {
      Alert.alert(
        'Comment Required',
        'Please enter a comment when declining or returning a request for changes.'
      );
      return;
    }
    setActing(true);
    try {
      let res;
      if (actionType === 'approve') {
        res = await approveWorkflowTask(instanceId, activeTaskId, {
          comment: comment.trim(),
        });
      } else if (actionType === 'reject') {
        res = await rejectWorkflowTask(instanceId, activeTaskId, {
          comment: comment.trim(),
        });
      } else {
        res = await requestChangesWorkflowTask(instanceId, activeTaskId, {
          comment: comment.trim(),
        });
      }
      if (res.success === false) {
        Alert.alert('Action Failed', res.message || 'Could not update request.');
      } else {
        setComment('');
        await loadDetail();
        onUpdated();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to execute action.');
    } finally {
      setActing(false);
    }
  };

  const handleReassign = async () => {
    if (!instanceId || !activeTaskId) return;
    if (!reassignTargetId) {
      Alert.alert('Select Assignee', 'Please choose a user to reassign to.');
      return;
    }
    setActing(true);
    try {
      const res = await reassignWorkflowTask(instanceId, activeTaskId, {
        target_user_id: Number(reassignTargetId),
        comment: comment.trim(),
      });
      if (res.success === false) {
        Alert.alert('Reassign Failed', res.message || 'Could not reassign.');
      } else {
        setShowReassign(false);
        setReassignTargetId('');
        setComment('');
        await loadDetail();
        onUpdated();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to reassign task.');
    } finally {
      setActing(false);
    }
  };

  const handleResubmit = async () => {
    if (!instanceId) return;
    setActing(true);
    try {
      const res = await resubmitWorkflowInstance(instanceId, {
        comment: comment.trim(),
      });
      if (res.success === false) {
        Alert.alert('Resubmit Failed', res.message || 'Could not resubmit.');
      } else {
        setComment('');
        await loadDetail();
        onUpdated();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to resubmit request.');
    } finally {
      setActing(false);
    }
  };

  const rawPayload = instance?.payload_snapshot_json || instance?.payload_json;
  const parsedPayload = (() => {
    if (!rawPayload) return null;
    if (typeof rawPayload === 'string') {
      try {
        return JSON.parse(rawPayload);
      } catch {
        return null;
      }
    }
    return rawPayload;
  })();

  const instanceCode = instance?.instance_code || instance?.request_code || 'Approval Request';
  const instanceTitle = instance?.request_title || instance?.title || '';
  const instanceAmount = instance?.request_amount ?? instance?.amount;
  const instanceQty = instance?.request_quantity ?? instance?.hours;
  const submittedDate = instance?.started_at || instance?.submitted_at || instance?.created_at;

  const sourceTarget = getSourceEntityMobileTarget(instance?.source_entity_type);

  const userOptions = users.map((u) => ({
    value: String(u.id),
    label: u.name,
    subtitle: u.designation || u.email || undefined,
  }));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        {/* Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.backBtn}>
            <ArrowLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {instanceCode}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {instance?.workflow_name || 'Request Details & Steps'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={loadDetail}
            disabled={loading}
            style={styles.refreshBtn}
          >
            <RefreshCw size={17} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {loading && !instance ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={WF_COLORS.sky} />
            <Text style={styles.loadingText}>Loading request details...</Text>
          </View>
        ) : !instance ? (
          <View style={styles.centerBox}>
            <AlertTriangle size={34} color="#94A3B8" />
            <Text style={styles.emptyTitle}>Request not found</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>Back to Approvals</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Summary Card */}
            <View style={styles.card}>
              <View style={styles.badgeRow}>
                <Text style={styles.codePill}>{instanceCode}</Text>
                <WorkflowStatusBadge status={instance.status} />
                <ProcessBadge type={instance.process_type} />
              </View>

              <Text style={styles.requestTitle}>{instanceTitle}</Text>

              <View style={styles.metaGrid}>
                <View style={styles.metaCell}>
                  <Text style={styles.metaLabel}>REQUESTER</Text>
                  <Text style={styles.metaValue}>
                    {instance.requester_name || '—'}
                  </Text>
                </View>
                <View style={styles.metaCell}>
                  <Text style={styles.metaLabel}>DEPARTMENT</Text>
                  <Text style={styles.metaValue}>
                    {instance.department_name || 'General'}
                  </Text>
                </View>
                <View style={styles.metaCell}>
                  <Text style={styles.metaLabel}>SUBMITTED</Text>
                  <Text style={styles.metaValue}>
                    {formatDateTime(submittedDate)}
                  </Text>
                </View>
                <View style={styles.metaCell}>
                  <Text style={styles.metaLabel}>WORKFLOW</Text>
                  <Text style={styles.metaValue}>
                    {instance.workflow_name || 'Standard'}
                    {instance.version_number ? ` (v${instance.version_number})` : ''}
                  </Text>
                </View>
              </View>

              {(instanceAmount != null || instanceQty != null) && (
                <View style={styles.metricHighlight}>
                  {instanceAmount != null ? (
                    <View style={styles.metricPill}>
                      <Text style={styles.metricLabel}>Amount</Text>
                      <Text style={styles.metricVal}>
                        {instance.currency || 'INR'}{' '}
                        {Number(instanceAmount).toLocaleString()}
                      </Text>
                    </View>
                  ) : null}
                  {instanceQty != null ? (
                    <View style={styles.metricPill}>
                      <Text style={styles.metricLabel}>Hours / Qty</Text>
                      <Text style={styles.metricVal}>
                        {instanceQty} {instance.currency || 'hrs'}
                      </Text>
                    </View>
                  ) : null}
                </View>
              )}

              {sourceTarget && onNavigateSource ? (
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    onNavigateSource(sourceTarget.screen);
                  }}
                  style={styles.sourceLinkBtn}
                >
                  <ExternalLink size={14} color={WF_COLORS.navy} />
                  <Text style={styles.sourceLinkText}>
                    {sourceTarget.label}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Request Payload Details if present */}
            {parsedPayload && Object.keys(parsedPayload).length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Request Information</Text>
                <View style={{ gap: 8 }}>
                  {Object.entries(parsedPayload)
                    .filter(([, val]) => val !== null && val !== undefined && val !== '')
                    .map(([key, val]) => (
                      <View key={key} style={styles.payloadRow}>
                        <Text style={styles.payloadKey}>
                          {key.replace(/_/g, ' ').toUpperCase()}
                        </Text>
                        <Text style={styles.payloadVal}>
                          {typeof val === 'object'
                            ? JSON.stringify(val)
                            : String(val)}
                        </Text>
                      </View>
                    ))}
                </View>
              </View>
            ) : null}

            {/* Horizontal Step Progress Bar */}
            {steps.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>
                  Approval Flow ({steps.length}{' '}
                  {steps.length === 1 ? 'Step' : 'Steps'})
                </Text>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.stepperBar}
                >
                  {steps.map((s, idx) => {
                    const approved = s.status === 'APPROVED';
                    const rejected = s.status === 'REJECTED';
                    const active =
                      s.status === 'ACTIVE' ||
                      s.status === 'IN_REVIEW' ||
                      s.status === 'PENDING';
                    return (
                      <React.Fragment key={s.id || idx}>
                        <View style={styles.stepperItem}>
                          <View
                            style={[
                              styles.stepperDot,
                              approved && styles.stepperDotApproved,
                              rejected && styles.stepperDotRejected,
                              active && styles.stepperDotActive,
                            ]}
                          >
                            {approved ? (
                              <Check size={14} color="#FFFFFF" />
                            ) : rejected ? (
                              <XCircle size={14} color="#FFFFFF" />
                            ) : (
                              <Text
                                style={[
                                  styles.stepperNum,
                                  (active || approved || rejected) && {
                                    color: '#FFFFFF',
                                  },
                                ]}
                              >
                                {s.step_order || idx + 1}
                              </Text>
                            )}
                          </View>
                          <Text style={styles.stepperName} numberOfLines={2}>
                            {s.step_name}
                          </Text>
                        </View>
                        {idx < steps.length - 1 ? (
                          <View
                            style={[
                              styles.stepperLine,
                              approved && { backgroundColor: '#10B981' },
                            ]}
                          />
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </ScrollView>

                {/* Detailed Steps & Tasks */}
                <View style={{ gap: 10, marginTop: 12 }}>
                  {steps.map((step, sIdx) => (
                    <View key={step.id || sIdx} style={styles.stepBox}>
                      <View style={styles.stepHeader}>
                        <View style={styles.stepBadge}>
                          <Text style={styles.stepBadgeText}>
                            {step.step_order || sIdx + 1}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.stepName}>{step.step_name}</Text>
                          <View style={styles.stepModeRow}>
                            <GitBranch size={11} color={WF_COLORS.muted} />
                            <Text style={styles.stepModeText}>
                              {step.execution_mode === 'PARALLEL'
                                ? `Parallel • ${
                                    (step.completion_rule || step.quorum_type) ===
                                    'ANY'
                                      ? 'Any 1 approver'
                                      : 'All approvers required'
                                  }`
                                : 'Sequential step'}
                            </Text>
                          </View>
                        </View>
                        <WorkflowStatusBadge status={step.status} />
                      </View>

                      {step.tasks && step.tasks.length > 0 ? (
                        <View style={{ gap: 6, marginTop: 8 }}>
                          {step.tasks.map((task) => {
                            const sla =
                              task.status === 'PENDING'
                                ? formatSlaCountdown(task.sla_due_at)
                                : null;
                            const sourceLabel = task.approver_source
                              ? APPROVER_SOURCE_LABEL_MAP[
                                  task.approver_source
                                ] || task.approver_source
                              : null;

                            return (
                              <View key={task.id} style={styles.taskCard}>
                                <View style={styles.taskTopRow}>
                                  <View style={styles.taskAssigneeWrap}>
                                    <UserCheck
                                      size={13}
                                      color={WF_COLORS.navy}
                                    />
                                    <Text style={styles.taskAssignee}>
                                      {task.assigned_user_name ||
                                        task.assignee_name ||
                                        task.assigned_role_name ||
                                        'Unassigned'}
                                    </Text>
                                  </View>
                                  <WorkflowStatusBadge status={task.status} />
                                </View>

                                <View style={styles.taskMetaRow}>
                                  {sourceLabel ? (
                                    <Text style={styles.taskSourceChip}>
                                      {sourceLabel}
                                    </Text>
                                  ) : null}
                                  {task.delegated_from_name ? (
                                    <Text style={styles.delegatedNote}>
                                      Backup for {task.delegated_from_name}
                                    </Text>
                                  ) : null}
                                  {task.escalated_at ? (
                                    <Text style={styles.escalatedNote}>
                                      Escalated
                                    </Text>
                                  ) : null}
                                  {sla ? (
                                    <Text
                                      style={[
                                        styles.slaNote,
                                        sla.overdue && { color: '#BE123C' },
                                      ]}
                                    >
                                      SLA: {sla.text}
                                    </Text>
                                  ) : null}
                                </View>

                                {task.decision_comment ? (
                                  <View style={styles.commentQuote}>
                                    <Text style={styles.commentQuoteText}>
                                      "{task.decision_comment}"
                                    </Text>
                                  </View>
                                ) : null}

                                {task.acted_at ? (
                                  <Text style={styles.actedAt}>
                                    Acted {formatDateTime(task.acted_at)}
                                    {task.acted_by_name
                                      ? ` by ${task.acted_by_name}`
                                      : ''}
                                  </Text>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Decision & Action Guard Card */}
            {actionGuard &&
            (actionGuard.hasPendingTask ||
              actionGuard.canResubmit ||
              actionGuard.sodBlockReason ||
              actionGuard.limitBlockReason) ? (
              <View style={styles.actionCard}>
                <Text style={styles.sectionTitle}>Your Decision</Text>

                {actionGuard.sodBlockReason || actionGuard.limitBlockReason ? (
                  <View style={styles.guardAlert}>
                    <ShieldAlert size={18} color="#B45309" />
                    <Text style={styles.guardAlertText}>
                      {actionGuard.sodBlockReason ||
                        actionGuard.limitBlockReason}
                    </Text>
                  </View>
                ) : null}

                <TextInput
                  value={comment}
                  onChangeText={setComment}
                  placeholder="Add comment or decision notes (required for Decline or Return)..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  numberOfLines={3}
                  style={styles.commentInput}
                />

                {actionGuard.hasPendingTask ? (
                  <View style={{ gap: 8 }}>
                    <View style={styles.actionBtnRow}>
                      {actionGuard.canApprove ? (
                        <TouchableOpacity
                          disabled={acting}
                          onPress={() => handleAction('approve')}
                          style={[
                            styles.decisionBtn,
                            { backgroundColor: '#059669' },
                          ]}
                        >
                          <CheckCircle2 size={15} color="#FFFFFF" />
                          <Text style={styles.decisionBtnText}>Approve</Text>
                        </TouchableOpacity>
                      ) : null}

                      {actionGuard.canRequestChanges ? (
                        <TouchableOpacity
                          disabled={acting}
                          onPress={() => handleAction('request-changes')}
                          style={[
                            styles.decisionBtn,
                            { backgroundColor: '#D97706' },
                          ]}
                        >
                          <RotateCcw size={15} color="#FFFFFF" />
                          <Text style={styles.decisionBtnText}>Return</Text>
                        </TouchableOpacity>
                      ) : null}

                      {actionGuard.canReject ? (
                        <TouchableOpacity
                          disabled={acting}
                          onPress={() => handleAction('reject')}
                          style={[
                            styles.decisionBtn,
                            { backgroundColor: '#E11D48' },
                          ]}
                        >
                          <XCircle size={15} color="#FFFFFF" />
                          <Text style={styles.decisionBtnText}>Decline</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {actionGuard.canReassign ? (
                      <View>
                        <TouchableOpacity
                          onPress={() => setShowReassign((v) => !v)}
                          style={styles.reassignToggle}
                        >
                          <UserPlus size={14} color={WF_COLORS.navy} />
                          <Text style={styles.reassignToggleText}>
                            {showReassign
                              ? 'Hide Reassign Options'
                              : 'Reassign to another approver'}
                          </Text>
                        </TouchableOpacity>

                        {showReassign ? (
                          <View style={styles.reassignBox}>
                            <WorkflowSelectField
                              label="Select New Approver"
                              value={reassignTargetId}
                              options={userOptions}
                              placeholder="Choose user..."
                              onChange={setReassignTargetId}
                            />
                            <TouchableOpacity
                              disabled={acting}
                              onPress={handleReassign}
                              style={styles.confirmReassignBtn}
                            >
                              <Text style={styles.confirmReassignText}>
                                Confirm Reassign
                              </Text>
                            </TouchableOpacity>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {actionGuard.canResubmit ? (
                  <TouchableOpacity
                    disabled={acting}
                    onPress={handleResubmit}
                    style={[
                      styles.decisionBtn,
                      { backgroundColor: '#6D28D9', marginTop: 8 },
                    ]}
                  >
                    <Send size={15} color="#FFFFFF" />
                    <Text style={styles.decisionBtnText}>
                      Resubmit for Approval
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Collapsible Activity Log */}
            <View style={styles.card}>
              <TouchableOpacity
                onPress={() => setShowLogs((v) => !v)}
                style={styles.logHeaderRow}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <History size={16} color={WF_COLORS.navy} />
                  <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                    Activity Log ({auditLogs.length})
                  </Text>
                </View>
                {showLogs ? (
                  <ChevronUp size={18} color={WF_COLORS.muted} />
                ) : (
                  <ChevronDown size={18} color={WF_COLORS.muted} />
                )}
              </TouchableOpacity>

              {showLogs ? (
                <View style={{ marginTop: 12, gap: 10 }}>
                  {auditLogs.length === 0 ? (
                    <Text style={styles.emptyLogText}>No activity recorded yet.</Text>
                  ) : (
                    auditLogs.map((log, idx) => (
                      <View key={log.id || idx} style={styles.logItem}>
                        <View style={styles.logDot} />
                        <View style={{ flex: 1 }}>
                          <View style={styles.logTop}>
                            <Text style={styles.logAction}>
                              {(log.action_type || log.action || 'ACTIVITY').replace(
                                /_/g,
                                ' '
                              )}
                            </Text>
                            <Text style={styles.logTime}>
                              {formatDateTime(log.created_at)}
                            </Text>
                          </View>
                          {log.actor_name ? (
                            <Text style={styles.logActor}>
                              By {log.actor_name}
                            </Text>
                          ) : null}
                          {log.comment ? (
                            <Text style={styles.logComment}>{log.comment}</Text>
                          ) : null}
                        </View>
                      </View>
                    ))
                  )}
                </View>
              ) : null}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: WF_COLORS.bg,
  },
  header: {
    backgroundColor: WF_COLORS.navy,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  backBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  headerSub: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 1,
  },
  refreshBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  loadingText: {
    color: WF_COLORS.muted,
    fontSize: 13,
  },
  emptyTitle: {
    color: WF_COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    backgroundColor: WF_COLORS.navy,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  closeBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 40,
    gap: 12,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 14,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  codePill: {
    fontSize: 11,
    fontWeight: '800',
    color: WF_COLORS.navy,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  requestTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: WF_COLORS.text,
    marginBottom: 12,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaCell: {
    width: '47%',
    backgroundColor: '#F8FAFC',
    padding: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  metaLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: WF_COLORS.muted,
    marginBottom: 2,
  },
  metaValue: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
  },
  metricHighlight: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  metricPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1E40AF',
  },
  metricVal: {
    fontSize: 14,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
  sourceLinkBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 9,
  },
  sourceLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.navy,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: WF_COLORS.text,
    marginBottom: 10,
  },
  payloadRow: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  payloadKey: {
    fontSize: 10,
    fontWeight: '800',
    color: WF_COLORS.muted,
    marginBottom: 2,
  },
  payloadVal: {
    fontSize: 12,
    fontWeight: '600',
    color: WF_COLORS.text,
  },
  stepperBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
  },
  stepperItem: {
    alignItems: 'center',
    width: 78,
  },
  stepperDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  stepperDotApproved: {
    backgroundColor: '#10B981',
  },
  stepperDotRejected: {
    backgroundColor: '#E11D48',
  },
  stepperDotActive: {
    backgroundColor: WF_COLORS.sky,
  },
  stepperNum: {
    fontSize: 11,
    fontWeight: '800',
    color: WF_COLORS.muted,
  },
  stepperName: {
    fontSize: 10,
    fontWeight: '700',
    color: WF_COLORS.text,
    textAlign: 'center',
  },
  stepperLine: {
    width: 22,
    height: 2,
    backgroundColor: '#CBD5E1',
    marginTop: 13,
  },
  stepBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    backgroundColor: '#F8FAFC',
    padding: 11,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: WF_COLORS.navy,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  stepName: {
    fontSize: 13,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  stepModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  stepModeText: {
    fontSize: 11,
    color: WF_COLORS.muted,
  },
  taskCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 9,
  },
  taskTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  taskAssigneeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  taskAssignee: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
  },
  taskMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 5,
  },
  taskSourceChip: {
    fontSize: 10,
    fontWeight: '700',
    color: WF_COLORS.muted,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  delegatedNote: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  escalatedNote: {
    fontSize: 10,
    fontWeight: '700',
    color: '#C2410C',
  },
  slaNote: {
    fontSize: 10,
    fontWeight: '700',
    color: '#0369A1',
  },
  commentQuote: {
    marginTop: 6,
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 3,
    borderLeftColor: WF_COLORS.sky,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 4,
  },
  commentQuoteText: {
    fontSize: 11,
    color: WF_COLORS.text,
    fontStyle: 'italic',
  },
  actedAt: {
    fontSize: 10,
    color: WF_COLORS.muted,
    marginTop: 4,
  },
  actionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
    padding: 14,
  },
  guardAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  guardAlertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
  },
  commentInput: {
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    padding: 10,
    fontSize: 13,
    color: WF_COLORS.text,
    minHeight: 70,
    textAlignVertical: 'top',
    marginBottom: 10,
    backgroundColor: '#F8FAFC',
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  decisionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  decisionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  reassignToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  reassignToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.navy,
  },
  reassignBox: {
    marginTop: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 10,
  },
  confirmReassignBtn: {
    backgroundColor: WF_COLORS.navy,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  confirmReassignText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  logHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  emptyLogText: {
    fontSize: 12,
    color: WF_COLORS.muted,
    textAlign: 'center',
    paddingVertical: 8,
  },
  logItem: {
    flexDirection: 'row',
    gap: 10,
    paddingLeft: 4,
  },
  logDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: WF_COLORS.sky,
    marginTop: 5,
  },
  logTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  logAction: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
    flex: 1,
  },
  logTime: {
    fontSize: 10,
    color: WF_COLORS.muted,
  },
  logActor: {
    fontSize: 11,
    color: WF_COLORS.muted,
    marginTop: 1,
  },
  logComment: {
    fontSize: 11,
    color: WF_COLORS.text,
    marginTop: 2,
  },
});
