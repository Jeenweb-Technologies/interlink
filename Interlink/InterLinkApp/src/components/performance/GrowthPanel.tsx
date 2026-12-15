import React, { useEffect, useState, useCallback, useMemo } from 'react';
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
  Award,
  Plus,
  Save,
  ArrowUpRight,
  GraduationCap,
  Trash2,
  X,
} from 'lucide-react-native';
import { DateTimePickerField } from '../common/DateTimePickerField';
import {
  getUserSkills,
  upsertUserSkills,
  createCompetency,
  listDevelopmentPlans,
  createDevelopmentPlan,
  addLearningGoal,
  updateLearningGoal,
  deleteLearningGoal,
  listCompetencies,
  PerfMeta,
  PerfUserSkill,
  PerfDevelopmentPlan,
  PerfLearningGoal,
} from '../../api/performanceApi';
import {
  SkillLevelButtons,
  GoalProgressBar,
  PerfOptionSelect,
} from './PerfUiShared';

type SubHub = 'skills' | 'plans';

interface GrowthPanelProps {
  meta: PerfMeta | null;
  initialSubHub?: SubHub;
  initialUserId?: string;
}

export const GrowthPanel: React.FC<GrowthPanelProps> = ({
  meta,
  initialSubHub = 'skills',
  initialUserId,
}) => {
  const insets = useSafeAreaInsets();
  const [subHub, setSubHub] = useState<SubHub>(initialSubHub);
  const [targetUserId, setTargetUserId] = useState(
    initialUserId || String(meta?.currentUserId || '')
  );
  const [loading, setLoading] = useState(true);

  // Skills Profile
  const [skills, setSkills] = useState<PerfUserSkill[]>([]);
  const [savingSkills, setSavingSkills] = useState(false);
  const [showCompModal, setShowCompModal] = useState(false);
  const [newComp, setNewComp] = useState({
    name: '',
    category: 'TECHNICAL',
    description: '',
  });
  const [improveSkill, setImproveSkill] = useState<PerfUserSkill | null>(null);
  const [gapLearnForm, setGapLearnForm] = useState({
    title: '',
    activity_type: 'COURSE',
    target_date: '',
    description: '',
  });

  // Development Plans
  const [plans, setPlans] = useState<PerfDevelopmentPlan[]>([]);
  const [competencies, setCompetencies] = useState<
    Array<{ id: number; name: string; category: string }>
  >([]);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planForm, setPlanForm] = useState({
    title: '',
    period_label: '2026',
    career_aspiration: '',
  });
  const [goalPlanId, setGoalPlanId] = useState<number | null>(null);
  const [lgForm, setLgForm] = useState({
    title: '',
    description: '',
    competency_id: '',
    activity_type: 'COURSE',
    resource_url: '',
    target_date: '',
  });

  useEffect(() => {
    setSubHub(initialSubHub);
  }, [initialSubHub]);

  useEffect(() => {
    if (initialUserId) setTargetUserId(initialUserId);
    else if (!targetUserId && meta?.currentUserId) {
      setTargetUserId(String(meta.currentUserId));
    }
  }, [initialUserId, meta?.currentUserId, targetUserId]);

  const loadSkillsData = useCallback(async () => {
    const uid = targetUserId || String(meta?.currentUserId || '');
    if (!uid) return;
    setLoading(true);
    try {
      const res = await getUserSkills(uid);
      if (res.success) setSkills(res.data || []);
    } catch {
      Alert.alert('Error', 'Failed to load skills profile.');
    } finally {
      setLoading(false);
    }
  }, [targetUserId, meta?.currentUserId]);

  const loadPlansData = useCallback(async () => {
    const uid = targetUserId || String(meta?.currentUserId || '');
    if (!uid) return;
    setLoading(true);
    try {
      const [pRes, cRes] = await Promise.all([
        listDevelopmentPlans(uid),
        listCompetencies(),
      ]);
      if (pRes.success) setPlans(pRes.data || []);
      if (cRes.success) setCompetencies(cRes.data || []);
    } catch {
      Alert.alert('Error', 'Failed to load development plans.');
    } finally {
      setLoading(false);
    }
  }, [targetUserId, meta?.currentUserId]);

  useEffect(() => {
    if (subHub === 'skills') loadSkillsData();
    else loadPlansData();
  }, [subHub, loadSkillsData, loadPlansData]);

  const selectableUsers = useMemo(
    () =>
      (meta?.users || []).filter(
        (u) =>
          meta?.permissions?.isAdmin ||
          meta?.permissions?.performance_admin?.read ||
          Number(u.id) === Number(meta?.currentUserId) ||
          (meta?.managedUserIds || []).includes(Number(u.id))
      ),
    [meta]
  );

  const isSelf = !targetUserId || Number(targetUserId) === Number(meta?.currentUserId);
  const canVerify = Boolean(
    !isSelf ||
      meta?.permissions?.isAdmin ||
      meta?.permissions?.performance_reviews?.update
  );
  const isAdmin = Boolean(
    meta?.permissions?.isAdmin || meta?.permissions?.performance_admin?.write
  );

  const handleSkillChange = (compId: number, field: string, value: any) => {
    setSkills((prev) =>
      prev.map((s) =>
        Number(s.competency_id) === Number(compId) ? { ...s, [field]: value } : s
      )
    );
  };

  const handleSaveSkills = async () => {
    setSavingSkills(true);
    try {
      const res = await upsertUserSkills(
        targetUserId,
        skills.map((s) => ({
          competency_id: s.competency_id,
          self_level: Number(s.self_level || 1),
          manager_level: s.manager_level ? Number(s.manager_level) : null,
          target_level: Number(s.target_level || 3),
          evidence_notes: s.evidence_notes || '',
        }))
      );
      if (res.success) {
        Alert.alert('Saved', 'Skills profile saved.');
        loadSkillsData();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save skills.');
      }
    } catch {
      Alert.alert('Error', 'Failed to save skills.');
    } finally {
      setSavingSkills(false);
    }
  };

  const handleCreateComp = async () => {
    if (!newComp.name.trim()) {
      Alert.alert('Required', 'Competency name is required.');
      return;
    }
    try {
      const res = await createCompetency(newComp);
      if (res.success) {
        Alert.alert('Added', 'Competency created.');
        setShowCompModal(false);
        setNewComp({ name: '', category: 'TECHNICAL', description: '' });
        loadSkillsData();
      } else {
        Alert.alert('Notice', res.message || 'Failed to create competency.');
      }
    } catch {
      Alert.alert('Error', 'Failed to create competency.');
    }
  };

  const handleAddLearningFromGap = async () => {
    if (!improveSkill || !gapLearnForm.title.trim()) {
      Alert.alert('Required', 'Learning goal title is required.');
      return;
    }
    try {
      const uid = Number(targetUserId || meta?.currentUserId);
      const pRes = await listDevelopmentPlans(uid);
      const existingPlans = pRes.data || [];
      let activePlan: any =
        existingPlans.find((p) => p.status === 'ACTIVE') || existingPlans[0];

      if (!activePlan) {
        const created = await createDevelopmentPlan({
          user_id: uid,
          title: 'Growth & Learning Plan',
          period_label: String(new Date().getFullYear()),
          career_aspiration: '',
        });
        activePlan = { id: created.id || (created.data as any)?.id };
      }

      if (!activePlan?.id) {
        Alert.alert('Error', 'Could not resolve development plan.');
        return;
      }

      const addRes = await addLearningGoal(activePlan.id, {
        ...gapLearnForm,
        competency_id: improveSkill.competency_id,
      });
      if (addRes.success) {
        Alert.alert('Added', 'Learning goal added to Growth Plan.');
        setImproveSkill(null);
      } else {
        Alert.alert('Notice', addRes.message || 'Failed to add learning goal.');
      }
    } catch {
      Alert.alert('Error', 'Failed to add learning goal.');
    }
  };

  const handleCreatePlan = async () => {
    if (!planForm.title.trim()) {
      Alert.alert('Required', 'Plan title is required.');
      return;
    }
    try {
      const res = await createDevelopmentPlan({
        ...planForm,
        user_id: Number(targetUserId || meta?.currentUserId),
      });
      if (res.success) {
        Alert.alert('Created', 'Development plan created.');
        setShowPlanModal(false);
        setPlanForm({ title: '', period_label: '2026', career_aspiration: '' });
        loadPlansData();
      } else {
        Alert.alert('Notice', res.message || 'Failed to create plan.');
      }
    } catch {
      Alert.alert('Error', 'Failed to create plan.');
    }
  };

  const handleAddLg = async () => {
    if (!goalPlanId || !lgForm.title.trim()) {
      Alert.alert('Required', 'Learning goal title is required.');
      return;
    }
    try {
      const res = await addLearningGoal(goalPlanId, lgForm);
      if (res.success) {
        Alert.alert('Added', 'Learning goal added.');
        setGoalPlanId(null);
        setLgForm({
          title: '',
          description: '',
          competency_id: '',
          activity_type: 'COURSE',
          resource_url: '',
          target_date: '',
        });
        loadPlansData();
      } else {
        Alert.alert('Notice', res.message || 'Failed to add learning goal.');
      }
    } catch {
      Alert.alert('Error', 'Failed to add learning goal.');
    }
  };

  const handleUpdateLgProgress = async (lg: PerfLearningGoal, pct: number) => {
    try {
      const res = await updateLearningGoal(lg.id, { progress_pct: pct });
      if (res.success) loadPlansData();
      else Alert.alert('Notice', res.message || 'Failed to update learning goal.');
    } catch {
      Alert.alert('Error', 'Failed to update learning goal.');
    }
  };

  const handleDeleteLg = async (id: number) => {
    try {
      const res = await deleteLearningGoal(id);
      if (res.success) loadPlansData();
    } catch {
      Alert.alert('Error', 'Failed to delete learning goal.');
    }
  };

  const modalBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <View style={styles.root}>
      {/* Sub-Hub Tabs */}
      <View style={styles.hubTabsRow}>
        <TouchableOpacity
          style={[styles.hubTabBtn, subHub === 'skills' && styles.hubTabActive]}
          onPress={() => setSubHub('skills')}
        >
          <Text style={[styles.hubTabText, subHub === 'skills' && styles.hubTabTextActive]}>
            Skills Profile
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.hubTabBtn, subHub === 'plans' && styles.hubTabActive]}
          onPress={() => setSubHub('plans')}
        >
          <Text style={[styles.hubTabText, subHub === 'plans' && styles.hubTabTextActive]}>
            Growth &amp; Learning Plan
          </Text>
        </TouchableOpacity>
      </View>

      {selectableUsers.length > 1 && (
        <PerfOptionSelect
          value={targetUserId}
          options={selectableUsers.map((u) => ({ value: String(u.id), label: u.name }))}
          title="Select Team Member"
          searchable
          onChange={setTargetUserId}
        />
      )}

      {subHub === 'skills' ? (
        <View style={styles.sectionWrap}>
          <View style={styles.headerBlock}>
            <Text style={styles.pageH2}>Skills Profile</Text>
            <Text style={styles.pageSub}>
              Rate your skills from Beginner (1) to Expert (5), compare with your manager's
              feedback, and spot areas to grow.
            </Text>
          </View>

          <View style={styles.rowGap8}>
            {isAdmin && (
              <TouchableOpacity
                style={styles.outlineBtn}
                onPress={() => setShowCompModal(true)}
              >
                <Plus size={14} color="#17212F" />
                <Text style={styles.outlineBtnText}>Add Skill</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.navyBtn}
              disabled={savingSkills}
              onPress={handleSaveSkills}
            >
              <Save size={14} color="#FFFFFF" />
              <Text style={styles.whiteBtnText}>Save Profile</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
          ) : skills.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No Competencies Configured</Text>
              <Text style={styles.emptySub}>
                Competencies added by HR will appear here for self and manager assessment.
              </Text>
            </View>
          ) : (
            skills.map((s) => {
              const effective = Number(s.manager_level || s.self_level || 0);
              const gap = Math.max(0, Number(s.target_level || 3) - effective);

              return (
                <View key={s.competency_id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={styles.catTag}>
                      <Text style={styles.catTagText}>{s.category}</Text>
                    </View>
                    {gap > 0 ? (
                      <View style={styles.gapWarnPill}>
                        <Text style={styles.gapWarnText}>
                          {gap} level{gap > 1 ? 's' : ''} to target
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.gapOkPill}>
                        <Text style={styles.gapOkText}>Target Met</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.rowCenterGap6}>
                    <Award size={15} color="#2878C7" />
                    <Text style={styles.cardTitle}>{s.name}</Text>
                  </View>
                  {s.description ? <Text style={styles.pageSub}>{s.description}</Text> : null}

                  <SkillLevelButtons
                    label="My Rating"
                    value={s.self_level || 1}
                    disabled={!isSelf}
                    onChange={(v) => handleSkillChange(s.competency_id, 'self_level', v)}
                  />
                  <SkillLevelButtons
                    label="Manager Rating"
                    value={s.manager_level || 0}
                    disabled={!canVerify}
                    allowUnset
                    onChange={(v) => handleSkillChange(s.competency_id, 'manager_level', v)}
                  />
                  <SkillLevelButtons
                    label="Goal Level"
                    value={s.target_level || 3}
                    onChange={(v) => handleSkillChange(s.competency_id, 'target_level', v)}
                  />

                  <TextInput
                    style={styles.textInput}
                    value={s.evidence_notes || ''}
                    onChangeText={(v) => handleSkillChange(s.competency_id, 'evidence_notes', v)}
                    placeholder="Evidence or project examples..."
                    placeholderTextColor="#94A3B8"
                  />

                  <View style={styles.rowBetween}>
                    <Text style={styles.verifiedTxt}>
                      {s.verified_by_name
                        ? `Verified by ${s.verified_by_name}`
                        : 'Not yet manager-verified'}
                    </Text>
                    {gap > 0 && (
                      <TouchableOpacity
                        style={styles.rowCenterGap4}
                        onPress={() => {
                          setImproveSkill(s);
                          setGapLearnForm({
                            title: `Build ${s.name}`,
                            activity_type: 'COURSE',
                            target_date: '',
                            description: '',
                          });
                        }}
                      >
                        <Text style={styles.linkBlue}>Improve This Skill</Text>
                        <ArrowUpRight size={13} color="#2878C7" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : (
        /* GROWTH & LEARNING PLAN */
        <View style={styles.sectionWrap}>
          <View style={styles.headerRow}>
            <View style={styles.flex1}>
              <Text style={styles.pageH2}>Growth &amp; Learning Plan</Text>
              <Text style={styles.pageSub}>
                Create personal learning goals, courses, and mentorship steps to build new skills.
              </Text>
            </View>
            <TouchableOpacity style={styles.navyBtn} onPress={() => setShowPlanModal(true)}>
              <Plus size={14} color="#FFFFFF" />
              <Text style={styles.whiteBtnText}>New Plan</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
          ) : plans.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No Development Plans Yet</Text>
              <Text style={styles.emptySub}>
                Create an individual development plan to track learning goals, certifications, and
                career milestones.
              </Text>
              <TouchableOpacity style={styles.navyBtn} onPress={() => setShowPlanModal(true)}>
                <Text style={styles.whiteBtnText}>+ Create Development Plan</Text>
              </TouchableOpacity>
            </View>
          ) : (
            plans.map((p) => (
              <View key={p.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={[styles.rowCenterGap6, styles.flex1]}>
                    <GraduationCap size={16} color="#2878C7" />
                    <Text style={styles.cardTitle}>{p.title}</Text>
                  </View>
                  <View style={styles.catTag}>
                    <Text style={styles.catTagText}>
                      {p.period_label} · {p.status}
                    </Text>
                  </View>
                </View>

                {p.career_aspiration ? (
                  <Text style={styles.pageSub}>
                    <Text style={styles.bold}>Career Aspiration: </Text>
                    {p.career_aspiration}
                  </Text>
                ) : null}

                <GoalProgressBar value={p.overall_progress_pct} label="Plan Completion" />

                <TouchableOpacity
                  style={[styles.skyBtn, { alignSelf: 'flex-start' }]}
                  onPress={() => setGoalPlanId(p.id)}
                >
                  <Plus size={13} color="#FFFFFF" />
                  <Text style={styles.whiteBtnText}>Learning Goal</Text>
                </TouchableOpacity>

                {(p.learning_goals || []).length === 0 ? (
                  <Text style={styles.emptySub}>
                    No learning activities added to this plan yet.
                  </Text>
                ) : (
                  (p.learning_goals || []).map((lg) => (
                    <View key={lg.id} style={styles.lgCard}>
                      <View style={styles.rowBetween}>
                        <View style={styles.lgBadges}>
                          <View style={styles.typePill}>
                            <Text style={styles.typePillText}>{lg.activity_type}</Text>
                          </View>
                          {lg.competency_name ? (
                            <View style={styles.compBadge}>
                              <Text style={styles.compBadgeText}>{lg.competency_name}</Text>
                            </View>
                          ) : null}
                        </View>
                        <TouchableOpacity onPress={() => handleDeleteLg(lg.id)}>
                          <Trash2 size={14} color="#E11D48" />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.lgTitle}>{lg.title}</Text>
                      {lg.description ? <Text style={styles.pageSub}>{lg.description}</Text> : null}
                      <GoalProgressBar
                        value={lg.progress_pct}
                        label={
                          lg.target_date
                            ? `Target: ${String(lg.target_date).slice(0, 10)}`
                            : lg.status || 'Progress'
                        }
                        onChange={(pct) => handleUpdateLgProgress(lg, pct)}
                      />
                    </View>
                  ))
                )}
              </View>
            ))
          )}
        </View>
      )}

      {/* Add Competency Modal */}
      <Modal
        visible={showCompModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCompModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Skill / Competency</Text>
              <TouchableOpacity onPress={() => setShowCompModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.fldLbl}>Competency Name *</Text>
              <TextInput
                style={styles.textInput}
                value={newComp.name}
                onChangeText={(v) => setNewComp({ ...newComp, name: v })}
              />
              <Text style={styles.fldLbl}>Category</Text>
              <PerfOptionSelect
                value={newComp.category}
                options={[
                  { value: 'CORE', label: 'Core' },
                  { value: 'TECHNICAL', label: 'Technical' },
                  { value: 'LEADERSHIP', label: 'Leadership' },
                  { value: 'FUNCTIONAL', label: 'Functional' },
                ]}
                title="Competency Category"
                onChange={(v) => setNewComp({ ...newComp, category: v })}
              />
              <Text style={styles.fldLbl}>Description</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 60 }]}
                multiline
                value={newComp.description}
                onChangeText={(v) => setNewComp({ ...newComp, description: v })}
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowCompModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleCreateComp}>
                  <Text style={styles.whiteBtnText}>Create Competency</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Improve Skill -> Learning Goal Modal */}
      <Modal
        visible={Boolean(improveSkill)}
        transparent
        animationType="slide"
        onRequestClose={() => setImproveSkill(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Add Learning Goal for {improveSkill?.name}
              </Text>
              <TouchableOpacity onPress={() => setImproveSkill(null)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.pageSub}>
                This adds a step straight into the Growth &amp; Learning Plan without leaving this
                page.
              </Text>
              <Text style={styles.fldLbl}>Learning Goal Title *</Text>
              <TextInput
                style={styles.textInput}
                value={gapLearnForm.title}
                onChangeText={(v) => setGapLearnForm({ ...gapLearnForm, title: v })}
              />
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Activity Type</Text>
                  <PerfOptionSelect
                    value={gapLearnForm.activity_type}
                    options={[
                      { value: 'COURSE', label: 'Course' },
                      { value: 'MENTORSHIP', label: 'Mentorship' },
                      { value: 'PROJECT', label: 'Stretch Project' },
                      { value: 'CERTIFICATION', label: 'Certification' },
                      { value: 'READING', label: 'Reading' },
                    ]}
                    title="Activity Type"
                    onChange={(v) => setGapLearnForm({ ...gapLearnForm, activity_type: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Target Date</Text>
                  <DateTimePickerField
                    mode="date"
                    value={gapLearnForm.target_date}
                    onChange={(v) => setGapLearnForm({ ...gapLearnForm, target_date: v })}
                  />
                </View>
              </View>
              <Text style={styles.fldLbl}>Notes</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 56 }]}
                multiline
                value={gapLearnForm.description}
                onChangeText={(v) => setGapLearnForm({ ...gapLearnForm, description: v })}
                placeholder="Resource link, mentor name, or milestone..."
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setImproveSkill(null)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.skyBtn} onPress={handleAddLearningFromGap}>
                  <Text style={styles.whiteBtnText}>Save to Growth Plan</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Create Development Plan Modal */}
      <Modal
        visible={showPlanModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPlanModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Create Development Plan</Text>
              <TouchableOpacity onPress={() => setShowPlanModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.fldLbl}>Plan Title *</Text>
              <TextInput
                style={styles.textInput}
                value={planForm.title}
                onChangeText={(v) => setPlanForm({ ...planForm, title: v })}
                placeholder="2026 Engineering Growth Roadmap"
              />
              <Text style={styles.fldLbl}>Period</Text>
              <TextInput
                style={styles.textInput}
                value={planForm.period_label}
                onChangeText={(v) => setPlanForm({ ...planForm, period_label: v })}
              />
              <Text style={styles.fldLbl}>What role or skill are you aiming for?</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 66 }]}
                multiline
                value={planForm.career_aspiration}
                onChangeText={(v) => setPlanForm({ ...planForm, career_aspiration: v })}
                placeholder="e.g. Grow into a Senior Lead role or master cloud architecture..."
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowPlanModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleCreatePlan}>
                  <Text style={styles.whiteBtnText}>Create Plan</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Add Learning Goal Modal */}
      <Modal
        visible={Boolean(goalPlanId)}
        transparent
        animationType="slide"
        onRequestClose={() => setGoalPlanId(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Learning Goal</Text>
              <TouchableOpacity onPress={() => setGoalPlanId(null)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.fldLbl}>Title *</Text>
              <TextInput
                style={styles.textInput}
                value={lgForm.title}
                onChangeText={(v) => setLgForm({ ...lgForm, title: v })}
              />
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Activity Type</Text>
                  <PerfOptionSelect
                    value={lgForm.activity_type}
                    options={[
                      { value: 'COURSE', label: 'Course' },
                      { value: 'MENTORSHIP', label: 'Mentorship' },
                      { value: 'PROJECT', label: 'Stretch Project' },
                      { value: 'CERTIFICATION', label: 'Certification' },
                      { value: 'READING', label: 'Reading' },
                    ]}
                    title="Activity Type"
                    onChange={(v) => setLgForm({ ...lgForm, activity_type: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Target Date</Text>
                  <DateTimePickerField
                    mode="date"
                    value={lgForm.target_date}
                    onChange={(v) => setLgForm({ ...lgForm, target_date: v })}
                  />
                </View>
              </View>
              <Text style={styles.fldLbl}>Linked Competency (Optional)</Text>
              <PerfOptionSelect
                value={lgForm.competency_id}
                options={[
                  { value: '', label: 'None' },
                  ...competencies.map((c) => ({ value: String(c.id), label: c.name })),
                ]}
                title="Competency"
                searchable
                onChange={(v) => setLgForm({ ...lgForm, competency_id: v })}
              />
              <Text style={styles.fldLbl}>Description</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 56 }]}
                multiline
                value={lgForm.description}
                onChangeText={(v) => setLgForm({ ...lgForm, description: v })}
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setGoalPlanId(null)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.skyBtn} onPress={handleAddLg}>
                  <Text style={styles.whiteBtnText}>Add Goal</Text>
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
  rowCenterGap4: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowCenterGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { gap: 12 },
  hubTabsRow: { flexDirection: 'row', gap: 8 },
  hubTabBtn: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  hubTabActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  hubTabText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
  hubTabTextActive: { color: '#FFFFFF' },
  sectionWrap: { gap: 12 },
  headerBlock: { gap: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pageH2: { fontSize: 18, fontWeight: '800', color: '#17212F' },
  pageSub: { fontSize: 12, color: '#5B6573', lineHeight: 17 },
  navyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#17365D',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
  },
  skyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2878C7',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
  },
  whiteBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '700', color: '#17212F' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '800', color: '#17212F' },
  emptySub: { fontSize: 12, color: '#5B6573', textAlign: 'center' },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: '#17212F', flexShrink: 1 },
  catTag: {
    backgroundColor: '#F6F8FB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  catTagText: { fontSize: 10.5, fontWeight: '700', color: '#2878C7' },
  gapWarnPill: {
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gapWarnText: { fontSize: 11, fontWeight: '700', color: '#B45309' },
  gapOkPill: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gapOkText: { fontSize: 11, fontWeight: '700', color: '#047857' },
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
  verifiedTxt: { fontSize: 11, color: '#5B6573' },
  linkBlue: { fontSize: 11.5, fontWeight: '700', color: '#2878C7' },
  lgCard: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 7,
  },
  lgBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, flex: 1 },
  typePill: {
    backgroundColor: '#17365D',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  typePillText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  compBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  compBadgeText: { fontSize: 10, fontWeight: '700', color: '#5B6573' },
  lgTitle: { fontSize: 13.5, fontWeight: '800', color: '#17212F' },
  fldLbl: { fontSize: 11.5, fontWeight: '700', color: '#17212F', marginTop: 4 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: '#17212F', flex: 1 },
  modalBody: { padding: 16, gap: 8 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 6 },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
});
