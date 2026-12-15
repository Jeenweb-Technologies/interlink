import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Layers,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
  X,
} from 'lucide-react-native';
import {
  createWorkflowDefinition,
  createWorkflowDraftVersion,
  getWorkflowDefinitionDetail,
  listWorkflowDefinitions,
  publishWorkflowVersion,
  updateWorkflowDefinitionMeta,
  updateWorkflowDraftVersion,
  WorkflowCondition,
  WorkflowDefinition,
  WorkflowDepartment,
  WorkflowSodPolicy,
  WorkflowStepAssignee,
  WorkflowStepConfig,
  WorkflowUser,
  WorkflowUserType,
  WorkflowVersion,
} from '../../api/workflowApi';
import {
  APPROVER_TYPE_OPTIONS,
  PROCESS_TYPE_META,
  ProcessBadge,
  WF_COLORS,
  WorkflowSelectField,
} from './WorkflowUiShared';

interface WorkflowRuleBuilderPanelProps {
  users: WorkflowUser[];
  departments: WorkflowDepartment[];
  userTypes: WorkflowUserType[];
  initialDefinitionId?: number | null;
  onConsumeInitialId?: () => void;
}

const DEFAULT_NEW_STEP = (order: number): WorkflowStepConfig => ({
  step_key: `step_${order}`,
  step_name: `Approval Step ${order}`,
  step_order: order,
  execution_mode: 'SEQUENTIAL',
  completion_rule: 'ALL',
  sla_hours: 24,
  max_approval_amount: '',
  escalation: {
    enabled: true,
    action: 'ESCALATE_TO_ROLE',
    target_type: 'DEPARTMENT_HEAD',
  },
  assignees: [
    {
      branch_key: 'branch_1',
      approver_type: 'REPORTING_MANAGER',
      fallback_type: 'DEPARTMENT_HEAD',
      user_id: '',
      user_type_id: '',
      label: 'Reporting Manager',
    },
  ],
});

const TRIGGER_LABELS: Record<string, string> = {
  ON_SUBMIT: 'When submitted',
  ON_RESUBMIT: 'When resubmitted',
  ON_THRESHOLD_BREACH: 'When threshold exceeded',
};

export const WorkflowRuleBuilderPanel: React.FC<
  WorkflowRuleBuilderPanelProps
> = ({
  users,
  departments,
  userTypes,
  initialDefinitionId,
  onConsumeInitialId,
}) => {
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [definitions, setDefinitions] = useState<WorkflowDefinition[]>([]);
  const [selectedDefId, setSelectedDefId] = useState<number | null>(null);
  const [selectedDef, setSelectedDef] = useState<WorkflowDefinition | null>(
    null
  );
  const [versions, setVersions] = useState<WorkflowVersion[]>([]);
  const [workingVersion, setWorkingVersion] = useState<WorkflowVersion | null>(
    null
  );

  // Editor state synced from workingVersion
  const [advancedMode, setAdvancedMode] = useState(false);
  const [triggerEvent, setTriggerEvent] = useState('ON_SUBMIT');
  const [priorityOrder, setPriorityOrder] = useState('100');
  const [matchMode, setMatchMode] = useState<'ALL' | 'ANY'>('ALL');
  const [conditions, setConditions] = useState<WorkflowCondition[]>([]);
  const [steps, setSteps] = useState<WorkflowStepConfig[]>([]);
  const [sodPolicy, setSodPolicy] = useState<WorkflowSodPolicy>({
    block_self_approval: true,
    block_repeat_approver_across_steps: true,
    block_conflicted_delegation: true,
  });
  const [changeNotes, setChangeNotes] = useState('');

  // Create Rule Modal
  const [createVisible, setCreateVisible] = useState(false);
  const [newRule, setNewRule] = useState({
    process_type: 'EXPENSE_CLAIM',
    name: '',
    description: '',
    publish_immediately: false,
  });

  const hydrateEditorFromVersion = (ver: WorkflowVersion | null) => {
    setWorkingVersion(ver);
    if (!ver) return;
    setTriggerEvent(ver.trigger_event || 'ON_SUBMIT');
    setPriorityOrder(String(ver.priority_order ?? 100));

    // Support both backend object `{ match_mode, rules }` and flat array
    const rawCond = ver.conditions_json as any;
    if (Array.isArray(rawCond)) {
      setMatchMode('ALL');
      setConditions(rawCond);
    } else if (rawCond && typeof rawCond === 'object') {
      setMatchMode(rawCond.match_mode === 'ANY' ? 'ANY' : 'ALL');
      setConditions(Array.isArray(rawCond.rules) ? rawCond.rules : []);
    } else {
      setMatchMode('ALL');
      setConditions([]);
    }

    const rawSteps = Array.isArray(ver.steps_json) ? ver.steps_json : [];
    setSteps(
      rawSteps.map((s, idx) => ({
        ...s,
        step_key: s.step_key || `step_${idx + 1}`,
        step_order: s.step_order || idx + 1,
        execution_mode: s.execution_mode || 'SEQUENTIAL',
        completion_rule: s.completion_rule || s.quorum_type || 'ALL',
        escalation: s.escalation || {
          enabled: true,
          action: s.escalation_action || 'ESCALATE_TO_ROLE',
          target_type: 'DEPARTMENT_HEAD',
        },
        assignees:
          Array.isArray(s.assignees) && s.assignees.length > 0
            ? s.assignees.map((a, aIdx) => ({
                ...a,
                branch_key: a.branch_key || `branch_${aIdx + 1}`,
                approver_type: a.approver_type || 'REPORTING_MANAGER',
                user_id: a.user_id ?? (a.approver_type === 'SPECIFIC_USER' ? a.approver_value : ''),
                user_type_id: a.user_type_id ?? ((a.approver_type === 'USER_TYPE' || a.approver_type === 'ROLE') ? a.approver_value : ''),
                fallback_type: a.fallback_type || '',
              }))
            : [
                {
                  branch_key: 'branch_1',
                  approver_type: s.approver_type || 'REPORTING_MANAGER',
                  user_id: '',
                  user_type_id: '',
                  fallback_type: 'DEPARTMENT_HEAD',
                },
              ],
      }))
    );
    setSodPolicy({
      block_self_approval:
        ver.sod_policy_json?.block_self_approval ?? true,
      block_repeat_approver_across_steps:
        ver.sod_policy_json?.block_repeat_approver_across_steps ?? true,
      block_conflicted_delegation:
        ver.sod_policy_json?.block_conflicted_delegation ?? true,
    });
    setChangeNotes(ver.change_notes || '');
  };

  const loadDefinitionDetail = useCallback(async (defId: number) => {
    setLoadingDetail(true);
    try {
      const res = await getWorkflowDefinitionDetail(defId);
      const def = res.definition || res.data?.definition || null;
      const vers: WorkflowVersion[] = res.versions || res.data?.versions || [];
      setSelectedDef(def);
      setVersions(vers);
      const draft = vers.find((v) => v.status === 'DRAFT');
      const published = vers.find((v) => v.id === def?.active_version_id) || vers.find((v) => v.status === 'PUBLISHED');
      hydrateEditorFromVersion(draft || published || vers[0] || null);
    } catch (err: any) {
      Alert.alert(
        'Error',
        err?.message || 'Failed to load approval rule details.'
      );
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const loadDefinitions = useCallback(
    async (preferId?: number | null) => {
      setLoadingList(true);
      try {
        const res = await listWorkflowDefinitions({ include_templates: 'true' });
        const defs: WorkflowDefinition[] =
          res.definitions || res.data?.definitions || [];
        setDefinitions(defs);
        const targetId =
          preferId ||
          (selectedDefId && defs.some((d) => d.id === selectedDefId)
            ? selectedDefId
            : defs[0]?.id || null);
        if (targetId) {
          setSelectedDefId(targetId);
          await loadDefinitionDetail(targetId);
        } else {
          setSelectedDef(null);
          setVersions([]);
          setWorkingVersion(null);
        }
      } catch (err: any) {
        Alert.alert(
          'Error',
          err?.message || 'Failed to load workflow rules.'
        );
      } finally {
        setLoadingList(false);
      }
    },
    [selectedDefId, loadDefinitionDetail]
  );

  useEffect(() => {
    if (initialDefinitionId) {
      loadDefinitions(initialDefinitionId);
      onConsumeInitialId?.();
    } else {
      loadDefinitions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDefinitionId]);

  const isDraft = workingVersion?.status === 'DRAFT';

  const handleCreateDraft = async () => {
    if (!selectedDef) return;
    const existingDraft = versions.find((v) => v.status === 'DRAFT');
    if (existingDraft) {
      hydrateEditorFromVersion(existingDraft);
      return;
    }
    setSaving(true);
    try {
      const res = await createWorkflowDraftVersion(selectedDef.id, {
        from_version_id: workingVersion?.id,
        change_notes: 'Edited in Rule Builder',
      });
      if (res.success === false) {
        Alert.alert('Error', res.message || 'Could not create draft.');
      } else {
        await loadDefinitionDetail(selectedDef.id);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not start editing.');
    } finally {
      setSaving(false);
    }
  };

  const buildNormalizedPayload = () => {
    const cleanSteps = steps.map((s, idx) => {
      const rawAsg = s.assignees && s.assignees.length > 0
        ? s.assignees
        : [{ branch_key: 'branch_1', approver_type: 'REPORTING_MANAGER', fallback_type: 'DEPARTMENT_HEAD' }];
      const limitedAsg =
        s.execution_mode === 'SEQUENTIAL' ? [rawAsg[0]] : rawAsg;

      return {
        ...s,
        step_key: s.step_key || `step_${idx + 1}`,
        step_name: s.step_name || `Step ${idx + 1}`,
        step_order: idx + 1,
        execution_mode: s.execution_mode || 'SEQUENTIAL',
        completion_rule: s.completion_rule || 'ALL',
        sla_hours: s.sla_hours ? Number(s.sla_hours) : null,
        max_approval_amount:
          s.max_approval_amount !== '' &&
          s.max_approval_amount !== null &&
          s.max_approval_amount !== undefined
            ? Number(s.max_approval_amount)
            : null,
        assignees: limitedAsg.map((a, aIdx) => ({
          ...a,
          branch_key: a.branch_key || `branch_${aIdx + 1}`,
          user_id: a.user_id ? Number(a.user_id) : undefined,
          user_type_id: a.user_type_id ? Number(a.user_type_id) : undefined,
        })),
      };
    });

    return {
      trigger_event: triggerEvent,
      priority_order: Number(priorityOrder) || 100,
      conditions_json: {
        match_mode: matchMode,
        rules: conditions,
      },
      steps_json: cleanSteps,
      outcomes_json: workingVersion?.outcomes_json || {},
      sod_policy_json: sodPolicy,
      change_notes: changeNotes.trim() || null,
    };
  };

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!workingVersion || !isDraft) return false;
    setSaving(true);
    try {
      const res = await updateWorkflowDraftVersion(
        workingVersion.id,
        buildNormalizedPayload()
      );
      if (res.success === false) {
        Alert.alert('Save Failed', res.message || 'Could not save draft.');
        return false;
      }
      Alert.alert('Saved', 'Draft changes saved.');
      if (selectedDef) await loadDefinitionDetail(selectedDef.id);
      return true;
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save draft.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndPublish = async () => {
    if (!workingVersion || !selectedDef) return;
    setSaving(true);
    try {
      if (isDraft) {
        const saveRes = await updateWorkflowDraftVersion(
          workingVersion.id,
          buildNormalizedPayload()
        );
        if (saveRes.success === false) {
          Alert.alert('Save Failed', saveRes.message || 'Could not save.');
          setSaving(false);
          return;
        }
      }
      const pubRes = await publishWorkflowVersion(workingVersion.id, {
        change_notes: changeNotes.trim() || 'Published from mobile app',
      });
      if (pubRes.success === false) {
        Alert.alert('Publish Failed', pubRes.message || 'Could not publish.');
      } else {
        Alert.alert('Activated', 'Approval rule is now live.');
        await loadDefinitions(selectedDef.id);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to activate rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRuleActive = async () => {
    if (!selectedDef) return;
    const nextActive = !selectedDef.is_active;
    try {
      const res = await updateWorkflowDefinitionMeta(selectedDef.id, {
        is_active: nextActive,
      });
      if (res.success !== false) {
        await loadDefinitions(selectedDef.id);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to toggle rule status.');
    }
  };

  const handleCreateNewRule = async () => {
    if (!newRule.name.trim()) {
      Alert.alert('Rule Name Required', 'Please enter a name for the rule.');
      return;
    }
    setSaving(true);
    try {
      const res = await createWorkflowDefinition({
        name: newRule.name.trim(),
        description: newRule.description.trim() || null,
        process_type: newRule.process_type,
        publish_immediately: newRule.publish_immediately,
        steps_json: [DEFAULT_NEW_STEP(1)],
      });
      if (res.success === false) {
        Alert.alert('Error', res.message || 'Could not create rule.');
      } else {
        setCreateVisible(false);
        setNewRule({
          process_type: 'EXPENSE_CLAIM',
          name: '',
          description: '',
          publish_immediately: false,
        });
        const newId = res.definition_id || res.data?.definition_id;
        await loadDefinitions(newId);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to create rule.');
    } finally {
      setSaving(false);
    }
  };

  const moveStep = (index: number, delta: number) => {
    if (!isDraft) return;
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    next.splice(nextIndex, 0, moved);
    setSteps(next.map((s, i) => ({ ...s, step_order: i + 1 })));
  };

  const updateStepField = (
    index: number,
    patch: Partial<WorkflowStepConfig>
  ) => {
    if (!isDraft) return;
    setSteps((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...patch } : s))
    );
  };

  const updateAssignee = (
    stepIndex: number,
    assigneeIndex: number,
    patch: Partial<WorkflowStepAssignee>
  ) => {
    if (!isDraft) return;
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIndex) return s;
        const list = [...(s.assignees || [])];
        list[assigneeIndex] = { ...list[assigneeIndex], ...patch };
        return { ...s, assignees: list };
      })
    );
  };

  const addAssignee = (stepIndex: number) => {
    if (!isDraft) return;
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIndex) return s;
        const list = [
          ...(s.assignees || []),
          {
            branch_key: `branch_${(s.assignees || []).length + 1}`,
            approver_type: 'DEPARTMENT_HEAD',
            fallback_type: 'ADMIN_USER',
          },
        ];
        return { ...s, assignees: list };
      })
    );
  };

  const removeAssignee = (stepIndex: number, assigneeIndex: number) => {
    if (!isDraft) return;
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIndex) return s;
        const list = (s.assignees || []).filter((_, idx) => idx !== assigneeIndex);
        if (list.length === 0) return s;
        return { ...s, assignees: list };
      })
    );
  };

  const deptCond = conditions.find((c) => c.field === 'department_id');
  const thresholdField =
    selectedDef?.process_type === 'TIMESHEET' ? 'hours' : 'amount';
  const thresholdCond = conditions.find((c) => c.field === thresholdField);

  const setSimpleCondition = (
    field: string,
    operator: string,
    val: string
  ) => {
    if (!isDraft) return;
    setConditions((prev) => {
      const rest = prev.filter((c) => c.field !== field);
      if (!val) return rest;
      return [...rest, { field, operator, value: Number(val) }];
    });
  };

  const userOptions = users.map((u) => ({
    value: String(u.id),
    label: u.name,
    subtitle: u.designation,
  }));

  const deptOptions = [
    { value: '', label: 'All Departments' },
    ...departments.map((d) => ({
      value: String(d.id),
      label: d.department_name,
    })),
  ];

  const roleOptions = userTypes.map((ut) => ({
    value: String(ut.id),
    label: ut.type_name || ut.user_type || `Role #${ut.id}`,
  }));

  return (
    <View style={{ gap: 12 }}>
      {/* Top Toolbar */}
      <View style={styles.topToolbar}>
        <TouchableOpacity
          onPress={() => setAdvancedMode((v) => !v)}
          style={[
            styles.modeToggleBtn,
            advancedMode && { backgroundColor: WF_COLORS.navy },
          ]}
        >
          <Sliders
            size={14}
            color={advancedMode ? '#FFFFFF' : WF_COLORS.navy}
          />
          <Text
            style={[
              styles.modeToggleText,
              advancedMode && { color: '#FFFFFF' },
            ]}
          >
            {advancedMode ? 'Advanced Options' : 'Simple Setup'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setCreateVisible(true)}
          style={styles.newRuleBtn}
        >
          <Plus size={14} color="#FFFFFF" />
          <Text style={styles.newRuleBtnText}>New Rule</Text>
        </TouchableOpacity>
      </View>

      {/* Rule Selector Strip */}
      {loadingList ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="small" color={WF_COLORS.sky} />
          <Text style={styles.loaderText}>Loading approval rules...</Text>
        </View>
      ) : definitions.length === 0 ? (
        <View style={styles.emptyCard}>
          <Layers size={28} color="#94A3B8" />
          <Text style={styles.emptyTitle}>No Approval Rules Yet</Text>
          <Text style={styles.emptySub}>
            Create a rule or clone one from the Templates tab.
          </Text>
        </View>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.ruleStrip}
          >
            {definitions.map((def) => {
              const active = def.id === selectedDefId;
              return (
                <TouchableOpacity
                  key={def.id}
                  onPress={() => {
                    setSelectedDefId(def.id);
                    loadDefinitionDetail(def.id);
                  }}
                  style={[styles.rulePill, active && styles.rulePillActive]}
                >
                  <Text
                    style={[
                      styles.rulePillTitle,
                      active && { color: '#FFFFFF' },
                    ]}
                    numberOfLines={1}
                  >
                    {def.name}
                  </Text>
                  <Text
                    style={[
                      styles.rulePillSub,
                      active && { color: '#DBEAFE' },
                    ]}
                  >
                    {PROCESS_TYPE_META[def.process_type]?.shortLabel ||
                      def.process_type}{' '}
                    • {def.is_active ? 'Active' : 'Paused'}
                    {def.is_template ? ' • Template' : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {loadingDetail || !selectedDef ? (
            <View style={styles.loaderBox}>
              <ActivityIndicator size="small" color={WF_COLORS.sky} />
            </View>
          ) : (
            <>
              {/* Rule Summary & Version Actions */}
              <View style={styles.card}>
                <View style={styles.ruleHeaderTop}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <ProcessBadge type={selectedDef.process_type} compact />
                    <Text style={styles.ruleName}>{selectedDef.name}</Text>
                    {selectedDef.description ? (
                      <Text style={styles.ruleDesc}>
                        {selectedDef.description}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.switchCaption}>
                      {selectedDef.is_active ? 'Active' : 'Paused'}
                    </Text>
                    <Switch
                      value={Boolean(selectedDef.is_active)}
                      onValueChange={handleToggleRuleActive}
                      trackColor={{ false: '#CBD5E1', true: '#10B981' }}
                    />
                  </View>
                </View>

                <View style={styles.versionBar}>
                  <View style={styles.versionBadge}>
                    <Text style={styles.versionBadgeText}>
                      {workingVersion
                        ? `v${workingVersion.version_number} • ${workingVersion.status}`
                        : 'No version'}
                    </Text>
                  </View>

                  {!isDraft ? (
                    <TouchableOpacity
                      disabled={saving}
                      onPress={handleCreateDraft}
                      style={styles.editRuleBtn}
                    >
                      <Edit3 size={13} color="#FFFFFF" />
                      <Text style={styles.editRuleBtnText}>Edit Rule</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        disabled={saving}
                        onPress={handleSaveDraft}
                        style={styles.saveDraftBtn}
                      >
                        <Save size={13} color={WF_COLORS.navy} />
                        <Text style={styles.saveDraftBtnText}>Save Draft</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={saving}
                        onPress={handleSaveAndPublish}
                        style={styles.publishBtn}
                      >
                        <Play size={13} color="#FFFFFF" />
                        <Text style={styles.publishBtnText}>Activate</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {versions.length > 1 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginTop: 8 }}
                  >
                    {versions.map((ver) => {
                      const sel = ver.id === workingVersion?.id;
                      return (
                        <TouchableOpacity
                          key={ver.id}
                          onPress={() => hydrateEditorFromVersion(ver)}
                          style={[
                            styles.verChip,
                            sel && styles.verChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.verChipText,
                              sel && { color: WF_COLORS.navy },
                            ]}
                          >
                            v{ver.version_number} ({ver.status})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : null}
              </View>

              {/* SECTION 1: When This Rule Applies */}
              <View style={styles.card}>
                <Text style={styles.sectionHeading}>
                  1. When Does This Rule Apply?
                </Text>

                {!advancedMode ? (
                  <>
                    <WorkflowSelectField
                      label="Department (Optional)"
                      value={deptCond ? String(deptCond.value) : ''}
                      options={deptOptions}
                      disabled={!isDraft}
                      onChange={(val) =>
                        setSimpleCondition('department_id', 'eq', val)
                      }
                    />
                    {selectedDef.process_type === 'EXPENSE_CLAIM' ||
                    selectedDef.process_type === 'TIMESHEET' ? (
                      <>
                        <Text style={styles.fieldLabel}>
                          {selectedDef.process_type === 'TIMESHEET'
                            ? 'Minimum Hours (Optional)'
                            : 'Minimum Amount (Optional)'}
                        </Text>
                        <TextInput
                          editable={isDraft}
                          keyboardType="numeric"
                          value={
                            thresholdCond ? String(thresholdCond.value) : ''
                          }
                          onChangeText={(val) =>
                            setSimpleCondition(thresholdField, 'gte', val)
                          }
                          placeholder="Any amount (no minimum)"
                          placeholderTextColor="#94A3B8"
                          style={[
                            styles.input,
                            !isDraft && { backgroundColor: '#F1F5F9' },
                          ]}
                        />
                      </>
                    ) : (
                      <View style={styles.infoBox}>
                        <Text style={styles.infoBoxLabel}>STARTS</Text>
                        <Text style={styles.infoBoxVal}>
                          {TRIGGER_LABELS[triggerEvent] || 'When submitted'}
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <>
                    <View style={styles.row2}>
                      <View style={{ flex: 1 }}>
                        <WorkflowSelectField
                          label="Trigger Event"
                          value={triggerEvent}
                          options={[
                            { value: 'ON_SUBMIT', label: 'On Request Submit' },
                            {
                              value: 'ON_RESUBMIT',
                              label: 'On Request Resubmit',
                            },
                            {
                              value: 'ON_THRESHOLD_BREACH',
                              label: 'On Threshold Breach',
                            },
                          ]}
                          disabled={!isDraft}
                          searchable={false}
                          onChange={setTriggerEvent}
                        />
                      </View>
                      <View style={{ width: 95 }}>
                        <Text style={styles.fieldLabel}>Priority</Text>
                        <TextInput
                          editable={isDraft}
                          keyboardType="numeric"
                          value={priorityOrder}
                          onChangeText={setPriorityOrder}
                          style={[
                            styles.input,
                            !isDraft && { backgroundColor: '#F1F5F9' },
                          ]}
                        />
                      </View>
                    </View>

                    <View style={styles.condHeaderRow}>
                      <Text style={styles.fieldLabel}>
                        Condition Rules ({conditions.length})
                      </Text>
                      {isDraft ? (
                        <TouchableOpacity
                          onPress={() =>
                            setConditions((prev) => [
                              ...prev,
                              { field: 'amount', operator: 'gte', value: 0 },
                            ])
                          }
                          style={styles.miniAddBtn}
                        >
                          <Plus size={12} color={WF_COLORS.sky} />
                          <Text style={styles.miniAddText}>Add Condition</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {conditions.map((cond, idx) => (
                      <View key={idx} style={styles.condRow}>
                        <View style={{ flex: 1.2 }}>
                          <WorkflowSelectField
                            value={cond.field}
                            options={[
                              { value: 'amount', label: 'Amount' },
                              { value: 'hours', label: 'Hours / Quantity' },
                              { value: 'department_id', label: 'Department' },
                              {
                                value: 'classification_tier',
                                label: 'Classification Tier',
                              },
                              { value: 'subtype', label: 'Request Subtype' },
                            ]}
                            disabled={!isDraft}
                            searchable={false}
                            onChange={(v) =>
                              setConditions((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, field: v } : c
                                )
                              )
                            }
                          />
                        </View>
                        <View style={{ width: 76 }}>
                          <WorkflowSelectField
                            value={cond.operator}
                            options={[
                              { value: 'gte', label: '>=' },
                              { value: 'gt', label: '>' },
                              { value: 'lte', label: '<=' },
                              { value: 'lt', label: '<' },
                              { value: 'eq', label: 'Equals' },
                              { value: 'in', label: 'In List' },
                            ]}
                            disabled={!isDraft}
                            searchable={false}
                            onChange={(v) =>
                              setConditions((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, operator: v } : c
                                )
                              )
                            }
                          />
                        </View>
                        {cond.field === 'department_id' &&
                        cond.operator === 'eq' ? (
                          <View style={{ flex: 1.1 }}>
                            <WorkflowSelectField
                              value={String(cond.value ?? '')}
                              options={deptOptions}
                              disabled={!isDraft}
                              onChange={(v) =>
                                setConditions((prev) =>
                                  prev.map((c, i) =>
                                    i === idx ? { ...c, value: Number(v) } : c
                                  )
                                )
                              }
                            />
                          </View>
                        ) : (
                          <TextInput
                            editable={isDraft}
                            value={String(cond.value ?? '')}
                            onChangeText={(v) =>
                              setConditions((prev) =>
                                prev.map((c, i) =>
                                  i === idx ? { ...c, value: v } : c
                                )
                              )
                            }
                            style={[styles.input, { flex: 1, marginBottom: 10 }]}
                          />
                        )}
                        {isDraft ? (
                          <TouchableOpacity
                            onPress={() =>
                              setConditions((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            style={{ padding: 6, marginBottom: 10 }}
                          >
                            <Trash2 size={14} color="#E11D48" />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ))}
                  </>
                )}
              </View>

              {/* SECTION 2: Ordered Approval Steps */}
              <View style={styles.card}>
                <View style={styles.stepHeaderTop}>
                  <Text style={styles.sectionHeading}>
                    2. Who Approves, In Order? ({steps.length})
                  </Text>
                  {isDraft ? (
                    <TouchableOpacity
                      onPress={() =>
                        setSteps((prev) => [
                          ...prev,
                          DEFAULT_NEW_STEP(prev.length + 1),
                        ])
                      }
                      style={styles.miniAddBtn}
                    >
                      <Plus size={12} color={WF_COLORS.sky} />
                      <Text style={styles.miniAddText}>Add Step</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View style={{ gap: 10 }}>
                  {steps.map((step, sIdx) => (
                    <View key={step.step_key || sIdx} style={styles.stepCard}>
                      <View style={styles.stepCardHead}>
                        <View style={styles.stepNumBadge}>
                          <Text style={styles.stepNumText}>{sIdx + 1}</Text>
                        </View>
                        <TextInput
                          editable={isDraft}
                          value={step.step_name}
                          onChangeText={(v) =>
                            updateStepField(sIdx, { step_name: v })
                          }
                          placeholder="Step name"
                          style={styles.stepTitleInput}
                        />
                        {isDraft ? (
                          <View style={{ flexDirection: 'row', gap: 4 }}>
                            <TouchableOpacity
                              onPress={() => moveStep(sIdx, -1)}
                              disabled={sIdx === 0}
                              style={styles.stepIconBtn}
                            >
                              <ArrowUp size={13} color={WF_COLORS.muted} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => moveStep(sIdx, 1)}
                              disabled={sIdx === steps.length - 1}
                              style={styles.stepIconBtn}
                            >
                              <ArrowDown size={13} color={WF_COLORS.muted} />
                            </TouchableOpacity>
                            {steps.length > 1 ? (
                              <TouchableOpacity
                                onPress={() =>
                                  setSteps((prev) =>
                                    prev
                                      .filter((_, i) => i !== sIdx)
                                      .map((s, idx) => ({
                                        ...s,
                                        step_order: idx + 1,
                                      }))
                                  )
                                }
                                style={styles.stepIconBtn}
                              >
                                <Trash2 size={13} color="#E11D48" />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.row2}>
                        <View style={{ flex: 1 }}>
                          <WorkflowSelectField
                            label="Execution"
                            value={step.execution_mode}
                            options={[
                              { value: 'SEQUENTIAL', label: 'Sequential' },
                              { value: 'PARALLEL', label: 'Parallel' },
                            ]}
                            disabled={!isDraft}
                            searchable={false}
                            onChange={(nextMode) =>
                              updateStepField(sIdx, {
                                execution_mode: nextMode,
                                assignees:
                                  nextMode === 'SEQUENTIAL'
                                    ? [
                                        step.assignees?.[0] ||
                                          DEFAULT_NEW_STEP(1).assignees![0],
                                      ]
                                    : step.assignees,
                              })
                            }
                          />
                        </View>
                        {step.execution_mode === 'PARALLEL' ? (
                          <View style={{ flex: 1 }}>
                            <WorkflowSelectField
                              label="Completion Rule"
                              value={step.completion_rule || 'ALL'}
                              options={[
                                { value: 'ALL', label: 'All Must Approve' },
                                { value: 'ANY', label: 'Any 1 Approves' },
                              ]}
                              disabled={!isDraft}
                              searchable={false}
                              onChange={(v) =>
                                updateStepField(sIdx, { completion_rule: v })
                              }
                            />
                          </View>
                        ) : null}
                      </View>

                      {/* Assignees */}
                      <View style={styles.assigneeHeaderRow}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Users size={12} color={WF_COLORS.navy} />
                          <Text style={styles.subLabel}>
                            Approver(s) ({(step.assignees || []).length})
                          </Text>
                        </View>
                        {isDraft && step.execution_mode === 'PARALLEL' ? (
                          <TouchableOpacity
                            onPress={() => addAssignee(sIdx)}
                            style={styles.miniAddBtn}
                          >
                            <Plus size={11} color={WF_COLORS.sky} />
                            <Text style={styles.miniAddText}>Add Approver</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>

                      {(step.assignees || []).map((asgn, aIdx) => (
                        <View key={aIdx} style={styles.assigneeCard}>
                          <WorkflowSelectField
                            label={`Approver ${aIdx + 1}`}
                            value={asgn.approver_type}
                            options={APPROVER_TYPE_OPTIONS}
                            disabled={!isDraft}
                            searchable={false}
                            onChange={(v) =>
                              updateAssignee(sIdx, aIdx, {
                                approver_type: v,
                              })
                            }
                          />

                          {asgn.approver_type === 'SPECIFIC_USER' ? (
                            <WorkflowSelectField
                              label="Select Person"
                              value={String(asgn.user_id || '')}
                              options={userOptions}
                              disabled={!isDraft}
                              onChange={(v) =>
                                updateAssignee(sIdx, aIdx, {
                                  user_id: v,
                                })
                              }
                            />
                          ) : null}

                          {asgn.approver_type === 'USER_TYPE' ||
                          asgn.approver_type === 'ROLE' ? (
                            <WorkflowSelectField
                              label="Select Role / User Type"
                              value={String(asgn.user_type_id || '')}
                              options={roleOptions}
                              disabled={!isDraft}
                              onChange={(v) =>
                                updateAssignee(sIdx, aIdx, {
                                  user_type_id: v,
                                })
                              }
                            />
                          ) : null}

                          {advancedMode ? (
                            <WorkflowSelectField
                              label="Fallback Approver (Optional)"
                              value={String(asgn.fallback_type || '')}
                              options={[
                                { value: '', label: 'None' },
                                ...APPROVER_TYPE_OPTIONS,
                              ]}
                              disabled={!isDraft}
                              searchable={false}
                              onChange={(v) =>
                                updateAssignee(sIdx, aIdx, {
                                  fallback_type: v || null,
                                })
                              }
                            />
                          ) : null}

                          {isDraft &&
                          step.execution_mode === 'PARALLEL' &&
                          (step.assignees || []).length > 1 ? (
                            <TouchableOpacity
                              onPress={() => removeAssignee(sIdx, aIdx)}
                              style={styles.removeAssigneeBtn}
                            >
                              <Trash2 size={12} color="#E11D48" />
                              <Text style={styles.removeAssigneeText}>
                                Remove Approver
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ))}

                      {/* SLA & Escalation */}
                      <View style={styles.row2}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>
                            Response Deadline (Hrs)
                          </Text>
                          <TextInput
                            editable={isDraft}
                            keyboardType="numeric"
                            value={
                              step.sla_hours != null
                                ? String(step.sla_hours)
                                : ''
                            }
                            onChangeText={(v) =>
                              updateStepField(sIdx, {
                                sla_hours: v ? Number(v) : null,
                              })
                            }
                            placeholder="24"
                            style={styles.input}
                          />
                        </View>
                        <View style={{ flex: 1.4 }}>
                          <WorkflowSelectField
                            label="Escalation Action"
                            value={
                              step.escalation?.action || 'ESCALATE_TO_ROLE'
                            }
                            options={[
                              {
                                value: 'NOTIFY_MANAGER',
                                label: 'Notify Manager',
                              },
                              {
                                value: 'ESCALATE_TO_ROLE',
                                label: 'Escalate to Dept Head',
                              },
                              {
                                value: 'REASSIGN_TO_ESCALATION_USER',
                                label: 'Reassign to Target',
                              },
                            ]}
                            disabled={!isDraft}
                            searchable={false}
                            onChange={(v) =>
                              updateStepField(sIdx, {
                                escalation: {
                                  ...(step.escalation || { enabled: true }),
                                  action: v,
                                },
                              })
                            }
                          />
                        </View>
                      </View>

                      <View>
                        <Text style={styles.fieldLabel}>
                          Max Approval Amount (Optional)
                        </Text>
                        <TextInput
                          editable={isDraft}
                          keyboardType="numeric"
                          value={
                            step.max_approval_amount != null
                              ? String(step.max_approval_amount)
                              : ''
                          }
                          onChangeText={(v) =>
                            updateStepField(sIdx, {
                              max_approval_amount: v ? Number(v) : null,
                            })
                          }
                          placeholder="Unlimited"
                          style={styles.input}
                        />
                      </View>
                    </View>
                  ))}
                </View>
              </View>

              {/* SECTION 3: Safety Guardrails */}
              <View style={styles.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    marginBottom: 10,
                  }}
                >
                  <ShieldCheck size={16} color={WF_COLORS.navy} />
                  <Text style={[styles.sectionHeading, { marginBottom: 0 }]}>
                    3. Safety Guardrails (SoD)
                  </Text>
                </View>

                <View style={styles.guardRow}>
                  <Text style={styles.guardLabel}>
                    Block users from approving their own request
                  </Text>
                  <Switch
                    disabled={!isDraft}
                    value={Boolean(sodPolicy.block_self_approval)}
                    onValueChange={(v) =>
                      setSodPolicy((p) => ({ ...p, block_self_approval: v }))
                    }
                    trackColor={{ false: '#CBD5E1', true: WF_COLORS.sky }}
                  />
                </View>
                <View style={styles.guardRow}>
                  <Text style={styles.guardLabel}>
                    Prevent same approver in consecutive steps
                  </Text>
                  <Switch
                    disabled={!isDraft}
                    value={Boolean(
                      sodPolicy.block_repeat_approver_across_steps
                    )}
                    onValueChange={(v) =>
                      setSodPolicy((p) => ({
                        ...p,
                        block_repeat_approver_across_steps: v,
                      }))
                    }
                    trackColor={{ false: '#CBD5E1', true: WF_COLORS.sky }}
                  />
                </View>
                <View style={styles.guardRow}>
                  <Text style={styles.guardLabel}>
                    Block conflicted backup delegation
                  </Text>
                  <Switch
                    disabled={!isDraft}
                    value={Boolean(sodPolicy.block_conflicted_delegation)}
                    onValueChange={(v) =>
                      setSodPolicy((p) => ({
                        ...p,
                        block_conflicted_delegation: v,
                      }))
                    }
                    trackColor={{ false: '#CBD5E1', true: WF_COLORS.sky }}
                  />
                </View>
              </View>
            </>
          )}
        </>
      )}

      {/* Create New Approval Rule Modal */}
      <Modal
        visible={createVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setCreateVisible(false)}
      >
        <SafeAreaView style={styles.modalWrap} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Create Approval Rule</Text>
            <TouchableOpacity
              onPress={() => setCreateVisible(false)}
              style={styles.closeModalBtn}
            >
              <X size={18} color={WF_COLORS.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={{ padding: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <WorkflowSelectField
              label="Request Type *"
              value={newRule.process_type}
              options={Object.values(PROCESS_TYPE_META).map((m) => ({
                value: m.key,
                label: m.label,
              }))}
              searchable={false}
              onChange={(v) => setNewRule((p) => ({ ...p, process_type: v }))}
            />
            <Text style={styles.fieldLabel}>Rule Name *</Text>
            <TextInput
              value={newRule.name}
              onChangeText={(v) => setNewRule((p) => ({ ...p, name: v }))}
              placeholder="e.g., Standard Expense Approval"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Description (Optional)</Text>
            <TextInput
              value={newRule.description}
              onChangeText={(v) =>
                setNewRule((p) => ({ ...p, description: v }))
              }
              placeholder="Describe when this rule should be used..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={3}
              style={[styles.input, { minHeight: 72, textAlignVertical: 'top' }]}
            />
            <TouchableOpacity
              onPress={() =>
                setNewRule((p) => ({
                  ...p,
                  publish_immediately: !p.publish_immediately,
                }))
              }
              style={styles.checkRow}
            >
              <CheckCircle2
                size={18}
                color={
                  newRule.publish_immediately ? WF_COLORS.sky : '#94A3B8'
                }
              />
              <Text style={styles.checkLabel}>
                Activate immediately with default Manager Approval step
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={saving}
              onPress={handleCreateNewRule}
              style={styles.createSubmitBtn}
            >
              <Text style={styles.createSubmitText}>
                {saving ? 'Creating...' : 'Create Rule'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  topToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  modeToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.navy,
  },
  newRuleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: WF_COLORS.sky,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
  },
  newRuleBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  loaderBox: {
    paddingVertical: 30,
    alignItems: 'center',
    gap: 8,
  },
  loaderText: {
    fontSize: 12,
    color: WF_COLORS.muted,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  emptySub: {
    fontSize: 12,
    color: WF_COLORS.muted,
    textAlign: 'center',
  },
  ruleStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  rulePill: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    maxWidth: 220,
  },
  rulePillActive: {
    backgroundColor: WF_COLORS.navy,
    borderColor: WF_COLORS.navy,
  },
  rulePillTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  rulePillSub: {
    fontSize: 10,
    color: WF_COLORS.muted,
    marginTop: 2,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 14,
  },
  ruleHeaderTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  ruleName: {
    fontSize: 15,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  ruleDesc: {
    fontSize: 12,
    color: WF_COLORS.muted,
  },
  switchCaption: {
    fontSize: 10,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  versionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  versionBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  versionBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
  editRuleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: WF_COLORS.navy,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  editRuleBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  saveDraftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  saveDraftBtnText: {
    color: WF_COLORS.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  publishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  publishBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  verChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
  },
  verChipActive: {
    borderColor: WF_COLORS.sky,
    backgroundColor: '#EFF6FF',
  },
  verChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: WF_COLORS.text,
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: WF_COLORS.text,
    backgroundColor: '#FFFFFF',
    marginBottom: 10,
  },
  infoBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    padding: 11,
  },
  infoBoxLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: WF_COLORS.muted,
    marginBottom: 2,
  },
  infoBoxVal: {
    fontSize: 13,
    fontWeight: '700',
    color: WF_COLORS.text,
  },
  row2: {
    flexDirection: 'row',
    gap: 8,
  },
  condHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  condRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  miniAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  miniAddText: {
    fontSize: 11,
    fontWeight: '700',
    color: WF_COLORS.sky,
  },
  stepHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  stepCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 12,
  },
  stepCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  stepNumBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: WF_COLORS.navy,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepNumText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  stepTitleInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: WF_COLORS.text,
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
    paddingVertical: 4,
  },
  stepIconBtn: {
    padding: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  assigneeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
  assigneeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    marginBottom: 8,
  },
  removeAssigneeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-end',
  },
  removeAssigneeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E11D48',
  },
  guardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 12,
  },
  guardLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: WF_COLORS.text,
  },
  modalWrap: {
    flex: 1,
    backgroundColor: WF_COLORS.bg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: WF_COLORS.border,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  closeModalBtn: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 10,
  },
  checkLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: WF_COLORS.text,
  },
  createSubmitBtn: {
    marginTop: 10,
    backgroundColor: WF_COLORS.sky,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  createSubmitText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
