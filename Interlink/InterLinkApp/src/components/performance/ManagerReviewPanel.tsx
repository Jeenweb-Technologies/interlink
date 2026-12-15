import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import { Lock, Save, Send, Award, GraduationCap } from 'lucide-react-native';
import {
  listTeamReviews,
  getReviewDetail,
  saveManagerReview,
  PerfReviewItem,
} from '../../api/performanceApi';
import {
  REVIEW_STATUS_LABELS,
  formatPerfLabel,
  RatingScaleButtons,
  GoalProgressBar,
  AnonymityBadgePill,
} from './PerfUiShared';

interface ManagerReviewPanelProps {
  onOpenEmployeeGrowth: (subHub: 'skills' | 'plans', userId: string) => void;
  onChanged?: () => void;
}

export const ManagerReviewPanel: React.FC<ManagerReviewPanelProps> = ({
  onOpenEmployeeGrowth,
  onChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [teamReviews, setTeamReviews] = useState<PerfReviewItem[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [contextTab, setContextTab] = useState<'SELF' | 'GOALS' | 'FEEDBACK'>('SELF');

  const [mgrRatings, setMgrRatings] = useState<{
    sections: Record<string, { score?: number; comment?: string }>;
    competencies: Array<{ competency_id: number; score: number }>;
  }>({ sections: {}, competencies: [] });
  const [mgrSummary, setMgrSummary] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qRes = await listTeamReviews();
      const list = qRes.data || [];
      setTeamReviews(list);
      if (!selectedId && list.length > 0) setSelectedId(String(list[0].id));
    } catch {
      Alert.alert('Error', 'Failed to load manager review queue.');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await getReviewDetail(id);
      if (res.success && res.data) {
        const d = res.data;
        setDetail(d);
        const mr = d.review?.manager_ratings_json || {};
        setMgrRatings({ sections: mr.sections || {}, competencies: mr.competencies || [] });
        setMgrSummary(d.review?.manager_summary || '');
        setPrivateNotes(d.review?.private_manager_notes || '');
      }
    } catch {
      Alert.alert('Error', 'Failed to load review.');
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleSectionRating = (secKey: string, field: string, val: any) => {
    setMgrRatings((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [secKey]: { ...(prev.sections?.[secKey] || {}), [field]: val },
      },
    }));
  };

  const handleCompRating = (compId: number, score: number) => {
    setMgrRatings((prev) => {
      const existing = prev.competencies || [];
      const idx = existing.findIndex((c) => Number(c.competency_id) === Number(compId));
      const next = [...existing];
      if (idx >= 0) next[idx] = { ...next[idx], score };
      else next.push({ competency_id: compId, score });
      return { ...prev, competencies: next };
    });
  };

  const handleSave = async (releaseNow = false) => {
    if (!selectedId) return;
    setSaving(true);
    try {
      const res = await saveManagerReview(selectedId, {
        manager_ratings_json: mgrRatings,
        manager_summary: mgrSummary,
        private_manager_notes: privateNotes,
        releaseNow,
      });
      if (res.success) {
        Alert.alert('Saved', res.message || 'Manager evaluation saved.');
        loadQueue();
        loadDetail(selectedId);
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save evaluation.');
      }
    } catch {
      Alert.alert('Error', 'Failed to save manager evaluation.');
    } finally {
      setSaving(false);
    }
  };

  const rev: PerfReviewItem | undefined = detail?.review;
  const scale = detail?.template?.rating_scale_json || [];
  const sections = detail?.template?.sections_json || [];

  return (
    <View style={styles.root}>
      <View style={styles.headerBlock}>
        <Text style={styles.pageH2}>Manager Review &amp; Calibration</Text>
        <Text style={styles.pageSub}>
          Evaluate direct reports with side-by-side self-assessments, OKRs, and role-restricted
          calibration notes.
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
      ) : teamReviews.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No Team Reviews Assigned</Text>
          <Text style={styles.emptySub}>
            Reviews for your direct reports or department members will appear here once a cycle is
            launched.
          </Text>
        </View>
      ) : (
        <>
          {/* Team Queue Selector */}
          <View style={styles.card}>
            <Text style={styles.queueTitle}>DIRECT REPORTS ({teamReviews.length})</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {teamReviews.map((r) => {
                const active = String(r.id) === String(selectedId);
                return (
                  <TouchableOpacity
                    key={r.id}
                    style={[styles.queueCard, active && styles.queueCardActive]}
                    onPress={() => setSelectedId(String(r.id))}
                  >
                    <Text
                      style={[styles.queueEmp, active && { color: '#FFFFFF' }]}
                      numberOfLines={1}
                    >
                      {r.employee_name}
                    </Text>
                    <Text
                      style={[styles.queueCycle, active && { color: '#DBEAFE' }]}
                      numberOfLines={1}
                    >
                      {r.cycle_name}
                    </Text>
                    <Text style={[styles.queueStatus, active && { color: '#BAE6FD' }]}>
                      {formatPerfLabel(REVIEW_STATUS_LABELS, r.status)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {rev && (
            <>
              {/* Employee Summary Header */}
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.flex1}>
                    <Text style={styles.empName}>
                      {rev.employee_name}
                      {rev.employee_designation ? ` · ${rev.employee_designation}` : ''}
                    </Text>
                    <Text style={styles.pageSub}>
                      {rev.cycle_name} · {rev.department_name || 'General'} · Score:{' '}
                      <Text style={styles.bold}>{rev.calculated_score ?? 'Pending'}</Text>
                    </Text>
                  </View>
                  <View style={styles.statusBadge}>
                    <Text style={styles.statusBadgeText}>
                      {formatPerfLabel(REVIEW_STATUS_LABELS, rev.status)}
                    </Text>
                  </View>
                </View>

                <View style={styles.rowGap8}>
                  <TouchableOpacity
                    style={styles.outlineBtn}
                    onPress={() => onOpenEmployeeGrowth('skills', String(rev.employee_id))}
                  >
                    <Award size={13} color="#2878C7" />
                    <Text style={styles.outlineBtnText}>Skills</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.outlineBtn}
                    onPress={() => onOpenEmployeeGrowth('plans', String(rev.employee_id))}
                  >
                    <GraduationCap size={13} color="#2878C7" />
                    <Text style={styles.outlineBtnText}>Growth Plan</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Employee Context Tabs */}
              <View style={styles.card}>
                <View style={styles.ctxTabsRow}>
                  {[
                    { key: 'SELF', label: 'Self-Assessment' },
                    { key: 'GOALS', label: `Goals (${(detail?.goals || []).length})` },
                    {
                      key: 'FEEDBACK',
                      label: `Peer Feedback (${(detail?.peerFeedback || []).length})`,
                    },
                  ].map((t) => {
                    const active = contextTab === t.key;
                    return (
                      <TouchableOpacity
                        key={t.key}
                        style={[styles.ctxTabBtn, active && styles.ctxTabActive]}
                        onPress={() => setContextTab(t.key as any)}
                      >
                        <Text style={[styles.ctxTabText, active && { color: '#FFFFFF' }]}>
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {contextTab === 'SELF' && (
                  <View style={{ gap: 8 }}>
                    <View style={styles.selfSummaryBox}>
                      <Text style={styles.selfSummaryText}>
                        {rev.self_summary ||
                          'Employee has not submitted a self-assessment summary yet.'}
                      </Text>
                    </View>
                    {sections.map((sec: any) => {
                      const sr = rev.self_ratings_json?.sections?.[sec.key];
                      if (!sr) return null;
                      return (
                        <View key={sec.key} style={styles.selfSecItem}>
                          <Text style={styles.selfSecTitle}>
                            {sec.title}: Self Rating {sr.score || '-'}/5
                          </Text>
                          {sr.comment ? <Text style={styles.pageSub}>{sr.comment}</Text> : null}
                        </View>
                      );
                    })}
                  </View>
                )}

                {contextTab === 'GOALS' && (
                  <View style={{ gap: 10 }}>
                    {(detail?.goals || []).length === 0 ? (
                      <Text style={styles.pageSub}>No active goals recorded.</Text>
                    ) : (
                      (detail?.goals || []).map((g: any) => (
                        <GoalProgressBar
                          key={g.id}
                          value={g.progress_pct}
                          label={`${g.title} (${g.period_label})`}
                        />
                      ))
                    )}
                  </View>
                )}

                {contextTab === 'FEEDBACK' && (
                  <View style={{ gap: 8 }}>
                    {(detail?.peerFeedback || []).length === 0 ? (
                      <Text style={styles.pageSub}>
                        No disclosed peer feedback for this cycle yet.
                      </Text>
                    ) : (
                      (detail?.peerFeedback || []).map((fb: any) => (
                        <View key={fb.id} style={styles.fbCard}>
                          <View style={styles.rowBetween}>
                            <Text style={styles.bold}>{fb.author_name}</Text>
                            <AnonymityBadgePill mode={fb.anonymity_mode} />
                          </View>
                          {fb.strengths ? (
                            <Text style={styles.selfSummaryText}>{fb.strengths}</Text>
                          ) : null}
                          {fb.growth_areas ? (
                            <Text style={styles.pageSub}>{fb.growth_areas}</Text>
                          ) : null}
                        </View>
                      ))
                    )}
                  </View>
                )}
              </View>

              {/* Manager Evaluation Scoring Form */}
              <View style={styles.card}>
                <Text style={styles.empName}>Manager Evaluation</Text>
                {sections.map((sec: any) => (
                  <View key={sec.key} style={styles.secBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.secTitle}>{sec.title}</Text>
                      <Text style={styles.weightTxt}>Weight {sec.weight}%</Text>
                    </View>

                    {sec.type === 'COMPETENCY_RATINGS' ? (
                      <View style={{ gap: 8 }}>
                        {(detail?.competencies || []).map((comp: any) => {
                          const found = (mgrRatings.competencies || []).find(
                            (c) => Number(c.competency_id) === Number(comp.id)
                          );
                          return (
                            <View key={comp.id} style={styles.compCard}>
                              <Text style={styles.compName}>{comp.name}</Text>
                              <RatingScaleButtons
                                value={found?.score || 0}
                                scale={scale}
                                onChange={(s) => handleCompRating(comp.id, s)}
                              />
                            </View>
                          );
                        })}
                      </View>
                    ) : (
                      <>
                        <RatingScaleButtons
                          value={mgrRatings.sections?.[sec.key]?.score || 0}
                          scale={scale}
                          onChange={(s) => handleSectionRating(sec.key, 'score', s)}
                        />
                        <TextInput
                          style={[styles.textInput, styles.textArea]}
                          multiline
                          value={mgrRatings.sections?.[sec.key]?.comment || ''}
                          onChangeText={(v) => handleSectionRating(sec.key, 'comment', v)}
                          placeholder="Manager evaluation comments..."
                          placeholderTextColor="#94A3B8"
                        />
                      </>
                    )}
                  </View>
                ))}

                <Text style={styles.fldLbl}>
                  Manager Summary (Shared with Employee upon Release)
                </Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  multiline
                  value={mgrSummary}
                  onChangeText={setMgrSummary}
                />

                <View style={styles.privateBox}>
                  <View style={styles.rowCenterGap6}>
                    <Lock size={13} color="#78350F" />
                    <Text style={styles.privateLbl}>
                      Private Manager Notes (Strictly Hidden from Employee)
                    </Text>
                  </View>
                  <TextInput
                    style={[
                      styles.textInput,
                      { minHeight: 58, borderColor: '#FDE68A', textAlignVertical: 'top' },
                    ]}
                    multiline
                    value={privateNotes}
                    onChangeText={setPrivateNotes}
                    placeholder="Sensitive manager notes..."
                    placeholderTextColor="#94A3B8"
                  />
                </View>

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    disabled={saving}
                    onPress={() => handleSave(false)}
                  >
                    <Save size={13} color="#17212F" />
                    <Text style={styles.cancelBtnText}>Save Draft</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.navyBtn}
                    disabled={saving}
                    onPress={() => handleSave(true)}
                  >
                    <Send size={13} color="#FFFFFF" />
                    <Text style={styles.whiteBtnText}>Release to Employee</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </>
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  bold: { fontWeight: '700', color: '#17212F' },
  rowGap8: { flexDirection: 'row', gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowCenterGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { gap: 12 },
  headerBlock: { gap: 2 },
  pageH2: { fontSize: 18, fontWeight: '800', color: '#17212F' },
  pageSub: { fontSize: 12, color: '#5B6573', lineHeight: 17 },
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
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  queueTitle: { fontSize: 11, fontWeight: '800', color: '#5B6573', letterSpacing: 0.4 },
  queueCard: {
    width: 175,
    padding: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    gap: 3,
  },
  queueCardActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  queueEmp: { fontSize: 12.5, fontWeight: '800', color: '#17212F' },
  queueCycle: { fontSize: 11, color: '#5B6573' },
  queueStatus: { fontSize: 10.5, fontWeight: '700', color: '#2878C7', marginTop: 2 },
  empName: { fontSize: 15, fontWeight: '800', color: '#17212F' },
  statusBadge: {
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: { fontSize: 11, fontWeight: '800', color: '#2878C7' },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '700', color: '#17212F' },
  ctxTabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
  },
  ctxTabBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F6F8FB',
  },
  ctxTabActive: { backgroundColor: '#2878C7' },
  ctxTabText: { fontSize: 11.5, fontWeight: '700', color: '#5B6573' },
  selfSummaryBox: {
    backgroundColor: '#F6F8FB',
    borderRadius: 10,
    padding: 11,
  },
  selfSummaryText: { fontSize: 12, color: '#17212F', lineHeight: 17 },
  selfSecItem: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
    gap: 2,
  },
  selfSecTitle: { fontSize: 12, fontWeight: '700', color: '#17212F' },
  fbCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 5,
  },
  secBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  secTitle: { fontSize: 12.5, fontWeight: '800', color: '#17212F', flex: 1 },
  weightTxt: { fontSize: 11.5, fontWeight: '800', color: '#2878C7' },
  compCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  compName: { fontSize: 12, fontWeight: '700', color: '#17212F' },
  fldLbl: { fontSize: 11.5, fontWeight: '700', color: '#17212F' },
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
  textArea: { minHeight: 68, textAlignVertical: 'top' },
  privateBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    gap: 7,
  },
  privateLbl: { fontSize: 12, fontWeight: '800', color: '#78350F', flex: 1 },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 4 },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: '#17212F' },
  navyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#17365D',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  whiteBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
});
