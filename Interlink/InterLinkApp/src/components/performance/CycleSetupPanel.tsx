import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CalendarRange,
  FileText,
  Shield,
  Plus,
  Play,
  Send,
  Trash2,
  X,
  CheckSquare,
  Square,
} from 'lucide-react-native';
import { DateTimePickerField } from '../common/DateTimePickerField';
import {
  listReviewCycles,
  createReviewCycle,
  launchReviewCycle,
  releaseReviewCycle,
  listReviewTemplates,
  createReviewTemplate,
  getPerformancePolicy,
  updatePerformancePolicy,
  PerfReviewCycle,
  PerfReviewTemplate,
  PerfPolicy,
} from '../../api/performanceApi';
import {
  CYCLE_STATUS_LABELS,
  formatPerfLabel,
  AnonymityBadgePill,
  PerfOptionSelect,
} from './PerfUiShared';

export const CycleSetupPanel: React.FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'CYCLES' | 'TEMPLATES' | 'POLICY'>('CYCLES');

  const [cycles, setCycles] = useState<PerfReviewCycle[]>([]);
  const [templates, setTemplates] = useState<PerfReviewTemplate[]>([]);
  const [policy, setPolicy] = useState<PerfPolicy | null>(null);

  const [showCycleModal, setShowCycleModal] = useState(false);
  const [cycleForm, setCycleForm] = useState({
    name: '',
    cycle_type: 'QUARTERLY',
    template_id: '',
    start_date: '',
    end_date: '',
    self_review_deadline: '',
    manager_review_deadline: '',
    anonymity_mode: 'ANONYMOUS_TO_SUBJECT',
    min_anonymous_responses: '3',
    disclosure_timing: 'ON_MANAGER_RELEASE',
  });

  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [tplForm, setTplForm] = useState({
    name: '',
    description: '',
    sections_json: [
      {
        key: 'goals',
        title: 'Goal & KPI Attainment',
        weight: 50,
        type: 'RATING_AND_COMMENT',
        prompt: 'Evaluate goal delivery.',
      },
      {
        key: 'competencies',
        title: 'Core Competencies',
        weight: 35,
        type: 'COMPETENCY_RATINGS',
        prompt: 'Evaluate competencies.',
      },
      {
        key: 'values',
        title: 'Collaboration & Values',
        weight: 15,
        type: 'RATING_AND_COMMENT',
        prompt: 'Evaluate teamwork.',
      },
    ],
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, tRes, pRes] = await Promise.all([
        listReviewCycles(),
        listReviewTemplates(),
        getPerformancePolicy(),
      ]);
      if (cRes.success) setCycles(cRes.data || []);
      if (tRes.success) setTemplates(tRes.data || []);
      if (pRes.success && pRes.data) setPolicy(pRes.data);
    } catch {
      Alert.alert('Error', 'Failed to load cycle setup.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateCycle = async () => {
    if (!cycleForm.name.trim() || !cycleForm.start_date || !cycleForm.end_date) {
      Alert.alert('Required', 'Cycle Name, Start Date, and End Date are required.');
      return;
    }
    try {
      const res = await createReviewCycle({
        ...cycleForm,
        min_anonymous_responses: Number(cycleForm.min_anonymous_responses || 3),
        template_id: cycleForm.template_id || templates[0]?.id || null,
      });
      if (res.success) {
        Alert.alert('Created', 'Review cycle created.');
        setShowCycleModal(false);
        loadAll();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to create cycle.');
      }
    } catch {
      Alert.alert('Error', 'Failed to create cycle.');
    }
  };

  const handleLaunchCycle = (c: PerfReviewCycle) => {
    Alert.alert(
      'Launch Review Cycle',
      `Launch "${c.name}" and generate appraisal forms for all eligible employees?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Launch',
          onPress: async () => {
            const res = await launchReviewCycle(c.id);
            if (res.success) {
              Alert.alert('Launched', res.message || 'Cycle launched.');
              loadAll();
              onChanged?.();
            } else {
              Alert.alert('Notice', res.message || 'Failed to launch cycle.');
            }
          },
        },
      ]
    );
  };

  const handleReleaseCycle = (c: PerfReviewCycle) => {
    Alert.alert(
      'Release Reviews',
      `Release all reviews in "${c.name}" to employees?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Release',
          onPress: async () => {
            const res = await releaseReviewCycle(c.id);
            if (res.success) {
              Alert.alert('Released', res.message || 'Cycle released.');
              loadAll();
              onChanged?.();
            } else {
              Alert.alert('Notice', res.message || 'Failed to release cycle.');
            }
          },
        },
      ]
    );
  };

  const handleCreateTemplate = async () => {
    if (!tplForm.name.trim()) {
      Alert.alert('Required', 'Template Name is required.');
      return;
    }
    const total = tplForm.sections_json.reduce((s, x) => s + Number(x.weight || 0), 0);
    if (Math.round(total) !== 100) {
      Alert.alert('Weight Error', 'Template section weights must sum to 100%.');
      return;
    }
    try {
      const res = await createReviewTemplate({
        ...tplForm,
        rating_scale_json: [
          { score: 1, label: 'Needs Significant Improvement' },
          { score: 2, label: 'Developing' },
          { score: 3, label: 'Meets Expectations' },
          { score: 4, label: 'Exceeds Expectations' },
          { score: 5, label: 'Outstanding' },
        ],
      });
      if (res.success) {
        Alert.alert('Created', 'Review template created.');
        setShowTemplateModal(false);
        loadAll();
      } else {
        Alert.alert('Notice', res.message || 'Failed to create template.');
      }
    } catch {
      Alert.alert('Error', 'Failed to create template.');
    }
  };

  const handleSavePolicy = async () => {
    if (!policy) return;
    try {
      const res = await updatePerformancePolicy(policy);
      if (res.success) {
        Alert.alert('Saved', 'Retention & employee access policy saved.');
        loadAll();
      } else {
        Alert.alert('Notice', res.message || 'Failed to update policy.');
      }
    } catch {
      Alert.alert('Error', 'Failed to update policy.');
    }
  };

  const modalBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <View style={styles.root}>
      <View style={styles.headerBlock}>
        <Text style={styles.pageH2}>Review Cycle Setup &amp; Governance</Text>
        <Text style={styles.pageSub}>
          Configure review cycles, weighted templates, anonymity thresholds, and retention &amp;
          access policies.
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {[
          { key: 'CYCLES', label: 'Review Cycles', Icon: CalendarRange },
          { key: 'TEMPLATES', label: 'Review Templates', Icon: FileText },
          { key: 'POLICY', label: 'Retention & Access Policy', Icon: Shield },
        ].map((t) => {
          const active = activeTab === t.key;
          const IconComp = t.Icon;
          return (
            <TouchableOpacity
              key={t.key}
              style={[styles.subTabBtn, active && styles.subTabActive]}
              onPress={() => setActiveTab(t.key as any)}
            >
              <IconComp size={13} color={active ? '#FFFFFF' : '#5B6573'} />
              <Text style={[styles.subTabText, active && { color: '#FFFFFF' }]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {activeTab === 'CYCLES' && (
        <TouchableOpacity
          style={[styles.navyBtn, { alignSelf: 'flex-start' }]}
          onPress={() => setShowCycleModal(true)}
        >
          <Plus size={14} color="#FFFFFF" />
          <Text style={styles.whiteBtnText}>New Review Cycle</Text>
        </TouchableOpacity>
      )}
      {activeTab === 'TEMPLATES' && (
        <TouchableOpacity
          style={[styles.navyBtn, { alignSelf: 'flex-start' }]}
          onPress={() => setShowTemplateModal(true)}
        >
          <Plus size={14} color="#FFFFFF" />
          <Text style={styles.whiteBtnText}>New Template</Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
      ) : activeTab === 'CYCLES' ? (
        cycles.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.pageSub}>
              No review cycles configured yet. Tap "New Review Cycle" to start.
            </Text>
          </View>
        ) : (
          cycles.map((c) => (
            <View key={c.id} style={styles.card}>
              <View style={styles.badgesRow}>
                <View style={styles.typePill}>
                  <Text style={styles.typePillText}>{c.cycle_type}</Text>
                </View>
                <View style={styles.skyTag}>
                  <Text style={styles.skyTagText}>
                    {formatPerfLabel(CYCLE_STATUS_LABELS, c.status)}
                  </Text>
                </View>
              </View>
              <AnonymityBadgePill
                mode={c.anonymity_mode}
                minThreshold={c.min_anonymous_responses}
              />
              <Text style={styles.cardTitle}>{c.name}</Text>
              <Text style={styles.pageSub}>
                Template: <Text style={styles.bold}>{c.template_name || 'Default'}</Text> ·{' '}
                {String(c.start_date || '').slice(0, 10)} → {String(c.end_date || '').slice(0, 10)} ·{' '}
                Participants: {c.total_participants || 0} (Released: {c.released_count || 0})
              </Text>
              <View style={styles.rowGap8}>
                {c.status === 'DRAFT' && (
                  <TouchableOpacity
                    style={styles.skyBtn}
                    onPress={() => handleLaunchCycle(c)}
                  >
                    <Play size={13} color="#FFFFFF" />
                    <Text style={styles.whiteBtnText}>Launch Cycle</Text>
                  </TouchableOpacity>
                )}
                {c.status === 'ACTIVE' && (
                  <TouchableOpacity
                    style={styles.emeraldBtn}
                    onPress={() => handleReleaseCycle(c)}
                  >
                    <Send size={13} color="#FFFFFF" />
                    <Text style={styles.whiteBtnText}>Release Reviews</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))
        )
      ) : activeTab === 'TEMPLATES' ? (
        templates.map((t) => (
          <View key={t.id} style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{t.name}</Text>
              <View style={styles.emeraldTag}>
                <Text style={styles.emeraldTagText}>{t.is_active ? 'ACTIVE' : 'INACTIVE'}</Text>
              </View>
            </View>
            {t.description ? <Text style={styles.pageSub}>{t.description}</Text> : null}
            <View style={styles.secListDivider}>
              {(t.sections_json || []).map((sec) => (
                <View key={sec.key} style={styles.rowBetween}>
                  <Text style={styles.bold}>{sec.title}</Text>
                  <Text style={styles.weightTxt}>{sec.weight}%</Text>
                </View>
              ))}
            </View>
          </View>
        ))
      ) : policy ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Retention, Anonymity &amp; Employee Access Policy</Text>
          <Text style={styles.pageSub}>
            Configure how long review records are retained and when employees can access feedback
            and results.
          </Text>

          <Text style={styles.fldLbl}>Default Peer Feedback Privacy</Text>
          <PerfOptionSelect
            value={policy.default_anonymity_mode}
            options={[
              {
                value: 'ANONYMOUS_TO_SUBJECT',
                label: 'Anonymous (Hidden from colleague, visible to manager)',
              },
              {
                value: 'DOUBLE_BLIND_AGGREGATE',
                label: 'Strictly Confidential (Hidden from colleague & manager)',
              },
              { value: 'NAMED', label: 'Named (Show reviewer name)' },
            ]}
            title="Default Anonymity"
            onChange={(v) => setPolicy({ ...policy, default_anonymity_mode: v })}
          />

          <View style={styles.twoCol}>
            <View style={styles.flex1}>
              <Text style={styles.fldLbl}>Min Anon Replies</Text>
              <TextInput
                style={styles.textInput}
                keyboardType="numeric"
                value={String(policy.min_anonymous_responses)}
                onChangeText={(v) =>
                  setPolicy({ ...policy, min_anonymous_responses: Number(v || 1) })
                }
              />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.fldLbl}>Retain (Months)</Text>
              <TextInput
                style={styles.textInput}
                keyboardType="numeric"
                value={String(policy.retention_months)}
                onChangeText={(v) => setPolicy({ ...policy, retention_months: Number(v || 1) })}
              />
            </View>
          </View>

          <Text style={styles.fldLbl}>When Are Peer Comments Shared?</Text>
          <PerfOptionSelect
            value={policy.default_disclosure_timing}
            options={[
              { value: 'ON_MANAGER_RELEASE', label: 'When manager publishes review' },
              { value: 'AFTER_CYCLE_LOCK', label: 'After review cycle closes' },
              { value: 'IMMEDIATE_ON_SUBMIT', label: 'Right after peer submits' },
            ]}
            title="Disclosure Timing"
            onChange={(v) => setPolicy({ ...policy, default_disclosure_timing: v })}
          />

          <Text style={styles.fldLbl}>After Retention Period Ends</Text>
          <PerfOptionSelect
            value={policy.post_retention_action}
            options={[
              { value: 'ARCHIVE_READONLY', label: 'Keep as read-only archive' },
              { value: 'ANONYMIZE_COMMENTS', label: 'Remove names & comments' },
              { value: 'PURGE_SENSITIVE_NOTES', label: 'Delete private manager notes' },
            ]}
            title="Post-Retention Action"
            onChange={(v) => setPolicy({ ...policy, post_retention_action: v })}
          />

          <Text style={styles.fldLbl}>Former Employee Access Window (Days)</Text>
          <TextInput
            style={styles.textInput}
            keyboardType="numeric"
            value={String(policy.former_employee_access_days)}
            onChangeText={(v) =>
              setPolicy({ ...policy, former_employee_access_days: Number(v || 0) })
            }
          />

          <TouchableOpacity
            style={styles.checkRow}
            onPress={() =>
              setPolicy({ ...policy, allow_employee_export: !policy.allow_employee_export })
            }
          >
            {policy.allow_employee_export ? (
              <CheckSquare size={18} color="#17365D" />
            ) : (
              <Square size={18} color="#94A3B8" />
            )}
            <Text style={styles.checkLbl}>
              Allow employees to view/export their released appraisal summary
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.navyBtn, { alignSelf: 'flex-end' }]}
            onPress={handleSavePolicy}
          >
            <Text style={styles.whiteBtnText}>Save Policy</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* New Cycle Modal */}
      <Modal
        visible={showCycleModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCycleModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Create Performance Review Cycle</Text>
              <TouchableOpacity onPress={() => setShowCycleModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.fldLbl}>Cycle Name *</Text>
              <TextInput
                style={styles.textInput}
                value={cycleForm.name}
                onChangeText={(v) => setCycleForm({ ...cycleForm, name: v })}
                placeholder="2026 Q4 Annual Performance Review"
              />
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Cycle Type</Text>
                  <PerfOptionSelect
                    value={cycleForm.cycle_type}
                    options={[
                      { value: 'QUARTERLY', label: 'Quarterly' },
                      { value: 'SEMI_ANNUAL', label: 'Semi-Annual' },
                      { value: 'ANNUAL', label: 'Annual' },
                      { value: 'PROBATION', label: 'Probation' },
                    ]}
                    title="Cycle Type"
                    onChange={(v) => setCycleForm({ ...cycleForm, cycle_type: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Template</Text>
                  <PerfOptionSelect
                    value={cycleForm.template_id || String(templates[0]?.id || '')}
                    options={templates.map((t) => ({ value: String(t.id), label: t.name }))}
                    title="Template"
                    onChange={(v) => setCycleForm({ ...cycleForm, template_id: v })}
                  />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Start Date *</Text>
                  <DateTimePickerField
                    mode="date"
                    value={cycleForm.start_date}
                    onChange={(v) => setCycleForm({ ...cycleForm, start_date: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>End Date *</Text>
                  <DateTimePickerField
                    mode="date"
                    value={cycleForm.end_date}
                    onChange={(v) => setCycleForm({ ...cycleForm, end_date: v })}
                  />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Self-Review Deadline</Text>
                  <DateTimePickerField
                    mode="date"
                    value={cycleForm.self_review_deadline}
                    onChange={(v) => setCycleForm({ ...cycleForm, self_review_deadline: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Manager Deadline</Text>
                  <DateTimePickerField
                    mode="date"
                    value={cycleForm.manager_review_deadline}
                    onChange={(v) =>
                      setCycleForm({ ...cycleForm, manager_review_deadline: v })
                    }
                  />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Peer Anonymity Mode</Text>
                  <PerfOptionSelect
                    value={cycleForm.anonymity_mode}
                    options={[
                      { value: 'ANONYMOUS_TO_SUBJECT', label: 'Anonymous to Subject' },
                      { value: 'DOUBLE_BLIND_AGGREGATE', label: 'Double-Blind' },
                      { value: 'NAMED', label: 'Named' },
                    ]}
                    title="Anonymity Mode"
                    onChange={(v) => setCycleForm({ ...cycleForm, anonymity_mode: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Min Anon Replies</Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="numeric"
                    value={cycleForm.min_anonymous_responses}
                    onChangeText={(v) =>
                      setCycleForm({ ...cycleForm, min_anonymous_responses: v })
                    }
                  />
                </View>
              </View>
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowCycleModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleCreateCycle}>
                  <Text style={styles.whiteBtnText}>Create Cycle</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* New Template Modal */}
      <Modal
        visible={showTemplateModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowTemplateModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>New Review Template</Text>
              <TouchableOpacity onPress={() => setShowTemplateModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.fldLbl}>Template Name *</Text>
              <TextInput
                style={styles.textInput}
                value={tplForm.name}
                onChangeText={(v) => setTplForm({ ...tplForm, name: v })}
              />
              <Text style={styles.fldLbl}>Description</Text>
              <TextInput
                style={styles.textInput}
                value={tplForm.description}
                onChangeText={(v) => setTplForm({ ...tplForm, description: v })}
              />
              <View style={styles.rowBetween}>
                <Text style={styles.fldLbl}>Weighted Sections (must total 100%)</Text>
                <TouchableOpacity
                  onPress={() =>
                    setTplForm({
                      ...tplForm,
                      sections_json: [
                        ...tplForm.sections_json,
                        {
                          key: `sec_${Date.now()}`,
                          title: 'New Section',
                          weight: 0,
                          type: 'RATING_AND_COMMENT',
                          prompt: '',
                        },
                      ],
                    })
                  }
                >
                  <Text style={styles.linkBlue}>+ Add Section</Text>
                </TouchableOpacity>
              </View>
              {tplForm.sections_json.map((sec, idx) => (
                <View key={sec.key} style={styles.tplSecRow}>
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    value={sec.title}
                    onChangeText={(v) => {
                      const copy = [...tplForm.sections_json];
                      copy[idx].title = v;
                      setTplForm({ ...tplForm, sections_json: copy });
                    }}
                  />
                  <TextInput
                    style={[styles.textInput, { width: 64 }]}
                    keyboardType="numeric"
                    value={String(sec.weight)}
                    onChangeText={(v) => {
                      const copy = [...tplForm.sections_json];
                      copy[idx].weight = Number(v || 0);
                      setTplForm({ ...tplForm, sections_json: copy });
                    }}
                  />
                  <TouchableOpacity
                    onPress={() =>
                      setTplForm({
                        ...tplForm,
                        sections_json: tplForm.sections_json.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Trash2 size={15} color="#E11D48" />
                  </TouchableOpacity>
                </View>
              ))}
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowTemplateModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleCreateTemplate}>
                  <Text style={styles.whiteBtnText}>Save Template</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  bold: { fontWeight: '700', color: '#17212F' },
  twoCol: { flexDirection: 'row', gap: 10 },
  rowGap8: { flexDirection: 'row', gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  root: { gap: 12 },
  headerBlock: { gap: 2 },
  pageH2: { fontSize: 18, fontWeight: '800', color: '#17212F' },
  pageSub: { fontSize: 12, color: '#5B6573', lineHeight: 17 },
  subTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  subTabActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  subTabText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
  navyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#17365D',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  skyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2878C7',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 9,
  },
  emeraldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#059669',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 9,
  },
  whiteBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 26,
    alignItems: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 9,
  },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  typePill: {
    backgroundColor: '#17365D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  typePillText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  skyTag: {
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  skyTagText: { fontSize: 10, fontWeight: '800', color: '#2878C7' },
  emeraldTag: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  emeraldTagText: { fontSize: 10, fontWeight: '800', color: '#047857' },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: '#17212F', flexShrink: 1 },
  secListDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
    gap: 6,
  },
  weightTxt: { fontSize: 12, fontWeight: '800', color: '#2878C7' },
  fldLbl: { fontSize: 11.5, fontWeight: '700', color: '#17212F', marginTop: 4 },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 12.5,
    color: '#17212F',
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  checkLbl: { fontSize: 12, fontWeight: '600', color: '#17212F', flex: 1 },
  linkBlue: { fontSize: 12, fontWeight: '700', color: '#2878C7' },
  tplSecRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: '#17212F', flex: 1 },
  modalBody: { padding: 16, gap: 8 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 8 },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
});
