import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import { Search } from 'lucide-react-native';
import {
  getPerformanceReportsSummary,
  listReviewCycles,
  PerfMeta,
  PerfReviewCycle,
} from '../../api/performanceApi';
import {
  REVIEW_STATUS_LABELS,
  formatPerfLabel,
  GoalProgressBar,
  PerfOptionSelect,
} from './PerfUiShared';

export const PerformanceReportsPanel: React.FC<{ meta: PerfMeta | null }> = ({ meta }) => {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<any>(null);
  const [cycles, setCycles] = useState<PerfReviewCycle[]>([]);
  const [filters, setFilters] = useState({
    employeeId: '',
    managerId: '',
    departmentId: '',
    cycleId: '',
  });
  const [empSearch, setEmpSearch] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const cleanFilters = Object.fromEntries(
        Object.entries(filters).filter(([, v]) => v !== '')
      );
      const [repRes, cycRes] = await Promise.all([
        getPerformanceReportsSummary(cleanFilters),
        listReviewCycles(),
      ]);
      if (repRes.success) setReport(repRes.data);
      if (cycRes.success) setCycles(cycRes.data || []);
    } catch {
      Alert.alert('Error', 'Failed to load performance reports.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const s = report?.summary || {};
  const hasFilter = Object.values(filters).some(Boolean);

  const filteredEmployees = useMemo(() => {
    const rows = report?.employees || [];
    const q = empSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r: any) =>
        (r.employee_name || '').toLowerCase().includes(q) ||
        (r.department_name || '').toLowerCase().includes(q) ||
        (r.cycle_name || '').toLowerCase().includes(q)
    );
  }, [report?.employees, empSearch]);

  return (
    <View style={styles.root}>
      <View style={styles.headerBlock}>
        <Text style={styles.pageH2}>Performance Reports</Text>
        <Text style={styles.pageSub}>
          Slice appraisal completion, goal attainment, and competency gaps by employee, team,
          department, and cycle.
        </Text>
      </View>

      {/* 4 Filter Bar */}
      <View style={styles.filterCard}>
        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <PerfOptionSelect
              value={filters.cycleId}
              options={[
                { value: '', label: 'All Review Cycles' },
                ...cycles.map((c) => ({ value: String(c.id), label: c.name })),
              ]}
              title="Review Cycle"
              onChange={(v) => setFilters({ ...filters, cycleId: v })}
            />
          </View>
          <View style={styles.flex1}>
            <PerfOptionSelect
              value={filters.departmentId}
              options={[
                { value: '', label: 'All Departments' },
                ...(meta?.departments || []).map((d) => ({
                  value: String(d.id),
                  label: d.department_name,
                })),
              ]}
              title="Department"
              onChange={(v) => setFilters({ ...filters, departmentId: v })}
            />
          </View>
        </View>

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <PerfOptionSelect
              value={filters.managerId}
              options={[
                { value: '', label: 'All Teams (Managers)' },
                ...(meta?.users || []).map((u) => ({ value: String(u.id), label: u.name })),
              ]}
              title="Manager"
              searchable
              onChange={(v) => setFilters({ ...filters, managerId: v })}
            />
          </View>
          <View style={styles.flex1}>
            <PerfOptionSelect
              value={filters.employeeId}
              options={[
                { value: '', label: 'All Employees' },
                ...(meta?.users || []).map((u) => ({ value: String(u.id), label: u.name })),
              ]}
              title="Employee"
              searchable
              onChange={(v) => setFilters({ ...filters, employeeId: v })}
            />
          </View>
        </View>

        {hasFilter && (
          <TouchableOpacity
            onPress={() =>
              setFilters({ employeeId: '', managerId: '', departmentId: '', cycleId: '' })
            }
          >
            <Text style={styles.clearText}>Reset Filters</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
      ) : !report || ((report.employees || []).length === 0 && (s.total_goals || 0) === 0) ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Performance Report Data Yet</Text>
          <Text style={styles.emptySub}>
            Launch a review cycle or create employee goals to generate organization analytics.
          </Text>
        </View>
      ) : (
        <>
          {/* 4 KPI Cards */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>Total Reviews</Text>
              <Text style={styles.kpiVal}>{s.total_reviews ?? 0}</Text>
              <Text style={[styles.kpiSub, { color: '#059669' }]}>
                {s.released_reviews ?? 0} Released
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>Avg Review Score</Text>
              <Text style={[styles.kpiVal, { color: '#2878C7' }]}>
                {s.avg_review_score ?? '—'}{' '}
                <Text style={styles.kpiSubInline}>/ 5.0</Text>
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>Avg Goal Attainment</Text>
              <Text style={styles.kpiVal}>{s.avg_goal_progress ?? 0}%</Text>
              <Text style={styles.kpiSub}>{s.total_goals ?? 0} Active Goals</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>Goals Needing Attention</Text>
              <Text style={[styles.kpiVal, { color: '#D97706' }]}>
                {s.at_risk_goals ?? 0}
              </Text>
              <Text style={styles.kpiSub}>Marked At Risk or Behind</Text>
            </View>
          </View>

          {/* Department Comparison */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Department Comparison</Text>
            {(report?.departments || []).length === 0 ? (
              <Text style={styles.pageSub}>No department records found.</Text>
            ) : (
              report.departments.map((d: any) => (
                <View key={d.department_name} style={styles.deptBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.bold}>{d.department_name}</Text>
                    <Text style={styles.scoreBlue}>
                      Avg Score: {d.avg_score ?? '—'} · {d.review_count} Review(s)
                    </Text>
                  </View>
                  <GoalProgressBar
                    value={d.avg_goal_progress}
                    label="Avg Goal Attainment"
                  />
                </View>
              ))
            )}
          </View>

          {/* Skill Gap Overview */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Skill Gap Overview</Text>
            {(report?.competencyGaps || []).length === 0 ? (
              <Text style={styles.pageSub}>No skills assessment data recorded yet.</Text>
            ) : (
              report.competencyGaps.map((cg: any) => (
                <View key={cg.competency_name} style={styles.gapRow}>
                  <View style={styles.flex1}>
                    <Text style={styles.bold}>{cg.competency_name}</Text>
                    <Text style={styles.pageSub}>
                      {cg.category} · {cg.sample_count} profile(s)
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.bold}>
                      {cg.avg_current} / {cg.avg_target}
                    </Text>
                    <Text
                      style={[
                        styles.gapStatus,
                        { color: cg.gap > 0 ? '#D97706' : '#059669' },
                      ]}
                    >
                      {cg.gap > 0 ? `Gap: -${cg.gap}` : 'On Target'}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Employee Drilldown */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Employee Appraisal &amp; Goal Drilldown ({filteredEmployees.length})
            </Text>
            <View style={styles.searchWrap}>
              <Search size={14} color="#5B6573" />
              <TextInput
                style={styles.searchInput}
                value={empSearch}
                onChangeText={setEmpSearch}
                placeholder="Search employees..."
                placeholderTextColor="#94A3B8"
              />
            </View>
            {filteredEmployees.map((r: any, idx: number) => (
              <View key={idx} style={styles.empRow}>
                <View style={styles.rowBetween}>
                  <Text style={styles.bold}>{r.employee_name}</Text>
                  <Text style={styles.scoreBlue}>Score: {r.calculated_score ?? '—'}</Text>
                </View>
                <Text style={styles.pageSub}>
                  {r.department_name || '—'} · Mgr: {r.manager_name || '—'} · {r.cycle_name}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.empMeta}>
                    {formatPerfLabel(REVIEW_STATUS_LABELS, r.status)}
                  </Text>
                  <Text style={styles.empMeta}>
                    Goal Progress: {r.avg_goal_progress ?? 0}%
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  bold: { fontSize: 12.5, fontWeight: '700', color: '#17212F' },
  twoCol: { flexDirection: 'row', gap: 10 },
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
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  clearText: { fontSize: 12, fontWeight: '700', color: '#2878C7', alignSelf: 'flex-end' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '800', color: '#17212F' },
  emptySub: { fontSize: 12, color: '#5B6573', textAlign: 'center' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48.4%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 13,
  },
  kpiLbl: { fontSize: 11.5, fontWeight: '600', color: '#5B6573' },
  kpiVal: { fontSize: 20, fontWeight: '800', color: '#17212F', marginTop: 4 },
  kpiSubInline: { fontSize: 12, fontWeight: '600', color: '#5B6573' },
  kpiSub: { fontSize: 11, fontWeight: '600', color: '#5B6573', marginTop: 3 },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: '#17212F' },
  deptBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    padding: 11,
    gap: 8,
  },
  scoreBlue: { fontSize: 12, fontWeight: '700', color: '#2878C7' },
  gapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  gapStatus: { fontSize: 11, fontWeight: '700', marginTop: 2 },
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
  empRow: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    gap: 3,
  },
  empMeta: { fontSize: 11.5, fontWeight: '600', color: '#17212F' },
});
