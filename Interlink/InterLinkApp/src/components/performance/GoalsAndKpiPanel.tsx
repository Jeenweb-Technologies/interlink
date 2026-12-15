import React, { useEffect, useState, useMemo, useCallback } from 'react';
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
  Plus,
  Search,
  GitBranch,
  Table2,
  Trash2,
  TrendingUp,
  History,
  ChevronDown,
  ChevronUp,
  Library,
  ArrowUpRight,
  Archive,
  X,
} from 'lucide-react-native';
import {
  listGoals,
  createGoal,
  updateGoal,
  deleteGoal,
  getGoalCheckins,
  addGoalCheckin,
  listKpis,
  createKpi,
  updateKpi,
  deleteKpi,
  PerfGoal,
  PerfKpi,
  PerfMeta,
} from '../../api/performanceApi';
import {
  GOAL_TYPE_LABELS,
  GOAL_STATUS_LABELS,
  GOAL_STATUS_COLORS,
  KPI_DIRECTION_LABELS,
  formatPerfLabel,
  GoalProgressBar,
  PerfOptionSelect,
} from './PerfUiShared';

type SubHub = 'goals' | 'kpis';

interface GoalsAndKpiPanelProps {
  meta: PerfMeta | null;
  initialSubHub?: SubHub;
  onChanged?: () => void;
}

export const GoalsAndKpiPanel: React.FC<GoalsAndKpiPanelProps> = ({
  meta,
  initialSubHub = 'goals',
  onChanged,
}) => {
  const insets = useSafeAreaInsets();
  const [subHub, setSubHub] = useState<SubHub>(initialSubHub);
  const [loading, setLoading] = useState(true);
  const [goals, setGoals] = useState<PerfGoal[]>([]);
  const [kpis, setKpis] = useState<PerfKpi[]>([]);

  // Goals filters & view
  const [viewMode, setViewMode] = useState<'TREE' | 'TABLE'>('TREE');
  const [searchGoal, setSearchGoal] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Goal Create/Edit Modal
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [showAdvancedGoal, setShowAdvancedGoal] = useState(false);
  const [editingGoal, setEditingGoal] = useState<PerfGoal | null>(null);
  const [goalForm, setGoalForm] = useState({
    title: '',
    description: '',
    goal_type: 'OBJECTIVE',
    parent_goal_id: '',
    owner_user_id: '',
    department_id: '',
    kpi_id: '',
    period_label: '2026-Q4',
    metric_unit: '%',
    baseline_value: '0',
    target_value: '100',
    current_value: '0',
    weight_pct: '100',
    visibility: 'PUBLIC',
    status: 'ON_TRACK',
  });

  // Goal Progress Check-in Modal
  const [checkinGoal, setCheckinGoal] = useState<PerfGoal | null>(null);
  const [checkinHistory, setCheckinHistory] = useState<any[]>([]);
  const [checkinForm, setCheckinForm] = useState({
    new_value: '0',
    progress_pct: 0,
    confidence_level: 'HIGH',
    status: 'ON_TRACK',
    note: '',
  });

  // KPI Library Filters & Modal
  const [searchKpi, setSearchKpi] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [showKpiModal, setShowKpiModal] = useState(false);
  const [editingKpi, setEditingKpi] = useState<PerfKpi | null>(null);
  const [kpiForm, setKpiForm] = useState({
    code: '',
    name: '',
    description: '',
    category: 'Delivery',
    department_id: '',
    unit_type: 'PERCENT',
    direction: 'HIGHER_IS_BETTER',
    default_target: '100',
    calculation_formula: '',
  });

  const canManageKpi = Boolean(
    meta?.permissions?.isAdmin ||
      meta?.permissions?.performance_admin?.write ||
      meta?.permissions?.performance_admin?.update
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [gRes, kRes] = await Promise.all([listGoals(), listKpis()]);
      if (gRes.success) setGoals(gRes.data || []);
      if (kRes.success) setKpis(kRes.data || []);
    } catch {
      Alert.alert('Error', 'Failed to load Goals & KPIs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Goals derived lists
  const periods = useMemo(
    () => Array.from(new Set(goals.map((g) => g.period_label).filter(Boolean))),
    [goals]
  );

  const filteredGoals = useMemo(() => {
    return goals.filter((g) => {
      if (periodFilter && g.period_label !== periodFilter) return false;
      if (statusFilter && g.status !== statusFilter) return false;
      if (searchGoal.trim()) {
        const q = searchGoal.trim().toLowerCase();
        return (
          (g.title || '').toLowerCase().includes(q) ||
          (g.owner_name || '').toLowerCase().includes(q) ||
          (g.department_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [goals, periodFilter, statusFilter, searchGoal]);

  const treeNodes = useMemo(() => {
    const byId = new Map<number, PerfGoal & { children: any[] }>(
      filteredGoals.map((g) => [g.id, { ...g, children: [] }])
    );
    const roots: Array<PerfGoal & { children: any[] }> = [];
    for (const node of byId.values()) {
      if (node.parent_goal_id && byId.has(node.parent_goal_id)) {
        byId.get(node.parent_goal_id)!.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }, [filteredGoals]);

  // KPI derived lists
  const kpiCategories = useMemo(
    () => Array.from(new Set(kpis.map((k) => k.category).filter(Boolean))),
    [kpis]
  );

  const filteredKpis = useMemo(() => {
    return kpis.filter((k) => {
      if (categoryFilter && k.category !== categoryFilter) return false;
      if (searchKpi.trim()) {
        const q = searchKpi.trim().toLowerCase();
        return (
          (k.code || '').toLowerCase().includes(q) ||
          (k.name || '').toLowerCase().includes(q) ||
          (k.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [kpis, categoryFilter, searchKpi]);

  const openCreateGoalModal = (parentGoalId = '', adoptKpi: PerfKpi | null = null) => {
    setEditingGoal(null);
    setShowAdvancedGoal(Boolean(parentGoalId));
    setGoalForm({
      title: adoptKpi ? adoptKpi.name : '',
      description: adoptKpi ? adoptKpi.description || '' : '',
      goal_type: adoptKpi ? 'KPI_TARGET' : parentGoalId ? 'KEY_RESULT' : 'OBJECTIVE',
      parent_goal_id: parentGoalId ? String(parentGoalId) : '',
      owner_user_id: String(meta?.currentUserId || ''),
      department_id: adoptKpi?.department_id ? String(adoptKpi.department_id) : '',
      kpi_id: adoptKpi ? String(adoptKpi.id) : '',
      period_label: '2026-Q4',
      metric_unit: adoptKpi
        ? adoptKpi.unit_type === 'PERCENT'
          ? '%'
          : adoptKpi.unit_type
        : '%',
      baseline_value: '0',
      target_value: adoptKpi ? String(Number(adoptKpi.default_target || 100)) : '100',
      current_value: '0',
      weight_pct: '100',
      visibility: 'PUBLIC',
      status: 'ON_TRACK',
    });
    setShowGoalModal(true);
  };

  const openEditGoalModal = (g: PerfGoal) => {
    setEditingGoal(g);
    setShowAdvancedGoal(false);
    setGoalForm({
      title: g.title || '',
      description: g.description || '',
      goal_type: g.goal_type,
      parent_goal_id: g.parent_goal_id ? String(g.parent_goal_id) : '',
      owner_user_id: String(g.owner_user_id || meta?.currentUserId || ''),
      department_id: g.department_id ? String(g.department_id) : '',
      kpi_id: g.kpi_id ? String(g.kpi_id) : '',
      period_label: g.period_label || '2026-Q4',
      metric_unit: g.metric_unit || '%',
      baseline_value: String(Number(g.baseline_value || 0)),
      target_value: String(Number(g.target_value || 100)),
      current_value: String(Number(g.current_value || 0)),
      weight_pct: String(Number(g.weight_pct || 100)),
      visibility: g.visibility || 'PUBLIC',
      status: g.status || 'ON_TRACK',
    });
    setShowGoalModal(true);
  };

  const handleSaveGoal = async () => {
    if (!goalForm.title.trim()) {
      Alert.alert('Required', 'Goal title is required.');
      return;
    }
    const payload = {
      ...goalForm,
      baseline_value: Number(goalForm.baseline_value || 0),
      target_value: Number(goalForm.target_value || 100),
      current_value: Number(goalForm.current_value || 0),
      weight_pct: Number(goalForm.weight_pct || 100),
    };
    try {
      const res = editingGoal
        ? await updateGoal(editingGoal.id, payload)
        : await createGoal(payload);
      if (res.success) {
        Alert.alert('Success', editingGoal ? 'Goal updated.' : 'Goal created.');
        setShowGoalModal(false);
        loadData();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save goal.');
      }
    } catch {
      Alert.alert('Error', 'Failed to save goal.');
    }
  };

  const handleDeleteGoal = (g: PerfGoal) => {
    Alert.alert('Delete Goal', `Delete "${g.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteGoal(g.id);
          if (res.success) {
            loadData();
            onChanged?.();
          } else {
            Alert.alert('Notice', res.message || 'Failed to delete goal.');
          }
        },
      },
    ]);
  };

  const openGoalCheckinModal = async (g: PerfGoal) => {
    setCheckinGoal(g);
    setCheckinForm({
      new_value: String(Number(g.current_value || 0)),
      progress_pct: Number(g.progress_pct || 0),
      confidence_level: 'HIGH',
      status: g.status || 'ON_TRACK',
      note: '',
    });
    try {
      const res = await getGoalCheckins(g.id);
      setCheckinHistory(res.data || []);
    } catch {
      setCheckinHistory([]);
    }
  };

  const handleSubmitGoalCheckin = async () => {
    if (!checkinGoal) return;
    try {
      const res = await addGoalCheckin(checkinGoal.id, {
        ...checkinForm,
        new_value: Number(checkinForm.new_value || 0),
      });
      if (res.success) {
        Alert.alert('Saved', 'Progress check-in recorded.');
        setCheckinGoal(null);
        loadData();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save check-in.');
      }
    } catch {
      Alert.alert('Error', 'Failed to record check-in.');
    }
  };

  const openKpiModal = (kpi: PerfKpi | null = null) => {
    setEditingKpi(kpi);
    setKpiForm(
      kpi
        ? {
            code: kpi.code,
            name: kpi.name,
            description: kpi.description || '',
            category: kpi.category || 'Delivery',
            department_id: kpi.department_id ? String(kpi.department_id) : '',
            unit_type: kpi.unit_type || 'PERCENT',
            direction: kpi.direction || 'HIGHER_IS_BETTER',
            default_target: String(Number(kpi.default_target || 100)),
            calculation_formula: kpi.calculation_formula || '',
          }
        : {
            code: '',
            name: '',
            description: '',
            category: 'Delivery',
            department_id: '',
            unit_type: 'PERCENT',
            direction: 'HIGHER_IS_BETTER',
            default_target: '100',
            calculation_formula: '',
          }
    );
    setShowKpiModal(true);
  };

  const handleSaveKpi = async () => {
    if (!kpiForm.code.trim() || !kpiForm.name.trim()) {
      Alert.alert('Required', 'KPI Code and Name are required.');
      return;
    }
    const payload = {
      ...kpiForm,
      default_target: Number(kpiForm.default_target || 100),
    };
    try {
      const res = editingKpi
        ? await updateKpi(editingKpi.id, payload)
        : await createKpi(payload);
      if (res.success) {
        Alert.alert('Success', editingKpi ? 'KPI updated.' : 'KPI added to library.');
        setShowKpiModal(false);
        loadData();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save KPI.');
      }
    } catch {
      Alert.alert('Error', 'Failed to save KPI.');
    }
  };

  const handleArchiveKpi = (kpi: PerfKpi) => {
    Alert.alert('Archive KPI', `Archive "${kpi.name}" from the active catalog?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteKpi(kpi.id);
          if (res.success) loadData();
          else Alert.alert('Notice', res.message || 'Failed to archive KPI.');
        },
      },
    ]);
  };

  const renderTreeNode = (node: PerfGoal & { children: any[] }, depth = 0) => {
    const stColors = GOAL_STATUS_COLORS[node.status] || GOAL_STATUS_COLORS.DRAFT;
    return (
      <View
        key={node.id}
        style={[
          depth > 0 && {
            marginLeft: Math.min(depth * 14, 28),
            paddingLeft: 10,
            borderLeftWidth: 2,
            borderLeftColor: '#E2E8F0',
          },
          { marginTop: 10 },
        ]}
      >
        <View style={styles.card}>
          <View style={styles.badgesRow}>
            <View style={styles.typePill}>
              <Text style={styles.typePillText}>
                {formatPerfLabel(GOAL_TYPE_LABELS, node.goal_type)}
              </Text>
            </View>
            <View style={[styles.statusPill, { backgroundColor: stColors.bg }]}>
              <Text style={[styles.statusPillText, { color: stColors.text }]}>
                {formatPerfLabel(GOAL_STATUS_LABELS, node.status)}
              </Text>
            </View>
            <Text style={styles.periodText}>{node.period_label}</Text>
            {node.kpi_code ? (
              <View style={styles.kpiTag}>
                <Text style={styles.kpiTagText}>KPI: {node.kpi_code}</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.goalTitle}>{node.title}</Text>
          <Text style={styles.goalMeta}>
            Owner: <Text style={styles.bold}>{node.owner_name || 'Employee'}</Text>
            {node.department_name ? ` · ${node.department_name}` : ''} · Importance:{' '}
            {node.weight_pct}% · {node.current_value}/{node.target_value} {node.metric_unit}
          </Text>

          <GoalProgressBar value={node.progress_pct} />

          <View style={styles.actionsFooter}>
            <TouchableOpacity
              style={styles.skyBtn}
              onPress={() => openGoalCheckinModal(node)}
            >
              <TrendingUp size={12} color="#FFFFFF" />
              <Text style={styles.whiteBtnText}>Update Progress</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.outlineBtn}
              onPress={() => openCreateGoalModal(String(node.id))}
            >
              <Plus size={12} color="#17212F" />
              <Text style={styles.outlineBtnText}>Add Sub-Goal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.outlineBtn}
              onPress={() => openEditGoalModal(node)}
            >
              <Text style={styles.outlineBtnText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.trashIconBtn}
              onPress={() => handleDeleteGoal(node)}
            >
              <Trash2 size={14} color="#E11D48" />
            </TouchableOpacity>
          </View>
        </View>
        {node.children.map((ch) => renderTreeNode(ch, depth + 1))}
      </View>
    );
  };

  const modalBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <View style={styles.root}>
      {/* HubSubTabs matching web */}
      <View style={styles.hubTabsRow}>
        <TouchableOpacity
          style={[styles.hubTabBtn, subHub === 'goals' && styles.hubTabActive]}
          onPress={() => setSubHub('goals')}
        >
          <Text style={[styles.hubTabText, subHub === 'goals' && styles.hubTabTextActive]}>
            My &amp; Team Goals
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.hubTabBtn, subHub === 'kpis' && styles.hubTabActive]}
          onPress={() => setSubHub('kpis')}
        >
          <Text style={[styles.hubTabText, subHub === 'kpis' && styles.hubTabTextActive]}>
            Standard KPI Library
          </Text>
        </TouchableOpacity>
      </View>

      {subHub === 'goals' ? (
        <View style={styles.sectionWrap}>
          <View style={styles.headerBlock}>
            <Text style={styles.pageH2}>Goals &amp; OKRs</Text>
            <Text style={styles.pageSub}>
              Set clear goals, connect sub-goals to team priorities, and update your progress
              regularly.
            </Text>
          </View>

          <View style={styles.topActionsRow}>
            <View style={styles.toggleSwitchBox}>
              <TouchableOpacity
                style={[styles.toggleBtn, viewMode === 'TREE' && styles.toggleBtnActive]}
                onPress={() => setViewMode('TREE')}
              >
                <GitBranch size={13} color={viewMode === 'TREE' ? '#FFFFFF' : '#5B6573'} />
                <Text style={[styles.toggleText, viewMode === 'TREE' && { color: '#FFFFFF' }]}>
                  Tree
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.toggleBtn, viewMode === 'TABLE' && styles.toggleBtnActive]}
                onPress={() => setViewMode('TABLE')}
              >
                <Table2 size={13} color={viewMode === 'TABLE' ? '#FFFFFF' : '#5B6573'} />
                <Text style={[styles.toggleText, viewMode === 'TABLE' && { color: '#FFFFFF' }]}>
                  List
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.navyBtn}
              onPress={() => openCreateGoalModal('')}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text style={styles.whiteBtnText}>New Goal</Text>
            </TouchableOpacity>
          </View>

          {/* Filter Card */}
          <View style={styles.filterCard}>
            <View style={styles.searchWrap}>
              <Search size={14} color="#5B6573" />
              <TextInput
                style={styles.searchInput}
                value={searchGoal}
                onChangeText={setSearchGoal}
                placeholder="Search goals, owners, or departments..."
                placeholderTextColor="#94A3B8"
              />
            </View>
            <View style={styles.twoCol}>
              <View style={styles.flex1}>
                <PerfOptionSelect
                  value={periodFilter}
                  options={[
                    { value: '', label: 'All Periods' },
                    ...periods.map((p) => ({ value: p, label: p })),
                  ]}
                  title="Period Filter"
                  onChange={setPeriodFilter}
                />
              </View>
              <View style={styles.flex1}>
                <PerfOptionSelect
                  value={statusFilter}
                  options={[
                    { value: '', label: 'All Statuses' },
                    ...Object.keys(GOAL_STATUS_COLORS).map((s) => ({
                      value: s,
                      label: formatPerfLabel(GOAL_STATUS_LABELS, s),
                    })),
                  ]}
                  title="Status Filter"
                  onChange={setStatusFilter}
                />
              </View>
            </View>
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
          ) : filteredGoals.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No Goals or OKRs Found</Text>
              <Text style={styles.emptySub}>
                Create your first Objective or Key Result to begin tracking measurable progress.
              </Text>
              <TouchableOpacity
                style={styles.navyBtn}
                onPress={() => openCreateGoalModal('')}
              >
                <Text style={styles.whiteBtnText}>+ Create Goal</Text>
              </TouchableOpacity>
            </View>
          ) : viewMode === 'TREE' ? (
            <View>{treeNodes.map((n) => renderTreeNode(n, 0))}</View>
          ) : (
            <View style={{ gap: 10 }}>
              {filteredGoals.map((g) => {
                const st = GOAL_STATUS_COLORS[g.status] || GOAL_STATUS_COLORS.DRAFT;
                return (
                  <View key={g.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.typeLabelText}>
                        {formatPerfLabel(GOAL_TYPE_LABELS, g.goal_type)} · {g.period_label}
                      </Text>
                      <View style={[styles.statusPill, { backgroundColor: st.bg }]}>
                        <Text style={[styles.statusPillText, { color: st.text }]}>
                          {formatPerfLabel(GOAL_STATUS_LABELS, g.status)}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.goalTitle}>{g.title}</Text>
                    <Text style={styles.goalMeta}>{g.owner_name}</Text>
                    <GoalProgressBar value={g.progress_pct} />
                    <View style={styles.actionsFooter}>
                      <TouchableOpacity
                        style={styles.skyBtn}
                        onPress={() => openGoalCheckinModal(g)}
                      >
                        <Text style={styles.whiteBtnText}>Update</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.outlineBtn}
                        onPress={() => openEditGoalModal(g)}
                      >
                        <Text style={styles.outlineBtnText}>Edit</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : (
        /* STANDARD KPI LIBRARY */
        <View style={styles.sectionWrap}>
          <View style={styles.headerRow}>
            <View style={styles.flex1}>
              <Text style={styles.pageH2}>KPI Library</Text>
              <Text style={styles.pageSub}>
                Standardized performance indicators across departments with targets and formulas.
              </Text>
            </View>
            {canManageKpi && (
              <TouchableOpacity style={styles.navyBtn} onPress={() => openKpiModal(null)}>
                <Plus size={14} color="#FFFFFF" />
                <Text style={styles.whiteBtnText}>New KPI</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.filterCard}>
            <View style={styles.searchWrap}>
              <Search size={14} color="#5B6573" />
              <TextInput
                style={styles.searchInput}
                value={searchKpi}
                onChangeText={setSearchKpi}
                placeholder="Search KPI code, metric name, or formula..."
                placeholderTextColor="#94A3B8"
              />
            </View>
            <PerfOptionSelect
              value={categoryFilter}
              options={[
                { value: '', label: 'All Categories' },
                ...kpiCategories.map((c) => ({ value: c, label: c })),
              ]}
              title="KPI Category"
              onChange={setCategoryFilter}
            />
          </View>

          {loading ? (
            <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
          ) : filteredKpis.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>KPI Library Is Empty</Text>
              <Text style={styles.emptySub}>
                Add standardized KPI definitions so teams can adopt consistent metrics in OKRs.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {filteredKpis.map((k) => (
                <View key={k.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View style={styles.typePill}>
                      <Text style={styles.typePillText}>{k.code}</Text>
                    </View>
                    <View style={styles.kpiTag}>
                      <Text style={styles.kpiTagText}>{k.category}</Text>
                    </View>
                  </View>

                  <View style={styles.rowCenterGap6}>
                    <Library size={14} color="#2878C7" />
                    <Text style={styles.goalTitle}>{k.name}</Text>
                  </View>
                  <Text style={styles.goalMeta}>{k.description || 'No description'}</Text>

                  <View style={styles.kpiDetailsBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.kpiMetaLbl}>Default Target:</Text>
                      <Text style={styles.kpiMetaVal}>
                        {k.default_target} ({k.unit_type})
                      </Text>
                    </View>
                    <View style={styles.rowBetween}>
                      <Text style={styles.kpiMetaLbl}>Rule:</Text>
                      <Text style={styles.kpiMetaVal}>
                        {formatPerfLabel(KPI_DIRECTION_LABELS, k.direction)}
                      </Text>
                    </View>
                    {k.calculation_formula ? (
                      <Text style={styles.formulaText}>Formula: {k.calculation_formula}</Text>
                    ) : null}
                  </View>

                  <View style={styles.rowBetween}>
                    <TouchableOpacity
                      style={styles.rowCenterGap4}
                      onPress={() => {
                        setSubHub('goals');
                        openCreateGoalModal('', k);
                      }}
                    >
                      <Text style={styles.linkBlueText}>Use This Metric as a Goal</Text>
                      <ArrowUpRight size={13} color="#2878C7" />
                    </TouchableOpacity>

                    {canManageKpi && (
                      <View style={styles.rowCenterGap8}>
                        <TouchableOpacity onPress={() => openKpiModal(k)}>
                          <Text style={styles.linkNavyText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => handleArchiveKpi(k)}>
                          <Archive size={14} color="#E11D48" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Goal Create / Edit Modal */}
      <Modal
        visible={showGoalModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowGoalModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingGoal ? 'Edit Goal' : 'Create a New Goal'}
              </Text>
              <TouchableOpacity onPress={() => setShowGoalModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.pageSub}>
                Enter what you want to achieve and the time period. You can link a standard KPI or
                expand advanced settings.
              </Text>

              <Text style={styles.fldLbl}>What do you want to achieve? *</Text>
              <TextInput
                style={styles.textInput}
                value={goalForm.title}
                onChangeText={(v) => setGoalForm({ ...goalForm, title: v })}
                placeholder="e.g. Complete Q4 client onboarding milestones"
                placeholderTextColor="#94A3B8"
              />

              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Time Period</Text>
                  <TextInput
                    style={styles.textInput}
                    value={goalForm.period_label}
                    onChangeText={(v) => setGoalForm({ ...goalForm, period_label: v })}
                    placeholder="e.g. 2026-Q4"
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Standard Metric</Text>
                  <PerfOptionSelect
                    value={goalForm.kpi_id}
                    options={[
                      { value: '', label: 'Track by % progress' },
                      ...kpis.map((k) => ({ value: String(k.id), label: `${k.code} · ${k.name}` })),
                    ]}
                    title="Standard Metric"
                    searchable
                    onChange={(kpiId) => {
                      const found = kpis.find((k) => String(k.id) === kpiId);
                      setGoalForm((prev) => ({
                        ...prev,
                        kpi_id: kpiId,
                        title: !prev.title.trim() && found ? found.name : prev.title,
                        goal_type: found && !prev.parent_goal_id ? 'KPI_TARGET' : prev.goal_type,
                        target_value: found
                          ? String(Number(found.default_target || 100))
                          : prev.target_value,
                        metric_unit: found
                          ? found.unit_type === 'PERCENT'
                            ? '%'
                            : found.unit_type
                          : prev.metric_unit,
                      }));
                    }}
                  />
                </View>
              </View>

              <TouchableOpacity
                style={styles.advToggleBtn}
                onPress={() => setShowAdvancedGoal((v) => !v)}
              >
                {showAdvancedGoal ? (
                  <ChevronUp size={14} color="#2878C7" />
                ) : (
                  <ChevronDown size={14} color="#2878C7" />
                )}
                <Text style={styles.linkBlueText}>
                  {showAdvancedGoal
                    ? 'Hide Advanced Options'
                    : 'Show Advanced Options (Parent, Targets, Weight, Visibility)'}
                </Text>
              </TouchableOpacity>

              {showAdvancedGoal && (
                <View style={styles.advBox}>
                  <View style={styles.twoCol}>
                    <View style={styles.flex1}>
                      <Text style={styles.fldLbl}>Goal Type</Text>
                      <PerfOptionSelect
                        value={goalForm.goal_type}
                        options={[
                          { value: 'OBJECTIVE', label: 'Main Goal' },
                          { value: 'KEY_RESULT', label: 'Sub-Goal' },
                          { value: 'KPI_TARGET', label: 'Metric Target' },
                        ]}
                        title="Goal Type"
                        onChange={(v) => setGoalForm({ ...goalForm, goal_type: v })}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.fldLbl}>Owner</Text>
                      <PerfOptionSelect
                        value={goalForm.owner_user_id}
                        options={(meta?.users || []).map((u) => ({
                          value: String(u.id),
                          label: u.name,
                        }))}
                        title="Owner"
                        searchable
                        onChange={(v) => setGoalForm({ ...goalForm, owner_user_id: v })}
                      />
                    </View>
                  </View>

                  <Text style={styles.fldLbl}>Links Under (Parent Goal)</Text>
                  <PerfOptionSelect
                    value={goalForm.parent_goal_id}
                    options={[
                      { value: '', label: 'None (Top-Level Goal)' },
                      ...goals
                        .filter((x) => !editingGoal || x.id !== editingGoal.id)
                        .map((x) => ({ value: String(x.id), label: x.title })),
                    ]}
                    title="Parent Goal"
                    searchable
                    onChange={(v) => setGoalForm({ ...goalForm, parent_goal_id: v })}
                  />

                  <View style={styles.twoCol}>
                    <View style={styles.flex1}>
                      <Text style={styles.fldLbl}>Starting Value</Text>
                      <TextInput
                        style={styles.textInput}
                        keyboardType="decimal-pad"
                        value={goalForm.baseline_value}
                        onChangeText={(v) => setGoalForm({ ...goalForm, baseline_value: v })}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.fldLbl}>Target Value</Text>
                      <TextInput
                        style={styles.textInput}
                        keyboardType="decimal-pad"
                        value={goalForm.target_value}
                        onChangeText={(v) => setGoalForm({ ...goalForm, target_value: v })}
                      />
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={styles.flex1}>
                      <Text style={styles.fldLbl}>Unit</Text>
                      <TextInput
                        style={styles.textInput}
                        value={goalForm.metric_unit}
                        onChangeText={(v) => setGoalForm({ ...goalForm, metric_unit: v })}
                      />
                    </View>
                    <View style={styles.flex1}>
                      <Text style={styles.fldLbl}>Weight %</Text>
                      <TextInput
                        style={styles.textInput}
                        keyboardType="numeric"
                        value={goalForm.weight_pct}
                        onChangeText={(v) => setGoalForm({ ...goalForm, weight_pct: v })}
                      />
                    </View>
                  </View>

                  <Text style={styles.fldLbl}>Who Can See This</Text>
                  <PerfOptionSelect
                    value={goalForm.visibility}
                    options={[
                      { value: 'PUBLIC', label: 'Everyone in Company' },
                      { value: 'DEPARTMENT', label: 'My Department Only' },
                      { value: 'PRIVATE', label: 'Only Me & My Manager' },
                    ]}
                    title="Visibility"
                    onChange={(v) => setGoalForm({ ...goalForm, visibility: v })}
                  />
                </View>
              )}

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowGoalModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleSaveGoal}>
                  <Text style={styles.whiteBtnText}>Save Goal</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Progress Check-in Modal */}
      <Modal
        visible={Boolean(checkinGoal)}
        transparent
        animationType="slide"
        onRequestClose={() => setCheckinGoal(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                Update Progress: {checkinGoal?.title}
              </Text>
              <TouchableOpacity onPress={() => setCheckinGoal(null)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            {checkinGoal && (
              <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
                <GoalProgressBar
                  value={checkinForm.progress_pct}
                  label="How far along are you?"
                  onChange={(pct) => setCheckinForm({ ...checkinForm, progress_pct: pct })}
                />

                {checkinGoal.metric_unit !== '%' && (
                  <View>
                    <Text style={styles.fldLbl}>
                      Current Value ({checkinGoal.metric_unit})
                    </Text>
                    <TextInput
                      style={styles.textInput}
                      keyboardType="decimal-pad"
                      value={checkinForm.new_value}
                      onChangeText={(v) => setCheckinForm({ ...checkinForm, new_value: v })}
                    />
                  </View>
                )}

                <Text style={styles.fldLbl}>How is it going?</Text>
                <PerfOptionSelect
                  value={checkinForm.status}
                  options={[
                    { value: 'ON_TRACK', label: 'On Track' },
                    { value: 'AT_RISK', label: 'Needs Attention' },
                    { value: 'BEHIND', label: 'Behind Schedule' },
                    { value: 'COMPLETED', label: 'Completed' },
                  ]}
                  title="Goal Status"
                  onChange={(v) => setCheckinForm({ ...checkinForm, status: v })}
                />

                <Text style={styles.fldLbl}>Quick Update Note</Text>
                <TextInput
                  style={[styles.textInput, { minHeight: 60, textAlignVertical: 'top' }]}
                  value={checkinForm.note}
                  onChangeText={(v) => setCheckinForm({ ...checkinForm, note: v })}
                  placeholder="What moved forward or needs help?"
                  placeholderTextColor="#94A3B8"
                  multiline
                />

                {checkinHistory.length > 0 && (
                  <View style={styles.histBox}>
                    <View style={styles.rowCenterGap6}>
                      <History size={13} color="#5B6573" />
                      <Text style={styles.histTitle}>Recent Check-ins</Text>
                    </View>
                    {checkinHistory.map((h, i) => (
                      <View key={h.id || i} style={styles.rowBetween}>
                        <Text style={styles.histItem} numberOfLines={1}>
                          {h.author_name}: {h.progress_pct}% — {h.note || 'No note'}
                        </Text>
                        <Text style={styles.histDate}>
                          {String(h.created_at || '').slice(0, 10)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => setCheckinGoal(null)}
                  >
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.skyBtn} onPress={handleSubmitGoalCheckin}>
                    <Text style={styles.whiteBtnText}>Record Check-in</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* KPI Create / Edit Modal */}
      <Modal
        visible={showKpiModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowKpiModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingKpi ? 'Edit KPI Metric' : 'Add KPI Metric'}
              </Text>
              <TouchableOpacity onPress={() => setShowKpiModal(false)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Code *</Text>
                  <TextInput
                    style={styles.textInput}
                    value={kpiForm.code}
                    onChangeText={(v) => setKpiForm({ ...kpiForm, code: v })}
                    placeholder="KPI-DEL-02"
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Category</Text>
                  <TextInput
                    style={styles.textInput}
                    value={kpiForm.category}
                    onChangeText={(v) => setKpiForm({ ...kpiForm, category: v })}
                  />
                </View>
              </View>
              <Text style={styles.fldLbl}>KPI Name *</Text>
              <TextInput
                style={styles.textInput}
                value={kpiForm.name}
                onChangeText={(v) => setKpiForm({ ...kpiForm, name: v })}
              />
              <Text style={styles.fldLbl}>Description</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 54 }]}
                multiline
                value={kpiForm.description}
                onChangeText={(v) => setKpiForm({ ...kpiForm, description: v })}
              />
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Unit Type</Text>
                  <PerfOptionSelect
                    value={kpiForm.unit_type}
                    options={[
                      { value: 'PERCENT', label: 'Percent' },
                      { value: 'COUNT', label: 'Count' },
                      { value: 'CURRENCY', label: 'Currency' },
                      { value: 'SCORE', label: 'Score' },
                      { value: 'HOURS', label: 'Hours' },
                    ]}
                    title="Unit Type"
                    onChange={(v) => setKpiForm({ ...kpiForm, unit_type: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Direction</Text>
                  <PerfOptionSelect
                    value={kpiForm.direction}
                    options={[
                      { value: 'HIGHER_IS_BETTER', label: 'Higher Is Better' },
                      { value: 'LOWER_IS_BETTER', label: 'Lower Is Better' },
                      { value: 'TARGET_RANGE', label: 'Target Range' },
                    ]}
                    title="Direction"
                    onChange={(v) => setKpiForm({ ...kpiForm, direction: v })}
                  />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Default Target</Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="decimal-pad"
                    value={kpiForm.default_target}
                    onChangeText={(v) => setKpiForm({ ...kpiForm, default_target: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Department</Text>
                  <PerfOptionSelect
                    value={kpiForm.department_id}
                    options={[
                      { value: '', label: 'Organization-Wide' },
                      ...(meta?.departments || []).map((d) => ({
                        value: String(d.id),
                        label: d.department_name,
                      })),
                    ]}
                    title="Department"
                    onChange={(v) => setKpiForm({ ...kpiForm, department_id: v })}
                  />
                </View>
              </View>
              <Text style={styles.fldLbl}>Calculation Formula</Text>
              <TextInput
                style={styles.textInput}
                value={kpiForm.calculation_formula}
                onChangeText={(v) => setKpiForm({ ...kpiForm, calculation_formula: v })}
                placeholder="(Completed On-Time / Total) * 100"
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setShowKpiModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.navyBtn} onPress={handleSaveKpi}>
                  <Text style={styles.whiteBtnText}>Save KPI</Text>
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
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowCenterGap4: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowCenterGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowCenterGap8: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  root: { gap: 12 },
  hubTabsRow: { flexDirection: 'row', gap: 8 },
  hubTabBtn: {
    paddingHorizontal: 14,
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
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  toggleSwitchBox: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 3,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 7,
  },
  toggleBtnActive: { backgroundColor: '#17365D' },
  toggleText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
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
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  whiteBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 11.5, fontWeight: '700', color: '#17212F' },
  trashIconBtn: { padding: 6 },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F6F8FB',
  },
  searchInput: { flex: 1, fontSize: 12.5, color: '#17212F', padding: 0 },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  typePill: {
    backgroundColor: '#17365D',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  typePillText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  statusPillText: { fontSize: 10, fontWeight: '800' },
  periodText: { fontSize: 11, fontWeight: '600', color: '#5B6573' },
  typeLabelText: { fontSize: 11.5, fontWeight: '700', color: '#5B6573' },
  kpiTag: {
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kpiTagText: { fontSize: 10, fontWeight: '700', color: '#2878C7' },
  goalTitle: { fontSize: 14, fontWeight: '800', color: '#17212F' },
  goalMeta: { fontSize: 11.5, color: '#5B6573' },
  actionsFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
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
  kpiDetailsBox: {
    backgroundColor: '#F6F8FB',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  kpiMetaLbl: { fontSize: 11.5, color: '#5B6573' },
  kpiMetaVal: { fontSize: 11.5, fontWeight: '700', color: '#17212F' },
  formulaText: { fontSize: 11, color: '#5B6573', marginTop: 2 },
  linkBlueText: { fontSize: 12, fontWeight: '700', color: '#2878C7' },
  linkNavyText: { fontSize: 12, fontWeight: '700', color: '#17212F' },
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
    gap: 10,
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: '#17212F', flex: 1 },
  modalBody: { padding: 16, gap: 8 },
  fldLbl: { fontSize: 11.5, fontWeight: '700', color: '#17212F', marginTop: 4 },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: '#17212F',
  },
  advToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  advBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  histBox: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
    gap: 5,
  },
  histTitle: { fontSize: 11.5, fontWeight: '800', color: '#5B6573' },
  histItem: { fontSize: 11, color: '#5B6573', flex: 1 },
  histDate: { fontSize: 10.5, color: '#94A3B8' },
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
