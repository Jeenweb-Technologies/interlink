import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Clock,
  Layers,
  Search,
  ShieldCheck,
} from 'lucide-react-native';
import {
  cloneWorkflowTemplate,
  getWorkflowHistory,
  getWorkflowReportsSummary,
  listWorkflowTemplates,
  WorkflowDefinition,
  WorkflowInboxItem,
  WorkflowReportSummary,
} from '../../api/workflowApi';
import {
  formatShortDate,
  PROCESS_TYPE_META,
  ProcessBadge,
  WF_COLORS,
  WorkflowSelectField,
  WorkflowStatusBadge,
} from './WorkflowUiShared';
import { DateTimePickerField } from '../common/DateTimePickerField';

interface WorkflowTemplatesPanelProps {
  onClonedToDesigner: (definitionId: number) => void;
}

export const WorkflowTemplatesPanel: React.FC<WorkflowTemplatesPanelProps> = ({
  onClonedToDesigner,
}) => {
  const [loading, setLoading] = useState(true);
  const [cloningId, setCloningId] = useState<number | null>(null);
  const [templates, setTemplates] = useState<WorkflowDefinition[]>([]);
  const [processFilter, setProcessFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listWorkflowTemplates();
      setTemplates(res.templates || res.data?.templates || []);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to load templates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (processFilter !== 'ALL' && t.process_type !== processFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (t.name || '').toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q)
      );
    });
  }, [templates, processFilter, search]);

  const handleUseTemplate = async (tpl: WorkflowDefinition) => {
    setCloningId(tpl.id);
    try {
      const res = await cloneWorkflowTemplate(tpl.id, {
        name: `${tpl.name} (Custom)`,
      });
      const defId = res.definition_id || res.data?.definition_id;
      if (res.success === false || !defId) {
        Alert.alert('Clone Failed', res.message || 'Could not clone template.');
      } else {
        Alert.alert(
          'Template Cloned',
          'Opened your custom rule draft in the Rule Builder.'
        );
        onClonedToDesigner(defId);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to use template.');
    } finally {
      setCloningId(null);
    }
  };

  const filterKeys = ['ALL', ...Object.keys(PROCESS_TYPE_META)];

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.searchWrap}>
        <Search size={15} color="#94A3B8" />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search ready-to-use approval templates..."
          placeholderTextColor="#94A3B8"
          style={styles.searchInput}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}
      >
        {filterKeys.map((key) => {
          const active = processFilter === key;
          const label =
            key === 'ALL' ? 'All Categories' : PROCESS_TYPE_META[key]?.shortLabel;
          return (
            <TouchableOpacity
              key={key}
              onPress={() => setProcessFilter(key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text
                style={[styles.filterChipText, active && { color: '#FFFFFF' }]}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="small" color={WF_COLORS.sky} />
          <Text style={styles.loaderText}>Loading templates...</Text>
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.emptyCard}>
          <BookOpen size={28} color="#94A3B8" />
          <Text style={styles.emptyTitle}>No Templates Match</Text>
          <Text style={styles.emptySub}>
            Try clearing your search or category filter.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {filtered.map((tpl) => {
            const steps = Array.isArray(tpl.steps_json) ? tpl.steps_json : [];
            const sodProtected = tpl.sod_policy_json?.block_self_approval;
            return (
              <View key={tpl.id} style={styles.card}>
                <View style={styles.tplTopRow}>
                  <ProcessBadge type={tpl.process_type} />
                  {sodProtected ? (
                    <View style={styles.sodChip}>
                      <ShieldCheck size={11} color="#047857" />
                      <Text style={styles.sodChipText}>SoD Guarded</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.tplName}>{tpl.name}</Text>
                {tpl.description ? (
                  <Text style={styles.tplDesc}>{tpl.description}</Text>
                ) : null}

                {steps.length > 0 ? (
                  <View style={styles.flowWrap}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                      <Layers size={11} color={WF_COLORS.muted} />
                      <Text style={styles.flowCaption}>
                        {steps.length} {steps.length === 1 ? 'Step' : 'Steps'} Flow
                      </Text>
                    </View>
                    <View style={styles.flowChips}>
                      {steps.map((s, idx) => (
                        <React.Fragment key={idx}>
                          <View style={styles.stepMiniChip}>
                            <Text style={styles.stepMiniText}>
                              {idx + 1}. {s.step_name}
                            </Text>
                          </View>
                          {idx < steps.length - 1 ? (
                            <ArrowRight size={11} color="#94A3B8" />
                          ) : null}
                        </React.Fragment>
                      ))}
                    </View>
                  </View>
                ) : null}

                <TouchableOpacity
                  disabled={cloningId === tpl.id}
                  onPress={() => handleUseTemplate(tpl)}
                  style={styles.useTemplateBtn}
                >
                  <Text style={styles.useTemplateText}>
                    {cloningId === tpl.id
                      ? 'Cloning Template...'
                      : 'Use This Template'}
                  </Text>
                  <ArrowRight size={14} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

interface WorkflowReportsPanelProps {
  onOpenDetail: (instanceId: number) => void;
}

export const WorkflowReportsPanel: React.FC<WorkflowReportsPanelProps> = ({
  onOpenDetail,
}) => {
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [processType, setProcessType] = useState('');
  const [status, setStatus] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [summary, setSummary] = useState<WorkflowReportSummary>({});
  const [byProcess, setByProcess] = useState<any[]>([]);
  const [bottlenecks, setBottlenecks] = useState<any[]>([]);
  const [history, setHistory] = useState<WorkflowInboxItem[]>([]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, any> = {};
      if (processType) params.process_type = processType;
      if (status) params.status = status;
      if (search.trim()) params.search = search.trim();
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;

      const [sumRes, histRes] = await Promise.all([
        getWorkflowReportsSummary(params),
        getWorkflowHistory(params),
      ]);
      setSummary(sumRes.summary || sumRes.data?.summary || {});
      setByProcess(sumRes.byProcess || sumRes.data?.byProcess || []);
      setBottlenecks(sumRes.bottlenecks || sumRes.data?.bottlenecks || []);
      setHistory(histRes.history || histRes.data?.history || []);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to load workflow reports.');
    } finally {
      setLoading(false);
    }
  }, [processType, status, search, startDate, endDate]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const processOptions = [
    { value: '', label: 'All Categories' },
    ...Object.values(PROCESS_TYPE_META).map((m) => ({
      value: m.key,
      label: m.label,
    })),
  ];

  const statusOptions = [
    { value: '', label: 'All Statuses' },
    { value: 'IN_REVIEW', label: 'In Review' },
    { value: 'APPROVED', label: 'Approved' },
    { value: 'REJECTED', label: 'Declined' },
    { value: 'CHANGES_REQUESTED', label: 'Returned for Edit' },
    { value: 'ESCALATED', label: 'Escalated' },
  ];

  return (
    <View style={{ gap: 12 }}>
      {/* Filter Card */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Filter History & Metrics</Text>
        <View style={[styles.searchWrap, { marginBottom: 10 }]}>
          <Search size={14} color="#94A3B8" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by code, title, or requester..."
            placeholderTextColor="#94A3B8"
            style={styles.searchInput}
          />
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <WorkflowSelectField
              label="Category"
              value={processType}
              options={processOptions}
              searchable={false}
              onChange={setProcessType}
            />
          </View>
          <View style={{ flex: 1 }}>
            <WorkflowSelectField
              label="Status"
              value={status}
              options={statusOptions}
              searchable={false}
              onChange={setStatus}
            />
          </View>
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <DateTimePickerField
              label="Start Date"
              mode="date"
              value={startDate}
              onChange={setStartDate}
              placeholder="From..."
            />
          </View>
          <View style={{ flex: 1 }}>
            <DateTimePickerField
              label="End Date"
              mode="date"
              value={endDate}
              onChange={setEndDate}
              placeholder="To..."
            />
          </View>
        </View>

        {(processType || status || search || startDate || endDate) ? (
          <TouchableOpacity
            onPress={() => {
              setSearch('');
              setProcessType('');
              setStatus('');
              setStartDate('');
              setEndDate('');
            }}
            style={styles.clearBtn}
          >
            <Text style={styles.clearBtnText}>Clear Filters</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="small" color={WF_COLORS.sky} />
          <Text style={styles.loaderText}>Generating approval analytics...</Text>
        </View>
      ) : (
        <>
          {/* 4 KPI Grid */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>TOTAL REQUESTS</Text>
              <Text style={styles.kpiVal}>{summary.total_requests ?? 0}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>ON-TIME SLA</Text>
              <Text style={[styles.kpiVal, { color: '#047857' }]}>
                {summary.sla_compliance_pct != null
                  ? `${Math.round(Number(summary.sla_compliance_pct))}%`
                  : '100%'}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>AVG TURNAROUND</Text>
              <Text style={[styles.kpiVal, { color: WF_COLORS.sky }]}>
                {summary.avg_turnaround_hours != null
                  ? `${Number(summary.avg_turnaround_hours).toFixed(1)}h`
                  : '0h'}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>ESCALATED</Text>
              <Text style={[styles.kpiVal, { color: '#C2410C' }]}>
                {summary.escalated_count ?? 0}
              </Text>
            </View>
          </View>

          {/* By Category Breakdown */}
          {byProcess.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.iconHead}>
                <BarChart3 size={15} color={WF_COLORS.navy} />
                <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                  Requests by Category
                </Text>
              </View>
              <View style={{ gap: 8, marginTop: 10 }}>
                {byProcess.map((row, idx) => (
                  <View key={idx} style={styles.statRow}>
                    <ProcessBadge type={row.process_type} compact />
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <Text style={styles.statSub}>
                        Total: {row.total ?? row.total_count ?? row.cnt ?? 0}
                      </Text>
                      {(row.approved ?? row.approved_count) != null ? (
                        <Text style={[styles.statSub, { color: '#047857' }]}>
                          Approved: {row.approved ?? row.approved_count}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Bottlenecks */}
          {bottlenecks.length > 0 ? (
            <View style={styles.card}>
              <View style={styles.iconHead}>
                <Clock size={15} color="#C2410C" />
                <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                  Slowest Approval Stages
                </Text>
              </View>
              <View style={{ gap: 8, marginTop: 10 }}>
                {bottlenecks.map((b, idx) => (
                  <View key={idx} style={styles.statRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.bottleneckName}>
                        {b.step_name || 'Approval Stage'}
                      </Text>
                      <Text style={styles.statSub}>
                        {b.workflow_name || b.process_type}
                      </Text>
                    </View>
                    <Text style={styles.bottleneckHrs}>
                      {Number(b.avg_step_hours ?? b.avg_hours ?? 0).toFixed(1)}h avg
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* History List */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>
              Approval History ({history.length})
            </Text>
            {history.length === 0 ? (
              <Text style={styles.emptySub}>
                No workflow requests match your filter criteria.
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {history.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    onPress={() => onOpenDetail(item.id)}
                    style={styles.historyItem}
                  >
                    <View style={styles.historyTop}>
                      <Text style={styles.historyCode}>
                        {item.instance_code || item.request_code}
                      </Text>
                      <WorkflowStatusBadge status={item.status} />
                    </View>
                    <Text style={styles.historyTitle} numberOfLines={1}>
                      {item.request_title || item.title}
                    </Text>
                    <View style={styles.historyFoot}>
                      <ProcessBadge type={item.process_type} compact />
                      <Text style={styles.historyMeta}>
                        {item.requester_name || '—'} •{' '}
                        {formatShortDate(
                          item.started_at || item.submitted_at || item.created_at
                        )}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: WF_COLORS.text,
    paddingVertical: 10,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
  },
  filterChipActive: {
    backgroundColor: WF_COLORS.navy,
    borderColor: WF_COLORS.navy,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: WF_COLORS.muted,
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
    gap: 6,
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
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 14,
  },
  tplTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sodChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  sodChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
  },
  tplName: {
    fontSize: 15,
    fontWeight: '800',
    color: WF_COLORS.text,
    marginBottom: 4,
  },
  tplDesc: {
    fontSize: 12,
    color: WF_COLORS.muted,
    lineHeight: 17,
    marginBottom: 8,
  },
  flowWrap: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 9,
    marginBottom: 10,
  },
  flowCaption: {
    fontSize: 10,
    fontWeight: '800',
    color: WF_COLORS.muted,
  },
  flowChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  stepMiniChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  stepMiniText: {
    fontSize: 11,
    fontWeight: '600',
    color: WF_COLORS.text,
  },
  useTemplateBtn: {
    backgroundColor: WF_COLORS.sky,
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  useTemplateText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: WF_COLORS.text,
    marginBottom: 10,
  },
  row2: {
    flexDirection: 'row',
    gap: 8,
  },
  clearBtn: {
    alignSelf: 'flex-end',
    marginTop: 4,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.sky,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiCard: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 12,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: WF_COLORS.muted,
    marginBottom: 4,
  },
  kpiVal: {
    fontSize: 20,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  iconHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statSub: {
    fontSize: 11,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  bottleneckName: {
    fontSize: 12,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  bottleneckHrs: {
    fontSize: 12,
    fontWeight: '800',
    color: '#C2410C',
  },
  historyItem: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 11,
    gap: 5,
  },
  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyCode: {
    fontSize: 11,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
  historyTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  historyFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  historyMeta: {
    fontSize: 11,
    color: WF_COLORS.muted,
  },
});
