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
  Save,
  Send,
  Award,
  Inbox,
  MessageSquarePlus,
  History,
  X,
} from 'lucide-react-native';
import { DateTimePickerField } from '../common/DateTimePickerField';
import {
  listMyReviews,
  getReviewDetail,
  saveSelfAssessment,
  listFeedbackRequests,
  createFeedbackRequest,
  submitFeedbackRequest,
  declineFeedbackRequest,
  getFeedbackHistory,
  listReviewCycles,
  PerfMeta,
  PerfReviewItem,
  PerfFeedbackItem,
  PerfReviewCycle,
} from '../../api/performanceApi';
import {
  REVIEW_STATUS_LABELS,
  formatPerfLabel,
  RatingScaleButtons,
  GoalProgressBar,
  AnonymityBadgePill,
  PerfOptionSelect,
} from './PerfUiShared';

type SubHub = 'self' | 'feedback';

interface ReviewsAndFeedbackPanelProps {
  meta: PerfMeta | null;
  initialSubHub?: SubHub;
  initialReviewId?: string;
  onChanged?: () => void;
}

export const ReviewsAndFeedbackPanel: React.FC<ReviewsAndFeedbackPanelProps> = ({
  meta,
  initialSubHub = 'self',
  initialReviewId,
  onChanged,
}) => {
  const insets = useSafeAreaInsets();
  const [subHub, setSubHub] = useState<SubHub>(initialSubHub);
  const [loading, setLoading] = useState(true);

  // Self-Assessment State
  const [myReviews, setMyReviews] = useState<PerfReviewItem[]>([]);
  const [selectedId, setSelectedId] = useState(initialReviewId || '');
  const [detail, setDetail] = useState<any>(null);
  const [ratings, setRatings] = useState<{
    sections: Record<string, { score?: number; comment?: string }>;
    competencies: Array<{ competency_id: number; score: number }>;
  }>({ sections: {}, competencies: [] });
  const [summary, setSummary] = useState('');
  const [savingSelf, setSavingSelf] = useState(false);

  // Peer Feedback State
  const [fbTab, setFbTab] = useState<'INBOX' | 'REQUEST' | 'HISTORY'>('INBOX');
  const [requests, setRequests] = useState<{
    incoming: PerfFeedbackItem[];
    outgoing: PerfFeedbackItem[];
  }>({ incoming: [], outgoing: [] });
  const [history, setHistory] = useState<{
    received: PerfFeedbackItem[];
    given: PerfFeedbackItem[];
    withheldForPrivacyCount: number;
    minAnonymousThreshold: number;
  }>({
    received: [],
    given: [],
    withheldForPrivacyCount: 0,
    minAnonymousThreshold: 3,
  });
  const [cycles, setCycles] = useState<PerfReviewCycle[]>([]);
  const [activeReq, setActiveReq] = useState<PerfFeedbackItem | null>(null);
  const [submitForm, setSubmitForm] = useState({ strengths: '', growth_areas: '' });
  const [reqForm, setReqForm] = useState({
    reviewer_user_id: '',
    cycle_id: '',
    relationship_type: 'PEER',
    due_date: '',
  });

  useEffect(() => {
    setSubHub(initialSubHub);
  }, [initialSubHub]);

  useEffect(() => {
    if (initialReviewId) setSelectedId(initialReviewId);
  }, [initialReviewId]);

  const loadSelfReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listMyReviews();
      const list = res.data || [];
      setMyReviews(list);
      if (!selectedId && list.length > 0) setSelectedId(String(list[0].id));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const loadReviewDetail = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await getReviewDetail(id);
      if (res.success && res.data) {
        const d = res.data;
        setDetail(d);
        const existing = d.review?.self_ratings_json || {};
        setRatings({
          sections: existing.sections || {},
          competencies: existing.competencies || [],
        });
        setSummary(d.review?.self_summary || '');
      }
    } catch {
      Alert.alert('Error', 'Failed to load review detail.');
    }
  }, []);

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, histRes, cycRes] = await Promise.all([
        listFeedbackRequests(),
        getFeedbackHistory(),
        listReviewCycles(),
      ]);
      if (reqRes.success && reqRes.data) setRequests(reqRes.data);
      if (histRes.success && histRes.data) setHistory(histRes.data);
      if (cycRes.success && cycRes.data) setCycles(cycRes.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subHub === 'self') loadSelfReviews();
    else loadFeedback();
  }, [subHub, loadSelfReviews, loadFeedback]);

  useEffect(() => {
    if (subHub === 'self' && selectedId) loadReviewDetail(selectedId);
  }, [subHub, selectedId, loadReviewDetail]);

  const handleSectionRating = (secKey: string, field: string, val: any) => {
    setRatings((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [secKey]: { ...(prev.sections?.[secKey] || {}), [field]: val },
      },
    }));
  };

  const handleCompRating = (compId: number, score: number) => {
    setRatings((prev) => {
      const existing = prev.competencies || [];
      const idx = existing.findIndex((c) => Number(c.competency_id) === Number(compId));
      const next = [...existing];
      if (idx >= 0) next[idx] = { ...next[idx], score };
      else next.push({ competency_id: compId, score });
      return { ...prev, competencies: next };
    });
  };

  const handleSaveSelf = async (submit = false) => {
    if (!selectedId) return;
    setSavingSelf(true);
    try {
      const res = await saveSelfAssessment(selectedId, {
        self_ratings_json: ratings,
        self_summary: summary,
        submit,
      });
      if (res.success) {
        Alert.alert(
          'Saved',
          res.message || (submit ? 'Self-assessment submitted.' : 'Draft saved.')
        );
        loadSelfReviews();
        loadReviewDetail(selectedId);
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save self-assessment.');
      }
    } catch {
      Alert.alert('Error', 'Failed to save self-assessment.');
    } finally {
      setSavingSelf(false);
    }
  };

  const handleSubmit360 = async () => {
    if (!activeReq || !submitForm.strengths.trim()) {
      Alert.alert('Required', 'Please describe key strengths & impact.');
      return;
    }
    try {
      const res = await submitFeedbackRequest(activeReq.id, submitForm);
      if (res.success) {
        Alert.alert('Submitted', '360° peer feedback submitted.');
        setActiveReq(null);
        setSubmitForm({ strengths: '', growth_areas: '' });
        loadFeedback();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to submit feedback.');
      }
    } catch {
      Alert.alert('Error', 'Failed to submit feedback.');
    }
  };

  const handleDecline = async (id: number) => {
    try {
      const res = await declineFeedbackRequest(id);
      if (res.success) {
        Alert.alert('Declined', 'Request declined.');
        loadFeedback();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to decline request.');
      }
    } catch {
      Alert.alert('Error', 'Failed to decline request.');
    }
  };

  const handleCreateRequest = async () => {
    if (!reqForm.reviewer_user_id) {
      Alert.alert('Required', 'Please select a peer reviewer.');
      return;
    }
    try {
      const res = await createFeedbackRequest(reqForm);
      if (res.success) {
        Alert.alert('Sent', '360° peer feedback request sent.');
        setReqForm({
          reviewer_user_id: '',
          cycle_id: '',
          relationship_type: 'PEER',
          due_date: '',
        });
        loadFeedback();
      } else {
        Alert.alert('Notice', res.message || 'Failed to send request.');
      }
    } catch {
      Alert.alert('Error', 'Failed to send feedback request.');
    }
  };

  const rev: PerfReviewItem | undefined = detail?.review;
  const isLocked = Boolean(rev && rev.status === 'RELEASED');
  const scale = detail?.template?.rating_scale_json || [];
  const sections = detail?.template?.sections_json || [];
  const modalBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <View style={styles.root}>
      {/* Sub-hub tabs matching web HubSubTabs */}
      <View style={styles.hubTabsRow}>
        <TouchableOpacity
          style={[styles.hubTabBtn, subHub === 'self' && styles.hubTabActive]}
          onPress={() => setSubHub('self')}
        >
          <Text style={[styles.hubTabText, subHub === 'self' && styles.hubTabTextActive]}>
            My Self-Assessment
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.hubTabBtn, subHub === 'feedback' && styles.hubTabActive]}
          onPress={() => setSubHub('feedback')}
        >
          <Text style={[styles.hubTabText, subHub === 'feedback' && styles.hubTabTextActive]}>
            360° Peer Feedback
          </Text>
        </TouchableOpacity>
      </View>

      {subHub === 'self' ? (
        <View style={styles.sectionWrap}>
          <View style={styles.headerBlock}>
            <Text style={styles.pageH2}>Self-Assessment &amp; Appraisal</Text>
            <Text style={styles.pageSub}>
              Reflect on your goal attainment, competencies, and view released appraisal outcomes.
            </Text>
          </View>

          {myReviews.length > 0 && (
            <PerfOptionSelect
              value={selectedId}
              options={myReviews.map((r) => ({
                value: String(r.id),
                label: `${r.cycle_name} (${formatPerfLabel(REVIEW_STATUS_LABELS, r.status)})`,
              }))}
              title="Select Appraisal Cycle"
              onChange={(v) => setSelectedId(v)}
            />
          )}

          {loading ? (
            <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
          ) : myReviews.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No Appraisal Assigned Yet</Text>
              <Text style={styles.emptySub}>
                Once HR launches a performance review cycle, your self-assessment will appear here.
              </Text>
            </View>
          ) : rev ? (
            <>
              {Boolean(rev.released_to_employee) && (
                <View style={styles.releasedCard}>
                  <View style={styles.rowCenterGap8}>
                    <Award size={18} color="#065F46" />
                    <Text style={styles.releasedTitle}>
                      Final Released Rating: {rev.final_rating_label || 'Completed'} (
                      {rev.calculated_score ?? 'N/A'} / 5)
                    </Text>
                  </View>
                  <Text style={styles.releasedSub}>
                    Status: {formatPerfLabel(REVIEW_STATUS_LABELS, rev.status)}
                  </Text>
                  {rev.manager_summary ? (
                    <View style={styles.mgrSummaryBox}>
                      <Text style={styles.mgrSummaryLbl}>Manager Summary:</Text>
                      <Text style={styles.mgrSummaryTxt}>{rev.manager_summary}</Text>
                    </View>
                  ) : null}
                </View>
              )}

              <View style={styles.card}>
                <View style={styles.cycleTopDivider}>
                  <Text style={styles.cardTitle}>{rev.cycle_name}</Text>
                  <Text style={styles.pageSub}>
                    Manager: {rev.manager_name || 'Unassigned'} · Status:{' '}
                    {formatPerfLabel(REVIEW_STATUS_LABELS, rev.status)}
                  </Text>
                  {rev.self_review_deadline ? (
                    <Text style={styles.dueText}>
                      Due: {String(rev.self_review_deadline).slice(0, 10)}
                    </Text>
                  ) : null}
                </View>

                {sections.map((sec: any) => (
                  <View key={sec.key} style={styles.secBox}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.secTitle}>{sec.title}</Text>
                      <Text style={styles.weightBadge}>Weight {sec.weight}%</Text>
                    </View>
                    {sec.prompt ? <Text style={styles.pageSub}>{sec.prompt}</Text> : null}

                    {sec.type === 'COMPETENCY_RATINGS' ? (
                      <View style={{ gap: 8 }}>
                        {(detail?.competencies || []).map((comp: any) => {
                          const found = (ratings.competencies || []).find(
                            (c) => Number(c.competency_id) === Number(comp.id)
                          );
                          return (
                            <View key={comp.id} style={styles.compCard}>
                              <Text style={styles.compName}>{comp.name}</Text>
                              <RatingScaleButtons
                                value={found?.score || 0}
                                disabled={isLocked}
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
                          value={ratings.sections?.[sec.key]?.score || 0}
                          disabled={isLocked}
                          scale={scale}
                          onChange={(s) => handleSectionRating(sec.key, 'score', s)}
                        />
                        <TextInput
                          style={[styles.textInput, styles.textArea]}
                          editable={!isLocked}
                          value={ratings.sections?.[sec.key]?.comment || ''}
                          onChangeText={(v) => handleSectionRating(sec.key, 'comment', v)}
                          placeholder="Provide concrete outcomes, metrics, and evidence..."
                          placeholderTextColor="#94A3B8"
                          multiline
                        />
                      </>
                    )}
                  </View>
                ))}

                <Text style={styles.fldLbl}>Overall Self-Assessment Summary</Text>
                <TextInput
                  style={[styles.textInput, { minHeight: 82, textAlignVertical: 'top' }]}
                  editable={!isLocked}
                  value={summary}
                  onChangeText={setSummary}
                  placeholder="Summarize key achievements, challenges overcome, and focus for next cycle..."
                  placeholderTextColor="#94A3B8"
                  multiline
                />

                {!isLocked && (
                  <View style={styles.modalFooter}>
                    <TouchableOpacity
                      style={styles.cancelBtn}
                      disabled={savingSelf}
                      onPress={() => handleSaveSelf(false)}
                    >
                      <Save size={13} color="#17212F" />
                      <Text style={styles.cancelBtnText}>Save Draft</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.navyBtn}
                      disabled={savingSelf}
                      onPress={() => handleSaveSelf(true)}
                    >
                      <Send size={13} color="#FFFFFF" />
                      <Text style={styles.whiteBtnText}>Submit Self-Assessment</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Goals Reference */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Your OKRs &amp; Goal Attainment</Text>
                {(detail?.goals || []).length === 0 ? (
                  <Text style={styles.pageSub}>No active goals linked.</Text>
                ) : (
                  (detail?.goals || []).map((g: any) => (
                    <View key={g.id} style={styles.refBox}>
                      <Text style={styles.refTitle}>{g.title}</Text>
                      <GoalProgressBar value={g.progress_pct} label={g.period_label} />
                    </View>
                  ))
                )}
              </View>

              {/* Disclosed Peer Feedback */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Disclosed Peer Feedback</Text>
                {detail?.withheldFeedbackCount > 0 && (
                  <View style={styles.withheldBanner}>
                    <Text style={styles.withheldText}>
                      {detail.withheldFeedbackCount} anonymous response(s) are withheld until cycle
                      release / minimum threshold.
                    </Text>
                  </View>
                )}
                {(detail?.peerFeedback || []).length === 0 ? (
                  <Text style={styles.pageSub}>No disclosed peer feedback available yet.</Text>
                ) : (
                  (detail?.peerFeedback || []).map((fb: any) => (
                    <View key={fb.id} style={styles.fbBox}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.fbAuthor}>{fb.author_name}</Text>
                        <AnonymityBadgePill mode={fb.anonymity_mode} />
                      </View>
                      {fb.strengths ? (
                        <Text style={styles.fbText}>
                          <Text style={styles.bold}>Strengths: </Text>
                          {fb.strengths}
                        </Text>
                      ) : null}
                      {fb.growth_areas ? (
                        <Text style={styles.fbSubText}>
                          <Text style={styles.bold}>Growth: </Text>
                          {fb.growth_areas}
                        </Text>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
            </>
          ) : null}
        </View>
      ) : (
        /* 360 PEER FEEDBACK */
        <View style={styles.sectionWrap}>
          <View style={styles.headerBlock}>
            <Text style={styles.pageH2}>Peer Feedback &amp; 360° History</Text>
            <Text style={styles.pageSub}>
              Ask colleagues for 360° feedback or reply to requests—with clear privacy rules shown
              upfront.
            </Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {[
              {
                key: 'INBOX',
                label: `Pending (${requests.incoming.filter((r) => r.status === 'PENDING').length})`,
                Icon: Inbox,
              },
              { key: 'REQUEST', label: 'Request 360° Feedback', Icon: MessageSquarePlus },
              { key: 'HISTORY', label: 'Feedback History', Icon: History },
            ].map((t) => {
              const active = fbTab === t.key;
              const IconComp = t.Icon;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[styles.hubTabBtn, active && styles.hubTabActive]}
                  onPress={() => setFbTab(t.key as any)}
                >
                  <IconComp size={13} color={active ? '#FFFFFF' : '#5B6573'} />
                  <Text style={[styles.hubTabText, active && styles.hubTabTextActive]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {loading ? (
            <ActivityIndicator size="large" color="#17365D" style={{ marginVertical: 24 }} />
          ) : fbTab === 'INBOX' ? (
            requests.incoming.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptySub}>
                  You have no incoming 360° peer feedback requests right now.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {requests.incoming.map((r) => (
                  <View key={r.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>Feedback for {r.subject_name}</Text>
                      <View style={styles.statusTag}>
                        <Text style={styles.statusTagText}>{r.status}</Text>
                      </View>
                    </View>
                    <AnonymityBadgePill
                      mode={r.anonymity_mode}
                      minThreshold={r.min_anonymous_responses || 3}
                    />
                    <Text style={styles.pageSub}>
                      Relationship: {String(r.relationship_type || 'PEER').replace(/_/g, ' ')} ·
                      Requested by {r.requester_name}
                      {r.cycle_name ? ` · Cycle: ${r.cycle_name}` : ''}
                      {r.due_date ? ` · Due: ${String(r.due_date).slice(0, 10)}` : ''}
                    </Text>
                    {r.status === 'PENDING' && (
                      <View style={styles.modalFooter}>
                        <TouchableOpacity
                          style={styles.cancelBtn}
                          onPress={() => handleDecline(r.id)}
                        >
                          <Text style={styles.cancelBtnText}>Decline</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.skyBtn}
                          onPress={() => {
                            setActiveReq(r);
                            setSubmitForm({ strengths: '', growth_areas: '' });
                          }}
                        >
                          <Text style={styles.whiteBtnText}>Write Feedback</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )
          ) : fbTab === 'REQUEST' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Request 360° Peer Feedback</Text>
              <Text style={styles.fldLbl}>Select Peer Reviewer *</Text>
              <PerfOptionSelect
                value={reqForm.reviewer_user_id}
                options={[
                  { value: '', label: 'Choose colleague...' },
                  ...(meta?.users || [])
                    .filter((u) => Number(u.id) !== Number(meta?.currentUserId))
                    .map((u) => ({
                      value: String(u.id),
                      label: `${u.name}${u.designation ? ` (${u.designation})` : ''}`,
                    })),
                ]}
                title="Peer Reviewer"
                searchable
                onChange={(v) => setReqForm({ ...reqForm, reviewer_user_id: v })}
              />

              <View style={styles.twoCol}>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Review Cycle (Optional)</Text>
                  <PerfOptionSelect
                    value={reqForm.cycle_id}
                    options={[
                      { value: '', label: 'Cycle-Independent' },
                      ...cycles.map((c) => ({ value: String(c.id), label: c.name })),
                    ]}
                    title="Review Cycle"
                    onChange={(v) => setReqForm({ ...reqForm, cycle_id: v })}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.fldLbl}>Relationship</Text>
                  <PerfOptionSelect
                    value={reqForm.relationship_type}
                    options={[
                      { value: 'PEER', label: 'Peer' },
                      { value: 'CROSS_FUNCTIONAL', label: 'Cross-Functional' },
                      { value: 'UPWARD', label: 'Upward' },
                    ]}
                    title="Relationship"
                    onChange={(v) => setReqForm({ ...reqForm, relationship_type: v })}
                  />
                </View>
              </View>

              <Text style={styles.fldLbl}>Due Date</Text>
              <DateTimePickerField
                mode="date"
                value={reqForm.due_date}
                onChange={(v) => setReqForm({ ...reqForm, due_date: v })}
                placeholder="Select due date"
              />

              <TouchableOpacity
                style={[styles.navyBtn, { alignSelf: 'flex-start', marginTop: 4 }]}
                onPress={handleCreateRequest}
              >
                <Send size={13} color="#FFFFFF" />
                <Text style={styles.whiteBtnText}>Send Request</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Received Feedback</Text>
                {history.withheldForPrivacyCount > 0 && (
                  <View style={styles.withheldBanner}>
                    <Text style={styles.withheldText}>
                      {history.withheldForPrivacyCount} anonymous peer response(s) are currently
                      withheld to protect reviewer anonymity (minimum {history.minAnonymousThreshold}{' '}
                      responses required).
                    </Text>
                  </View>
                )}
                {history.received.length === 0 ? (
                  <Text style={styles.pageSub}>No disclosed feedback received yet.</Text>
                ) : (
                  history.received.map((fb) => (
                    <View key={fb.id} style={styles.fbBox}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.fbAuthor}>{fb.author_name}</Text>
                        <AnonymityBadgePill
                          mode={fb.anonymity_mode}
                          minThreshold={history.minAnonymousThreshold}
                        />
                      </View>
                      {fb.strengths ? (
                        <Text style={styles.fbText}>
                          <Text style={styles.bold}>Strengths: </Text>
                          {fb.strengths}
                        </Text>
                      ) : null}
                      {fb.growth_areas ? (
                        <Text style={styles.fbSubText}>
                          <Text style={styles.bold}>Growth: </Text>
                          {fb.growth_areas}
                        </Text>
                      ) : null}
                      <Text style={styles.dateMini}>{String(fb.created_at || '').slice(0, 10)}</Text>
                    </View>
                  ))
                )}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Feedback You Shared</Text>
                {history.given.length === 0 ? (
                  <Text style={styles.pageSub}>You haven't submitted feedback yet.</Text>
                ) : (
                  history.given.map((fb) => (
                    <View key={fb.id} style={styles.fbBox}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.fbAuthor}>To: {fb.subject_name}</Text>
                        <AnonymityBadgePill mode={fb.anonymity_mode} />
                      </View>
                      {fb.strengths ? <Text style={styles.fbText}>{fb.strengths}</Text> : null}
                      {fb.growth_areas ? (
                        <Text style={styles.fbSubText}>{fb.growth_areas}</Text>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
            </View>
          )}
        </View>
      )}

      {/* Write 360 Feedback Modal */}
      <Modal
        visible={Boolean(activeReq)}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveReq(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                360° Feedback for {activeReq?.subject_name}
              </Text>
              <TouchableOpacity onPress={() => setActiveReq(null)}>
                <X size={18} color="#5B6573" />
              </TouchableOpacity>
            </View>
            {activeReq && (
              <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
                <AnonymityBadgePill
                  mode={activeReq.anonymity_mode}
                  minThreshold={activeReq.min_anonymous_responses || 3}
                />
                <Text style={styles.fldLbl}>Key Strengths &amp; Impact *</Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  multiline
                  value={submitForm.strengths}
                  onChangeText={(v) => setSubmitForm({ ...submitForm, strengths: v })}
                />
                <Text style={styles.fldLbl}>Constructive Growth Areas</Text>
                <TextInput
                  style={[styles.textInput, styles.textArea]}
                  multiline
                  value={submitForm.growth_areas}
                  onChangeText={(v) => setSubmitForm({ ...submitForm, growth_areas: v })}
                />
                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => setActiveReq(null)}
                  >
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.navyBtn} onPress={handleSubmit360}>
                    <Text style={styles.whiteBtnText}>Submit Feedback</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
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
  rowCenterGap8: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  root: { gap: 12 },
  hubTabsRow: { flexDirection: 'row', gap: 8 },
  hubTabBtn: {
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
  hubTabActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  hubTabText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
  hubTabTextActive: { color: '#FFFFFF' },
  sectionWrap: { gap: 12 },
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
  releasedCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  releasedTitle: { fontSize: 13.5, fontWeight: '800', color: '#065F46', flex: 1 },
  releasedSub: { fontSize: 12, fontWeight: '600', color: '#047857' },
  mgrSummaryBox: {
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderWidth: 1,
    borderColor: '#D1FAE5',
    borderRadius: 10,
    padding: 10,
    gap: 3,
  },
  mgrSummaryLbl: { fontSize: 11.5, fontWeight: '800', color: '#064E3B' },
  mgrSummaryTxt: { fontSize: 12, color: '#064E3B', lineHeight: 17 },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  cycleTopDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
    gap: 2,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#17212F' },
  dueText: { fontSize: 11.5, fontWeight: '700', color: '#2878C7', marginTop: 2 },
  secBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  secTitle: { fontSize: 13, fontWeight: '800', color: '#17212F', flex: 1 },
  weightBadge: { fontSize: 11.5, fontWeight: '800', color: '#2878C7' },
  compCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 7,
  },
  compName: { fontSize: 12, fontWeight: '700', color: '#17212F' },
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
  textArea: { minHeight: 70, textAlignVertical: 'top' },
  refBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  refTitle: { fontSize: 12.5, fontWeight: '700', color: '#17212F' },
  withheldBanner: {
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 10,
    padding: 10,
  },
  withheldText: { fontSize: 11.5, color: '#17365D', lineHeight: 16 },
  fbBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    padding: 11,
    gap: 6,
  },
  fbAuthor: { fontSize: 12.5, fontWeight: '800', color: '#17212F' },
  fbText: { fontSize: 12, color: '#17212F' },
  fbSubText: { fontSize: 12, color: '#5B6573' },
  dateMini: { fontSize: 10.5, color: '#94A3B8' },
  statusTag: { backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  statusTagText: { fontSize: 10, fontWeight: '800', color: '#334155' },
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
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: '#5B6573' },
  modalFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 6 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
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
});
