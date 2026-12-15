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
import {
  AlertTriangle,
  Calendar,
  Check,
  Edit2,
  Flag,
  Layers,
  Plus,
  Shield,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  createProjectMilestoneApi,
  createProjectPhaseApi,
  createProjectRiskApi,
  deleteProjectMilestoneApi,
  deleteProjectPhaseApi,
  deleteProjectRiskApi,
  fetchProjectMilestones,
  fetchProjectRisks,
  ProjectDetailData,
  ProjectMilestone,
  ProjectPhase,
  ProjectRisk,
  updateProjectMilestoneApi,
  updateProjectPhaseApi,
  updateProjectRiskApi,
} from '../../api/projectApi';
import { DateTimePickerField } from '../common/DateTimePickerField';

interface ProjectMilestonesRisksPanelProps {
  projectId: number | string;
  project: ProjectDetailData | null;
  canEdit: boolean;
  canDelete: boolean;
  openMilestoneSignal?: number;
  onUpdated: () => void;
}

const formatDispDate = (dateValue?: string | null) => {
  if (!dateValue) return '—';
  const ymd = String(dateValue).slice(0, 10);
  const parts = ymd.split('-').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString();
  }
  const d = new Date(dateValue);
  return Number.isNaN(d.getTime()) ? String(dateValue) : d.toLocaleDateString();
};

const RISK_CATEGORIES = ['technical', 'financial', 'schedule', 'resource', 'operational'];
const RISK_STATUSES = ['identified', 'mitigating', 'monitored', 'closed'];

export const ProjectMilestonesRisksPanel: React.FC<
  ProjectMilestonesRisksPanelProps
> = ({
  projectId,
  project,
  canEdit,
  canDelete,
  openMilestoneSignal = 0,
  onUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [milestones, setMilestones] = useState<ProjectMilestone[]>([]);
  const [risks, setRisks] = useState<ProjectRisk[]>([]);
  const [matrix, setMatrix] = useState<Record<number, Record<number, ProjectRisk[]>>>({});

  // Milestone Modal
  const [msModalVisible, setMsModalVisible] = useState(false);
  const [editingMs, setEditingMs] = useState<ProjectMilestone | null>(null);
  const [msTitle, setMsTitle] = useState('');
  const [msDate, setMsDate] = useState('');
  const [msPhaseId, setMsPhaseId] = useState<number | null>(null);
  const [msSaving, setMsSaving] = useState(false);

  // Phase Modal
  const [phaseModalVisible, setPhaseModalVisible] = useState(false);
  const [editingPhase, setEditingPhase] = useState<ProjectPhase | null>(null);
  const [phaseName, setPhaseName] = useState('');
  const [phaseStart, setPhaseStart] = useState('');
  const [phaseEnd, setPhaseEnd] = useState('');
  const [phaseSaving, setPhaseSaving] = useState(false);

  // Risk Modal
  const [riskModalVisible, setRiskModalVisible] = useState(false);
  const [riskTitle, setRiskTitle] = useState('');
  const [riskCategory, setRiskCategory] = useState('technical');
  const [riskProb, setRiskProb] = useState(3);
  const [riskImpact, setRiskImpact] = useState(3);
  const [riskMitigation, setRiskMitigation] = useState('');
  const [riskSaving, setRiskSaving] = useState(false);

  const phases = project?.phases || [];
  const projectStartYmd = project?.start_date ? String(project.start_date).slice(0, 10) : '';
  const projectEndYmd = project?.end_date ? String(project.end_date).slice(0, 10) : '';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, rRes] = await Promise.all([
        fetchProjectMilestones(projectId).catch(() => null),
        fetchProjectRisks(projectId).catch(() => null),
      ]);
      if (mRes?.success) {
        setMilestones(Array.isArray(mRes.data) ? mRes.data : []);
      }
      if (rRes?.success && rRes.data) {
        const d: any = rRes.data;
        setRisks(Array.isArray(d) ? d : d.risks || []);
        setMatrix(d.matrix || {});
      }
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (openMilestoneSignal > 0) {
      openCreateMilestone();
    }
  }, [openMilestoneSignal]);

  const validateMilestoneDate = (dueYmd: string, phaseId: number | null) => {
    if (!dueYmd) return { error: 'Target due date is required.', warning: null };
    if (projectStartYmd && dueYmd < projectStartYmd) {
      return {
        error: `Due date (${formatDispDate(dueYmd)}) cannot be before project start (${formatDispDate(projectStartYmd)}).`,
        warning: null,
      };
    }
    if (projectEndYmd && dueYmd > projectEndYmd) {
      return {
        error: `Due date (${formatDispDate(dueYmd)}) cannot be after project end (${formatDispDate(projectEndYmd)}).`,
        warning: null,
      };
    }
    if (phaseId) {
      const ph = phases.find((p) => Number(p.id) === Number(phaseId));
      const pStart = ph?.start_date ? String(ph.start_date).slice(0, 10) : '';
      const pEnd = ph?.end_date ? String(ph.end_date).slice(0, 10) : '';
      if ((pStart && dueYmd < pStart) || (pEnd && dueYmd > pEnd)) {
        return {
          error: null,
          warning: `Date falls outside "${ph?.name}" phase window (${pStart || '—'} to ${pEnd || '—'}).`,
        };
      }
    }
    return { error: null, warning: null };
  };

  const openCreateMilestone = () => {
    setEditingMs(null);
    setMsTitle('');
    setMsDate(projectEndYmd || new Date().toISOString().slice(0, 10));
    setMsPhaseId(null);
    setMsModalVisible(true);
  };

  const openEditMilestone = (m: ProjectMilestone) => {
    setEditingMs(m);
    setMsTitle(m.title || m.name || '');
    setMsDate(m.due_date ? String(m.due_date).slice(0, 10) : '');
    setMsPhaseId(m.phase_id ? Number(m.phase_id) : null);
    setMsModalVisible(true);
  };

  const handleSaveMilestone = async () => {
    if (!msTitle.trim() || !msDate) {
      Alert.alert('Required', 'Milestone title and target due date are required.');
      return;
    }
    const check = validateMilestoneDate(msDate, msPhaseId);
    if (check.error) {
      Alert.alert('Invalid Date', check.error);
      return;
    }
    setMsSaving(true);
    try {
      const payload = {
        title: msTitle.trim(),
        due_date: msDate,
        phase_id: msPhaseId,
      };
      const res = editingMs
        ? await updateProjectMilestoneApi(editingMs.id, payload)
        : await createProjectMilestoneApi(projectId, payload);
      if (res.success) {
        setMsModalVisible(false);
        await loadAll();
        onUpdated();
      } else {
        Alert.alert('Error', res.message || 'Failed to save milestone.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save milestone.');
    } finally {
      setMsSaving(false);
    }
  };

  const handleToggleMilestone = async (m: ProjectMilestone) => {
    if (!canEdit) return;
    const nextStatus = m.status === 'achieved' ? 'pending' : 'achieved';
    const achievedDate =
      nextStatus === 'achieved' ? new Date().toISOString().slice(0, 10) : null;
    try {
      const res = await updateProjectMilestoneApi(m.id, {
        status: nextStatus,
        achieved_date: achievedDate,
      });
      if (res.success) {
        await loadAll();
        onUpdated();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update milestone.');
    }
  };

  const handleDeleteMilestone = (m: ProjectMilestone) => {
    Alert.alert('Delete Milestone', `Delete "${m.title || m.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteProjectMilestoneApi(m.id);
          if (res.success) {
            await loadAll();
            onUpdated();
          }
        },
      },
    ]);
  };

  const handleSavePhase = async () => {
    if (!phaseName.trim()) {
      Alert.alert('Required', 'Phase name is required.');
      return;
    }
    setPhaseSaving(true);
    try {
      const payload = {
        name: phaseName.trim(),
        start_date: phaseStart || null,
        end_date: phaseEnd || null,
      };
      const res = editingPhase
        ? await updateProjectPhaseApi(editingPhase.id, payload)
        : await createProjectPhaseApi(projectId, payload);
      if (res.success) {
        setPhaseModalVisible(false);
        setPhaseName('');
        setPhaseStart('');
        setPhaseEnd('');
        setEditingPhase(null);
        onUpdated();
      } else {
        Alert.alert('Error', res.message || 'Failed to save phase.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save phase.');
    } finally {
      setPhaseSaving(false);
    }
  };

  const handleDeletePhase = (ph: ProjectPhase) => {
    Alert.alert('Delete Phase', `Delete phase "${ph.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteProjectPhaseApi(ph.id);
          if (res.success) onUpdated();
        },
      },
    ]);
  };

  const handleCreateRisk = async () => {
    if (!riskTitle.trim()) {
      Alert.alert('Required', 'Risk title is required.');
      return;
    }
    setRiskSaving(true);
    try {
      const res = await createProjectRiskApi(projectId, {
        title: riskTitle.trim(),
        category: riskCategory,
        probability: riskProb,
        impact: riskImpact,
        mitigation_plan: riskMitigation.trim(),
      });
      if (res.success) {
        setRiskTitle('');
        setRiskMitigation('');
        setRiskModalVisible(false);
        await loadAll();
        onUpdated();
      } else {
        Alert.alert('Error', res.message || 'Failed to log risk.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to log risk.');
    } finally {
      setRiskSaving(false);
    }
  };

  const handleCycleRiskStatus = async (r: ProjectRisk) => {
    if (!canEdit) return;
    const idx = RISK_STATUSES.indexOf((r.status || 'identified').toLowerCase());
    const next = RISK_STATUSES[(idx + 1) % RISK_STATUSES.length];
    const res = await updateProjectRiskApi(r.id, { status: next });
    if (res.success) {
      await loadAll();
      onUpdated();
    }
  };

  const handleDeleteRisk = (r: ProjectRisk) => {
    Alert.alert('Delete Risk', `Remove risk "${r.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteProjectRiskApi(r.id);
          if (res.success) {
            await loadAll();
            onUpdated();
          }
        },
      },
    ]);
  };

  const dateValidation = msDate
    ? validateMilestoneDate(msDate, msPhaseId)
    : { error: null, warning: null };

  const localToday = new Date().toISOString().slice(0, 10);

  if (loading) {
    return (
      <View style={styles.loaderBox}>
        <ActivityIndicator size="small" color="#17365D" />
        <Text style={styles.loaderText}>Loading phases, milestones & risks...</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {/* PHASES CARD */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Layers size={15} color="#17365D" />
            <Text style={styles.cardTitle}>Project Phases ({phases.length})</Text>
          </View>
          {canEdit ? (
            <TouchableOpacity
              onPress={() => {
                setEditingPhase(null);
                setPhaseName('');
                setPhaseStart(projectStartYmd);
                setPhaseEnd(projectEndYmd);
                setPhaseModalVisible(true);
              }}
              style={styles.addChipBtn}
            >
              <Plus size={12} color="#17365D" />
              <Text style={styles.addChipText}>Add Phase</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {phases.length === 0 ? (
          <Text style={styles.emptyText}>No phases defined yet.</Text>
        ) : (
          <View style={{ gap: 6 }}>
            {phases.map((ph, idx) => (
              <View key={ph.id} style={styles.phaseRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.phaseTitle}>
                    {idx + 1}. {ph.name}
                  </Text>
                  <Text style={styles.phaseDates}>
                    {formatDispDate(ph.start_date)} → {formatDispDate(ph.end_date)}
                  </Text>
                </View>
                {canEdit ? (
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity
                      onPress={() => {
                        setEditingPhase(ph);
                        setPhaseName(ph.name);
                        setPhaseStart(ph.start_date ? String(ph.start_date).slice(0, 10) : '');
                        setPhaseEnd(ph.end_date ? String(ph.end_date).slice(0, 10) : '');
                        setPhaseModalVisible(true);
                      }}
                      style={styles.iconAction}
                    >
                      <Edit2 size={13} color="#2878C7" />
                    </TouchableOpacity>
                    {canDelete ? (
                      <TouchableOpacity
                        onPress={() => handleDeletePhase(ph)}
                        style={styles.iconAction}
                      >
                        <Trash2 size={13} color="#DC2626" />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </View>

      {/* MILESTONES & GATES CARD */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Flag size={15} color="#2878C7" />
            <Text style={styles.cardTitle}>
              Milestones & Gates ({milestones.length})
            </Text>
          </View>
          {canEdit ? (
            <TouchableOpacity
              onPress={openCreateMilestone}
              style={styles.addChipBtn}
            >
              <Plus size={12} color="#17365D" />
              <Text style={styles.addChipText}>Add Gate</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {milestones.length === 0 ? (
          <Text style={styles.emptyText}>
            No milestones defined. Add stage gates to track progress.
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {milestones.map((m) => {
              const isDone = m.status === 'achieved';
              const dueYmd = m.due_date ? String(m.due_date).slice(0, 10) : '';
              const isOverdue =
                !isDone && (Boolean(m.is_overdue) || (Boolean(dueYmd) && dueYmd < localToday));
              return (
                <View
                  key={m.id}
                  style={[
                    styles.msRow,
                    isDone && { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
                    isOverdue && { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' },
                  ]}
                >
                  <TouchableOpacity
                    disabled={!canEdit}
                    onPress={() => handleToggleMilestone(m)}
                    style={[
                      styles.msCheckbox,
                      isDone && { backgroundColor: '#10B981', borderColor: '#059669' },
                    ]}
                  >
                    {isDone ? <Check size={12} color="#FFFFFF" /> : null}
                  </TouchableOpacity>

                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.msTitle,
                        isDone && { textDecorationLine: 'line-through', color: '#64748B' },
                      ]}
                    >
                      {m.title || m.name}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                      <Text
                        style={[
                          styles.msSub,
                          isOverdue && { color: '#BE123C', fontWeight: '700' },
                        ]}
                      >
                        {formatDispDate(m.due_date)}
                        {isOverdue ? ' • Overdue' : ''}
                      </Text>
                      {m.phase_name ? (
                        <Text style={styles.phasePill}>{m.phase_name}</Text>
                      ) : null}
                    </View>
                  </View>

                  {canEdit ? (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => openEditMilestone(m)}
                        style={styles.iconAction}
                      >
                        <Edit2 size={13} color="#2878C7" />
                      </TouchableOpacity>
                      {canDelete ? (
                        <TouchableOpacity
                          onPress={() => handleDeleteMilestone(m)}
                          style={styles.iconAction}
                        >
                          <Trash2 size={13} color="#DC2626" />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* 5x5 RISK MATRIX & ACTIVE RISK REGISTER */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Shield size={15} color="#D97706" />
            <Text style={styles.cardTitle}>
              5×5 Risk Matrix & Register ({risks.length})
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setRiskModalVisible(true)}
            style={styles.primaryChipBtn}
          >
            <Plus size={12} color="#FFFFFF" />
            <Text style={styles.primaryChipText}>Log Risk</Text>
          </TouchableOpacity>
        </View>

        {/* 5x5 Grid */}
        <View style={styles.matrixWrap}>
          <Text style={styles.matrixAxis}>
            Probability (5→1) × Impact (1→5)
          </Text>
          {[5, 4, 3, 2, 1].map((p) => (
            <View key={p} style={styles.matrixRow}>
              {[1, 2, 3, 4, 5].map((i) => {
                const count = (matrix?.[p]?.[i] || []).length;
                const score = p * i;
                const bg =
                  score >= 16
                    ? '#FEE2E2'
                    : score >= 10
                    ? '#FEF3C7'
                    : score >= 5
                    ? '#FEF9C3'
                    : '#DCFCE7';
                return (
                  <View key={`${p}_${i}`} style={[styles.matrixCell, { backgroundColor: bg }]}>
                    <Text style={styles.matrixScore}>{score}</Text>
                    {count > 0 ? (
                      <View style={styles.matrixCountBadge}>
                        <Text style={styles.matrixCountText}>{count}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>

        {/* Risk List */}
        {risks.length === 0 ? (
          <Text style={styles.emptyText}>No risks logged yet.</Text>
        ) : (
          <View style={{ gap: 8, marginTop: 10 }}>
            {risks.map((r) => {
              const score = Number(r.severity_score || (Number(r.probability || 3) * Number(r.impact || 3)));
              const sevColor =
                score >= 16 ? '#B91C1C' : score >= 10 ? '#B45309' : '#047857';
              const sevBg =
                score >= 16 ? '#FEE2E2' : score >= 10 ? '#FEF3C7' : '#ECFDF5';
              const plan = r.mitigation_plan || r.mitigation_strategy;

              return (
                <View key={r.id} style={styles.riskCard}>
                  <View style={styles.riskTop}>
                    <Text style={styles.riskTitle} numberOfLines={2}>
                      {r.title}
                    </Text>
                    <View style={[styles.sevBadge, { backgroundColor: sevBg }]}>
                      <Text style={[styles.sevText, { color: sevColor }]}>
                        {score} ({r.probability || 3}×{r.impact || 3})
                      </Text>
                    </View>
                  </View>
                  {plan ? (
                    <Text style={styles.riskPlan}>Mitigation: {plan}</Text>
                  ) : null}
                  <View style={styles.riskFoot}>
                    <Text style={styles.riskMeta}>
                      {(r.category || 'technical').toUpperCase()}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        disabled={!canEdit}
                        onPress={() => handleCycleRiskStatus(r)}
                        style={styles.statusChip}
                      >
                        <Text style={styles.statusChipText}>
                          {(r.status || 'identified').toUpperCase()}
                        </Text>
                      </TouchableOpacity>
                      {canDelete ? (
                        <TouchableOpacity onPress={() => handleDeleteRisk(r)}>
                          <Trash2 size={14} color="#DC2626" />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Milestone Add/Edit Modal */}
      <Modal
        visible={msModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setMsModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingMs ? 'Edit Milestone' : 'Add Stage Milestone'}
              </Text>
              <TouchableOpacity onPress={() => setMsModalVisible(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.fieldLabel}>Milestone Title *</Text>
              <TextInput
                value={msTitle}
                onChangeText={setMsTitle}
                placeholder="e.g., Architecture Sign-Off"
                style={styles.textInput}
              />

              <DateTimePickerField
                label="Target Due Date *"
                mode="date"
                value={msDate}
                onChange={setMsDate}
              />

              {dateValidation.error ? (
                <View style={styles.errBox}>
                  <AlertTriangle size={14} color="#DC2626" />
                  <Text style={styles.errText}>{dateValidation.error}</Text>
                </View>
              ) : dateValidation.warning ? (
                <View style={styles.warnBox}>
                  <AlertTriangle size={14} color="#D97706" />
                  <Text style={styles.warnText}>{dateValidation.warning}</Text>
                </View>
              ) : null}

              {phases.length > 0 ? (
                <View style={{ marginTop: 8 }}>
                  <Text style={styles.fieldLabel}>Associated Phase</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginVertical: 4 }}
                  >
                    <TouchableOpacity
                      onPress={() => setMsPhaseId(null)}
                      style={[
                        styles.chipOpt,
                        msPhaseId === null && styles.chipOptActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipOptText,
                          msPhaseId === null && { color: '#FFFFFF' },
                        ]}
                      >
                        Project-level
                      </Text>
                    </TouchableOpacity>
                    {phases.map((p) => (
                      <TouchableOpacity
                        key={p.id}
                        onPress={() => setMsPhaseId(p.id)}
                        style={[
                          styles.chipOpt,
                          msPhaseId === p.id && styles.chipOptActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipOptText,
                            msPhaseId === p.id && { color: '#FFFFFF' },
                          ]}
                        >
                          {p.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              <TouchableOpacity
                disabled={msSaving || Boolean(dateValidation.error)}
                onPress={handleSaveMilestone}
                style={[
                  styles.saveBtn,
                  (msSaving || Boolean(dateValidation.error)) && { opacity: 0.5 },
                ]}
              >
                <Text style={styles.saveBtnText}>
                  {msSaving ? 'Saving...' : editingMs ? 'Update Milestone' : 'Save Milestone'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Phase Add/Edit Modal */}
      <Modal
        visible={phaseModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPhaseModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingPhase ? 'Edit Phase' : 'Add Project Phase'}
              </Text>
              <TouchableOpacity onPress={() => setPhaseModalVisible(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text style={styles.fieldLabel}>Phase Name *</Text>
            <TextInput
              value={phaseName}
              onChangeText={setPhaseName}
              placeholder="e.g., Discovery & Architecture"
              style={styles.textInput}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <DateTimePickerField
                  label="Start Date"
                  mode="date"
                  value={phaseStart}
                  onChange={setPhaseStart}
                />
              </View>
              <View style={{ flex: 1 }}>
                <DateTimePickerField
                  label="End Date"
                  mode="date"
                  value={phaseEnd}
                  onChange={setPhaseEnd}
                />
              </View>
            </View>
            <TouchableOpacity
              disabled={phaseSaving}
              onPress={handleSavePhase}
              style={styles.saveBtn}
            >
              <Text style={styles.saveBtnText}>
                {phaseSaving ? 'Saving...' : editingPhase ? 'Update Phase' : 'Create Phase'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Log Risk Modal */}
      <Modal
        visible={riskModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setRiskModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Log Initiative Risk</Text>
              <TouchableOpacity onPress={() => setRiskModalVisible(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.fieldLabel}>Threat Title *</Text>
              <TextInput
                value={riskTitle}
                onChangeText={setRiskTitle}
                placeholder="e.g., Third-party vendor API rate limits"
                style={styles.textInput}
              />

              <Text style={styles.fieldLabel}>Category</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, marginBottom: 10 }}
              >
                {RISK_CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setRiskCategory(c)}
                    style={[
                      styles.chipOpt,
                      riskCategory === c && styles.chipOptActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipOptText,
                        riskCategory === c && { color: '#FFFFFF' },
                      ]}
                    >
                      {c}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Probability (1-5)</Text>
              <View style={styles.numRow}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity
                    key={n}
                    onPress={() => setRiskProb(n)}
                    style={[
                      styles.numBtn,
                      riskProb === n && styles.numBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.numText,
                        riskProb === n && { color: '#FFFFFF' },
                      ]}
                    >
                      {n}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Impact (1-5)</Text>
              <View style={styles.numRow}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity
                    key={n}
                    onPress={() => setRiskImpact(n)}
                    style={[
                      styles.numBtn,
                      riskImpact === n && styles.numBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.numText,
                        riskImpact === n && { color: '#FFFFFF' },
                      ]}
                    >
                      {n}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Mitigation Plan</Text>
              <TextInput
                value={riskMitigation}
                onChangeText={setRiskMitigation}
                placeholder="Preventative actions and fallback strategy..."
                multiline
                numberOfLines={3}
                style={[styles.textInput, { minHeight: 70, textAlignVertical: 'top' }]}
              />

              <TouchableOpacity
                disabled={riskSaving}
                onPress={handleCreateRisk}
                style={styles.saveBtn}
              >
                <Text style={styles.saveBtnText}>
                  {riskSaving ? 'Saving...' : 'Save Risk'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  loaderBox: { padding: 24, alignItems: 'center', gap: 8 },
  loaderText: { fontSize: 12, color: '#64748B' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#17212F' },
  addChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  addChipText: { fontSize: 11, fontWeight: '800', color: '#17365D' },
  primaryChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#17365D',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  primaryChipText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  emptyText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    paddingVertical: 10,
  },
  phaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  phaseTitle: { fontSize: 13, fontWeight: '700', color: '#17212F' },
  phaseDates: { fontSize: 11, color: '#64748B', marginTop: 2 },
  msRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
  },
  msCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  msTitle: { fontSize: 13, fontWeight: '700', color: '#17212F' },
  msSub: { fontSize: 11, color: '#64748B' },
  phasePill: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  iconAction: { padding: 6, borderRadius: 7, backgroundColor: '#FFFFFF' },
  matrixWrap: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 4,
  },
  matrixAxis: {
    fontSize: 10,
    fontWeight: '800',
    color: '#17365D',
    marginBottom: 4,
  },
  matrixRow: { flexDirection: 'row', gap: 4 },
  matrixCell: {
    flex: 1,
    height: 36,
    borderRadius: 6,
    padding: 4,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.08)',
  },
  matrixScore: { fontSize: 9, fontWeight: '700', color: '#334155' },
  matrixCountBadge: {
    alignSelf: 'flex-end',
    backgroundColor: '#1E293B',
    paddingHorizontal: 5,
    borderRadius: 8,
  },
  matrixCountText: { fontSize: 9, fontWeight: '800', color: '#FFFFFF' },
  riskCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 11,
    gap: 6,
  },
  riskTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  riskTitle: { flex: 1, fontSize: 13, fontWeight: '800', color: '#17212F' },
  sevBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
  sevText: { fontSize: 10, fontWeight: '800' },
  riskPlan: { fontSize: 11, color: '#475569' },
  riskFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  riskMeta: { fontSize: 10, fontWeight: '700', color: '#64748B' },
  statusChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusChipText: { fontSize: 10, fontWeight: '800', color: '#17365D' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#17212F' },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 5,
    marginTop: 6,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#17212F',
    marginBottom: 8,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 8,
    marginTop: 4,
  },
  errText: { flex: 1, fontSize: 11, color: '#DC2626', fontWeight: '600' },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    padding: 8,
    marginTop: 4,
  },
  warnText: { flex: 1, fontSize: 11, color: '#B45309', fontWeight: '600' },
  chipOpt: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  chipOptActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  chipOptText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'capitalize',
  },
  numRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  numBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  numBtnActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  numText: { fontSize: 13, fontWeight: '800', color: '#475569' },
  saveBtn: {
    backgroundColor: '#17365D',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
