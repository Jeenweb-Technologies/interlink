import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  ArrowRight,
  BarChart2,
  ClipboardList,
  ListChecks,
  Building2,
  GitFork,
  Users,
  UserCheck,
  Search,
  Plus,
  Check,
  X,
  Hourglass,
  ChevronDown,
  ChevronUp,
  Copy,
  Trash2,
  Star,
  Sliders,
  ThumbsUp,
  ThumbsDown,
  GitBranch,
  ShieldCheck,
  IdCard,
  Eye,
  Sparkles,
  Send,
  CheckCircle2,
} from 'lucide-react-native';
import { DateTimePickerField } from '../common/DateTimePickerField';
import {
  createPoll,
  updatePoll,
  getPollById,
  PollQuestionItem,
  PollQuestionType,
} from '../../api/pollApi';
import { AudienceTargetsResponse } from '../../api/announcementApi';

const QUESTION_TYPES: Array<{ id: PollQuestionType; label: string }> = [
  { id: 'single_choice', label: 'Single Choice (Radio)' },
  { id: 'multiple_choice', label: 'Multiple Choice (Checkbox)' },
  { id: 'rating', label: 'Star Rating (1 - 5 or 10)' },
  { id: 'likert_scale', label: 'Likert Scale (1 - 5)' },
  { id: 'yes_no', label: 'Yes / No' },
  { id: 'short_text', label: 'Short Text' },
  { id: 'long_text', label: 'Paragraph / Long Text' },
  { id: 'dropdown', label: 'Dropdown Select' },
  { id: 'number', label: 'Number Input' },
  { id: 'date', label: 'Date Picker' },
];

const CATEGORIES = [
  { id: 'general', label: 'General Feedback' },
  { id: 'workplace', label: 'Workplace & Facilities' },
  { id: 'hr', label: 'HR & People Culture' },
  { id: 'pulse', label: 'Team Pulse Check' },
  { id: 'event', label: 'Event & Meeting Feedback' },
  { id: 'it', label: 'IT & Tooling Survey' },
];

const RESULTS_VISIBILITY_OPTIONS = [
  { id: 'respondents_after_vote', label: 'Respondents after voting' },
  { id: 'public_immediate', label: 'Public to all immediately' },
  { id: 'creator_only', label: 'Admins & Creator only' },
] as const;

const RETENTION_OPTIONS = [
  { id: 'forever', label: 'Indefinite (Keep forever)' },
  { id: '30_days', label: 'Auto-purge responses after 30 days' },
  { id: '90_days', label: 'Auto-purge responses after 90 days' },
  { id: '180_days', label: 'Auto-purge responses after 180 days' },
  { id: '365_days', label: 'Auto-purge responses after 1 year' },
];

const LIKERT_LABELS = [
  'Strongly Disagree',
  'Disagree',
  'Neutral',
  'Agree',
  'Strongly Agree',
];

const makeDefaultQuestion = (qType: PollQuestionType = 'single_choice'): PollQuestionItem => ({
  id: `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
  question_text: '',
  description: '',
  question_type: qType,
  is_required: true,
  options: ['Option 1', 'Option 2'],
  rating_scale: 5,
  min_value: null,
  max_value: null,
  validation_rules: {},
  conditional_logic: null,
});

const isQuestionVisibleInPreview = (
  q: PollQuestionItem,
  answers: Record<string, any>
): boolean => {
  if (!q.conditional_logic) return true;
  const { depends_on_question_id, operator, value } = q.conditional_logic;
  if (!depends_on_question_id) return true;

  const parentAnswer = answers[String(depends_on_question_id)];
  if (parentAnswer === undefined || parentAnswer === null || parentAnswer === '') return false;

  const strVal = String(value || '').toLowerCase().trim();
  const parentStr = Array.isArray(parentAnswer)
    ? parentAnswer.map((v) => String(v).toLowerCase().trim())
    : String(parentAnswer).toLowerCase().trim();

  if (operator === 'equals') {
    return Array.isArray(parentStr) ? parentStr.includes(strVal) : parentStr === strVal;
  }
  if (operator === 'not_equals') {
    return Array.isArray(parentStr) ? !parentStr.includes(strVal) : parentStr !== strVal;
  }
  if (operator === 'contains') {
    return Array.isArray(parentStr)
      ? parentStr.some((p) => p.includes(strVal))
      : parentStr.includes(strVal);
  }
  return true;
};

interface CreatePollModalProps {
  visible: boolean;
  editPollId: number | null;
  audienceTargets: AudienceTargetsResponse;
  onClose: () => void;
  onSaved: () => void;
}

type BuilderTab = 'setup' | 'questions' | 'privacy' | 'preview';

export const CreatePollModal: React.FC<CreatePollModalProps> = ({
  visible,
  editPollId,
  audienceTargets,
  onClose,
  onSaved,
}) => {
  const insets = useSafeAreaInsets();
  const isEdit = Boolean(editPollId);

  const [activeTab, setActiveTab] = useState<BuilderTab>('setup');
  const [submitting, setSubmitting] = useState(false);
  const [fetchingPoll, setFetchingPoll] = useState(false);

  // Setup fields
  const [type, setType] = useState<'poll' | 'survey' | 'form'>('poll');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('general');
  const [targetType, setTargetType] = useState<'company' | 'department' | 'team' | 'users'>('company');
  const [targetIds, setTargetIds] = useState<number[]>([]);
  const [targetSearchTerm, setTargetSearchTerm] = useState('');

  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [hasExpiry, setHasExpiry] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [endTime, setEndTime] = useState('18:00');

  // Privacy & Governance fields
  const [responseMode, setResponseMode] = useState<'identified' | 'anonymous'>('identified');
  const [anonymityNotice, setAnonymityNotice] = useState('');
  const [isResponseLimitEnabled, setIsResponseLimitEnabled] = useState(false);
  const [maxResponsesPerUser, setMaxResponsesPerUser] = useState<number>(1);
  const [hasTotalCap, setHasTotalCap] = useState(false);
  const [maxTotalResponses, setMaxTotalResponses] = useState('100');
  const [resultsVisibility, setResultsVisibility] = useState<
    'respondents_after_vote' | 'public_immediate' | 'creator_only'
  >('respondents_after_vote');
  const [allowComments, setAllowComments] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [retentionPolicy, setRetentionPolicy] = useState('forever');

  // Questions
  const [questions, setQuestions] = useState<PollQuestionItem[]>([
    makeDefaultQuestion('single_choice'),
  ]);

  // Live simulator state
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, any>>({});

  // Inline dropdown state
  const [openPicker, setOpenPicker] = useState<string | null>(null);

  const resetForm = () => {
    setActiveTab('setup');
    setType('poll');
    setTitle('');
    setDescription('');
    setCategory('general');
    setTargetType('company');
    setTargetIds([]);
    setTargetSearchTerm('');
    setStartDate('');
    setStartTime('09:00');
    setHasExpiry(false);
    setEndDate('');
    setEndTime('18:00');
    setResponseMode('identified');
    setAnonymityNotice('');
    setIsResponseLimitEnabled(false);
    setMaxResponsesPerUser(1);
    setHasTotalCap(false);
    setMaxTotalResponses('100');
    setResultsVisibility('respondents_after_vote');
    setAllowComments(false);
    setIsPinned(false);
    setRetentionPolicy('forever');
    setQuestions([makeDefaultQuestion('single_choice')]);
    setPreviewAnswers({});
    setOpenPicker(null);
  };

  useEffect(() => {
    if (!visible) return;
    setOpenPicker(null);
    setPreviewAnswers({});
    if (!editPollId) {
      resetForm();
      return;
    }

    setFetchingPoll(true);
    getPollById(editPollId)
      .then((res) => {
        const p = res.poll || (res.data as any)?.poll;
        if (res.success && p) {
          setActiveTab('setup');
          setType((p.type as any) || 'poll');
          setTitle(p.title || '');
          setDescription(p.description || '');
          setCategory(p.category || 'general');
          setTargetType((p.target_type as any) || 'company');
          setTargetIds(Array.isArray(p.target_ids) ? p.target_ids.map(Number) : []);
          setResponseMode((p.response_mode as any) || 'identified');
          setAnonymityNotice(p.anonymity_notice || '');
          setIsResponseLimitEnabled(Boolean(p.is_response_limit_enabled));
          setMaxResponsesPerUser(
            p.max_responses_per_user !== undefined && p.max_responses_per_user !== null
              ? Number(p.max_responses_per_user)
              : 1
          );
          setHasTotalCap(Boolean(p.max_total_responses));
          setMaxTotalResponses(String(p.max_total_responses || 100));
          setResultsVisibility((p.results_visibility as any) || 'respondents_after_vote');
          setAllowComments(Boolean(p.allow_comments));
          setIsPinned(Boolean(p.is_pinned));
          setRetentionPolicy(p.retention_policy || 'forever');

          const pad = (n: number) => String(n).padStart(2, '0');
          if (p.start_at) {
            const sd = new Date(p.start_at);
            if (!isNaN(sd.getTime())) {
              setStartDate(`${sd.getFullYear()}-${pad(sd.getMonth() + 1)}-${pad(sd.getDate())}`);
              setStartTime(`${pad(sd.getHours())}:${pad(sd.getMinutes())}`);
            }
          } else {
            setStartDate('');
            setStartTime('09:00');
          }

          if (p.end_at) {
            const ed = new Date(p.end_at);
            if (!isNaN(ed.getTime())) {
              setHasExpiry(true);
              setEndDate(`${ed.getFullYear()}-${pad(ed.getMonth() + 1)}-${pad(ed.getDate())}`);
              setEndTime(`${pad(ed.getHours())}:${pad(ed.getMinutes())}`);
            }
          } else {
            setHasExpiry(false);
            setEndDate('');
            setEndTime('18:00');
          }

          if (Array.isArray(p.questions) && p.questions.length > 0) {
            setQuestions(
              p.questions.map((q: PollQuestionItem, idx: number) => ({
                ...q,
                id: q.id || `q-${idx + 1}`,
                options:
                  Array.isArray(q.options) && q.options.length > 0
                    ? q.options
                    : ['Option 1', 'Option 2'],
              }))
            );
          } else {
            setQuestions([makeDefaultQuestion('single_choice')]);
          }
        } else {
          Alert.alert('Error', 'Could not load poll data');
          onClose();
        }
      })
      .catch(() => {
        Alert.alert('Error', 'Failed to load poll details');
        onClose();
      })
      .finally(() => setFetchingPoll(false));
  }, [visible, editPollId]);

  const filteredDepartments = useMemo(() => {
    const q = targetSearchTerm.trim().toLowerCase();
    return q
      ? audienceTargets.departments.filter((d) => (d.name || '').toLowerCase().includes(q))
      : audienceTargets.departments;
  }, [audienceTargets.departments, targetSearchTerm]);

  const filteredTeams = useMemo(() => {
    const q = targetSearchTerm.trim().toLowerCase();
    return q
      ? audienceTargets.teams.filter((t) => (t.name || '').toLowerCase().includes(q))
      : audienceTargets.teams;
  }, [audienceTargets.teams, targetSearchTerm]);

  const filteredUsers = useMemo(() => {
    const q = targetSearchTerm.trim().toLowerCase();
    if (!q) return audienceTargets.users;
    return audienceTargets.users.filter(
      (u) =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.designation || '').toLowerCase().includes(q) ||
        (u.department_name || '').toLowerCase().includes(q)
    );
  }, [audienceTargets.users, targetSearchTerm]);

  const activeAudienceList =
    targetType === 'department'
      ? filteredDepartments
      : targetType === 'team'
        ? filteredTeams
        : filteredUsers;

  const handleToggleTargetId = (tid: number) => {
    setTargetIds((prev) => (prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]));
  };

  const handleSelectAllTargets = () => {
    const allIds = activeAudienceList.map((i) => Number(i.id));
    if (allIds.length === 0) return;
    const hasAll = allIds.every((tid) => targetIds.includes(tid));
    if (hasAll) {
      setTargetIds((prev) => prev.filter((x) => !allIds.includes(x)));
    } else {
      setTargetIds((prev) => Array.from(new Set([...prev, ...allIds])));
    }
  };

  const handleAddQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      makeDefaultQuestion(type === 'poll' ? 'single_choice' : 'short_text'),
    ]);
  };

  const handleDuplicateQuestion = (idx: number) => {
    const src = questions[idx];
    const dup: PollQuestionItem = {
      ...src,
      id: `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      question_text: src.question_text ? `${src.question_text} (Copy)` : '',
      options: src.options ? [...src.options] : ['Option 1', 'Option 2'],
      conditional_logic: null,
    };
    setQuestions((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, dup);
      return next;
    });
  };

  const handleUpdateQuestion = (idx: number, patch: Partial<PollQuestionItem>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const handleMoveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleRemoveQuestion = (idx: number) => {
    if (questions.length <= 1) {
      Alert.alert('Notice', 'A poll or survey must contain at least one question.');
      return;
    }
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddOption = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i === qIdx
          ? { ...q, options: [...(q.options || []), `Option ${(q.options || []).length + 1}`] }
          : q
      )
    );
  };

  const handleUpdateOption = (qIdx: number, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...(q.options || [])];
        nextOpts[optIdx] = val;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleRemoveOption = (qIdx: number, optIdx: number) => {
    const q = questions[qIdx];
    const nextOpts = (q.options || []).filter((_, i) => i !== optIdx);
    if (
      nextOpts.length < 2 &&
      ['single_choice', 'multiple_choice', 'dropdown'].includes(q.question_type)
    ) {
      Alert.alert('Minimum Options', 'At least 2 options are required for choice questions.');
      return;
    }
    handleUpdateQuestion(qIdx, { options: nextOpts });
  };

  const handleSubmit = async (publishStatus: 'draft' | 'published') => {
    if (!title.trim()) {
      Alert.alert('Required', 'Please provide a title for this item.');
      setActiveTab('setup');
      return;
    }

    if (targetType !== 'company' && targetIds.length === 0) {
      const lbl =
        targetType === 'department' ? 'department' : targetType === 'team' ? 'team' : 'employee';
      Alert.alert('Audience Required', `Please select at least one targeted ${lbl}.`);
      setActiveTab('setup');
      return;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.question_text.trim()) {
        Alert.alert('Question Required', `Question ${i + 1} is missing question text.`);
        setActiveTab('questions');
        return;
      }
      if (['single_choice', 'multiple_choice', 'dropdown'].includes(q.question_type)) {
        const cleanOpts = (q.options || []).map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) {
          Alert.alert('Choices Required', `Question ${i + 1} must have at least 2 choices.`);
          setActiveTab('questions');
          return;
        }
      }
    }

    const startAtStr = startDate
      ? `${startDate} ${startTime.length === 5 ? `${startTime}:00` : startTime}`
      : new Date();
    const endAtStr =
      hasExpiry && endDate
        ? `${endDate} ${endTime.length === 5 ? `${endTime}:00` : endTime}`
        : null;

    setSubmitting(true);
    try {
      const payload = {
        type,
        title: title.trim(),
        description: description.trim() || null,
        category,
        status: publishStatus,
        response_mode: responseMode,
        anonymity_notice: anonymityNotice.trim() || null,
        target_type: targetType,
        target_ids: targetType === 'company' ? [] : targetIds,
        start_at: startAtStr,
        end_at: endAtStr,
        is_response_limit_enabled: isResponseLimitEnabled,
        max_responses_per_user: maxResponsesPerUser,
        max_total_responses: hasTotalCap ? Number(maxTotalResponses) || 100 : null,
        results_visibility: resultsVisibility,
        allow_comments: allowComments,
        is_pinned: isPinned,
        reminders_enabled: true,
        reminder_frequency_days: 3,
        retention_policy: retentionPolicy,
        questions: questions.map((q, idx) => ({
          question_order: idx + 1,
          question_text: q.question_text.trim(),
          description: q.description?.trim() || null,
          question_type: q.question_type,
          is_required: q.is_required !== false,
          options: (q.options || []).map((o) => o.trim()).filter(Boolean),
          rating_scale: q.rating_scale || 5,
          min_value: q.min_value,
          max_value: q.max_value,
          validation_rules: q.validation_rules || {},
          conditional_logic: q.conditional_logic || null,
        })),
      };

      const res = isEdit
        ? await updatePoll(editPollId!, payload)
        : await createPoll(payload);

      if (res.success) {
        Alert.alert(
          'Success',
          isEdit
            ? 'Poll updated successfully!'
            : publishStatus === 'draft'
              ? `${type.toUpperCase()} saved as draft!`
              : `${type.toUpperCase()} published successfully!`
        );
        onSaved();
        onClose();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save poll.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save poll.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.pageContainer, { paddingTop: insets.top }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* ═════════════════ TOP STICKY BAR (CreatePollPage.jsx parity) ═════════════════ */}
        <View style={styles.topStickyBar}>
          <View style={styles.topHeaderRow}>
            <TouchableOpacity style={styles.backIconBtn} onPress={onClose}>
              <ArrowLeft size={16} color="#475569" />
            </TouchableOpacity>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.headerHeading}>
                {isEdit ? 'Edit Form & Settings' : 'Create Poll, Form or Survey'}
              </Text>
              <View style={styles.badgesWrap}>
                <View style={styles.typePill}>
                  <Text style={styles.typePillText}>{type.toUpperCase()}</Text>
                </View>
                {responseMode === 'anonymous' ? (
                  <View style={styles.anonPill}>
                    <ShieldCheck size={11} color="#047857" />
                    <Text style={styles.anonPillText}>Zero-Knowledge Anonymous</Text>
                  </View>
                ) : (
                  <View style={styles.identPill}>
                    <IdCard size={11} color="#1D4ED8" />
                    <Text style={styles.identPillText}>Identified</Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          {/* Action Buttons: Discard, Save Draft, Publish Live */}
          <View style={styles.topActionsRow}>
            <TouchableOpacity style={styles.discardBtn} onPress={onClose}>
              <Text style={styles.discardBtnText}>Discard</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.saveDraftBtn}
              disabled={submitting}
              onPress={() => handleSubmit('draft')}
            >
              <Text style={styles.saveDraftBtnText}>Save Draft</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.publishBtn, submitting && { opacity: 0.6 }]}
              disabled={submitting}
              onPress={() => handleSubmit('published')}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Send size={13} color="#FFFFFF" />
                  <Text style={styles.publishBtnText}>
                    {isEdit ? 'Save Changes' : 'Publish Live'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* 4-Step Stepper Navigation Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.stepperRow}
          >
            <TouchableOpacity
              style={[styles.stepPill, activeTab === 'setup' && styles.stepPillActive]}
              onPress={() => setActiveTab('setup')}
            >
              <View
                style={[styles.stepNumCircle, activeTab === 'setup' && styles.stepNumCircleActive]}
              >
                <Text
                  style={[styles.stepNumText, activeTab === 'setup' && { color: '#FFFFFF' }]}
                >
                  1
                </Text>
              </View>
              <Text
                style={[styles.stepLabel, activeTab === 'setup' && styles.stepLabelActive]}
              >
                1. Setup &amp; Audience
              </Text>
              {Boolean(title.trim()) && <CheckCircle2 size={13} color="#10B981" />}
            </TouchableOpacity>

            <View style={styles.stepConnector} />

            <TouchableOpacity
              style={[styles.stepPill, activeTab === 'questions' && styles.stepPillActive]}
              onPress={() => setActiveTab('questions')}
            >
              <View
                style={[
                  styles.stepNumCircle,
                  activeTab === 'questions' && styles.stepNumCircleActive,
                ]}
              >
                <Text
                  style={[styles.stepNumText, activeTab === 'questions' && { color: '#FFFFFF' }]}
                >
                  2
                </Text>
              </View>
              <Text
                style={[styles.stepLabel, activeTab === 'questions' && styles.stepLabelActive]}
              >
                2. Questions &amp; Logic
              </Text>
              <View style={styles.stepCountBadge}>
                <Text style={styles.stepCountText}>{questions.length}</Text>
              </View>
            </TouchableOpacity>

            <View style={styles.stepConnector} />

            <TouchableOpacity
              style={[styles.stepPill, activeTab === 'privacy' && styles.stepPillActive]}
              onPress={() => setActiveTab('privacy')}
            >
              <View
                style={[styles.stepNumCircle, activeTab === 'privacy' && styles.stepNumCircleActive]}
              >
                <Text
                  style={[styles.stepNumText, activeTab === 'privacy' && { color: '#FFFFFF' }]}
                >
                  3
                </Text>
              </View>
              <Text
                style={[styles.stepLabel, activeTab === 'privacy' && styles.stepLabelActive]}
              >
                3. Privacy &amp; Governance
              </Text>
            </TouchableOpacity>

            <View style={styles.stepConnector} />

            <TouchableOpacity
              style={[
                styles.stepPreviewPill,
                activeTab === 'preview' && styles.stepPreviewPillActive,
              ]}
              onPress={() => setActiveTab('preview')}
            >
              <Eye size={13} color={activeTab === 'preview' ? '#FFFFFF' : '#0F766E'} />
              <Text
                style={[
                  styles.stepPreviewLabel,
                  activeTab === 'preview' && { color: '#FFFFFF' },
                ]}
              >
                4. Live Simulator &amp; Test
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {fetchingPoll ? (
          <View style={styles.loadingState}>
            <ActivityIndicator size="large" color="#0D9488" />
            <Text style={styles.loadingText}>Loading poll configuration...</Text>
          </View>
        ) : (
          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={[
              styles.bodyContent,
              { paddingBottom: Math.max(insets.bottom, 24) + 28 },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* ═════════════════ TAB 1: SETUP & AUDIENCE ═════════════════ */}
            {activeTab === 'setup' && (
              <View style={{ gap: 16 }}>
                {/* Format Structure Cards */}
                <View style={styles.sectionCard}>
                  <Text style={styles.kickerLabel}>FORM STRUCTURE &amp; FORMAT</Text>
                  <View style={{ gap: 10 }}>
                    {(
                      [
                        {
                          id: 'poll',
                          title: 'Quick Poll',
                          desc: '1-2 focused questions for rapid voting, team consensus, and real-time tallying.',
                          badge: 'Instant Engagement',
                          Icon: BarChart2,
                        },
                        {
                          id: 'survey',
                          title: 'Feedback Survey',
                          desc: 'Multi-question in-depth feedback with star ratings, Likert scales, and open remarks.',
                          badge: 'Deep Insights',
                          Icon: ClipboardList,
                        },
                        {
                          id: 'form',
                          title: 'Custom Form',
                          desc: 'Structured data intake with validations, date pickers, numbers, and conditional flows.',
                          badge: 'Structured Data',
                          Icon: ListChecks,
                        },
                      ] as const
                    ).map((item) => {
                      const active = type === item.id;
                      const IconComp = item.Icon;
                      return (
                        <TouchableOpacity
                          key={item.id}
                          style={[styles.formatCard, active && styles.formatCardActive]}
                          onPress={() => setType(item.id)}
                          activeOpacity={0.85}
                        >
                          <View style={styles.rowBetween}>
                            <View
                              style={[
                                styles.formatIconBox,
                                { backgroundColor: active ? '#0D9488' : '#F1F5F9' },
                              ]}
                            >
                              <IconComp size={16} color={active ? '#FFFFFF' : '#475569'} />
                            </View>
                            <View
                              style={[
                                styles.formatBadge,
                                { backgroundColor: active ? '#CCFBF1' : '#F1F5F9' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.formatBadgeText,
                                  { color: active ? '#115E59' : '#475569' },
                                ]}
                              >
                                {item.badge}
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.formatTitle}>{item.title}</Text>
                          <Text style={styles.formatDesc}>{item.desc}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Title, Category & Context */}
                <View style={styles.sectionCard}>
                  <View style={{ gap: 6 }}>
                    <Text style={styles.kickerLabel}>
                      TITLE <Text style={{ color: '#EF4444' }}>*</Text>
                    </Text>
                    <TextInput
                      style={styles.textInputBold}
                      value={title}
                      onChangeText={setTitle}
                      placeholder="e.g. Q4 Workplace Pulse & Hybrid Schedule Feedback"
                      placeholderTextColor="#94A3B8"
                    />
                  </View>

                  <View style={{ gap: 6 }}>
                    <Text style={styles.kickerLabel}>CATEGORY</Text>
                    <TouchableOpacity
                      style={styles.selectBox}
                      onPress={() => setOpenPicker(openPicker === 'cat' ? null : 'cat')}
                    >
                      <Text style={styles.selectBoxText}>
                        {CATEGORIES.find((c) => c.id === category)?.label || 'General Feedback'}
                      </Text>
                      <ChevronDown size={15} color="#64748B" />
                    </TouchableOpacity>
                    {openPicker === 'cat' && (
                      <View style={styles.dropdownMenu}>
                        {CATEGORIES.map((c) => (
                          <TouchableOpacity
                            key={c.id}
                            style={[
                              styles.dropdownOpt,
                              category === c.id && styles.dropdownOptSelected,
                            ]}
                            onPress={() => {
                              setCategory(c.id);
                              setOpenPicker(null);
                            }}
                          >
                            <Text style={styles.dropdownOptText}>{c.label}</Text>
                            {category === c.id && <Check size={14} color="#0D9488" />}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  <View style={{ gap: 6 }}>
                    <Text style={styles.kickerLabel}>
                      DESCRIPTION &amp; GUIDELINES (OPTIONAL)
                    </Text>
                    <TextInput
                      style={[styles.textInput, styles.textArea]}
                      multiline
                      value={description}
                      onChangeText={setDescription}
                      placeholder="Explain the background of this survey, how responses will drive workplace decisions, estimated completion time, and any instructions..."
                      placeholderTextColor="#94A3B8"
                    />
                  </View>
                </View>

                {/* Audience Targeting Card */}
                <View style={styles.sectionCard}>
                  <View style={{ gap: 2 }}>
                    <Text style={styles.kickerLabel}>AUDIENCE TARGETING</Text>
                    <Text style={styles.subHintText}>
                      Define who should receive this poll or survey across your organization
                    </Text>
                  </View>

                  <View style={styles.targetGrid}>
                    {(
                      [
                        {
                          id: 'company',
                          label: 'Entire Organization',
                          desc: 'All active company employees',
                          Icon: Building2,
                        },
                        {
                          id: 'department',
                          label: 'Departments',
                          desc: 'Selected departmental units',
                          Icon: GitFork,
                        },
                        {
                          id: 'team',
                          label: 'Teams / Roles',
                          desc: 'Specific teams & groups',
                          Icon: Users,
                        },
                        {
                          id: 'users',
                          label: 'Selected Individuals',
                          desc: 'Targeted single accounts',
                          Icon: UserCheck,
                        },
                      ] as const
                    ).map((tg) => {
                      const active = targetType === tg.id;
                      const TIcon = tg.Icon;
                      return (
                        <TouchableOpacity
                          key={tg.id}
                          style={[styles.targetTile, active && styles.targetTileActive]}
                          onPress={() => {
                            setTargetType(tg.id);
                            setTargetIds([]);
                            setTargetSearchTerm('');
                          }}
                        >
                          <TIcon size={18} color={active ? '#0D9488' : '#94A3B8'} />
                          <Text
                            style={[
                              styles.targetTileTitle,
                              active && { color: '#134E4A' },
                            ]}
                          >
                            {tg.label}
                          </Text>
                          <Text style={styles.targetTileDesc}>{tg.desc}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {targetType !== 'company' && (
                    <View style={styles.targetSelectPanel}>
                      <View style={styles.rowBetween}>
                        <View style={styles.rowGap}>
                          <Text style={styles.fieldBoldText}>
                            Selected{' '}
                            {targetType === 'department'
                              ? 'Departments'
                              : targetType === 'team'
                                ? 'Teams'
                                : 'Employees'}
                            :
                          </Text>
                          <View style={styles.chosenPill}>
                            <Text style={styles.chosenPillText}>{targetIds.length} chosen</Text>
                          </View>
                        </View>

                        <TouchableOpacity
                          style={styles.selectAllBtn}
                          onPress={handleSelectAllTargets}
                        >
                          <Text style={styles.selectAllBtnText}>Select All</Text>
                        </TouchableOpacity>
                      </View>

                      <View style={styles.searchTargetsBox}>
                        <Search size={13} color="#94A3B8" />
                        <TextInput
                          style={styles.searchTargetsInput}
                          value={targetSearchTerm}
                          onChangeText={setTargetSearchTerm}
                          placeholder="Search options..."
                          placeholderTextColor="#94A3B8"
                        />
                      </View>

                      <View style={styles.targetChipsBox}>
                        {activeAudienceList.length === 0 ? (
                          <Text style={styles.subHintText}>No options match your filter.</Text>
                        ) : (
                          activeAudienceList.map((item: any) => {
                            const selected = targetIds.includes(Number(item.id));
                            return (
                              <TouchableOpacity
                                key={item.id}
                                style={[
                                  styles.targetChip,
                                  selected && styles.targetChipActive,
                                ]}
                                onPress={() => handleToggleTargetId(Number(item.id))}
                              >
                                {selected ? (
                                  <Check size={11} color="#FFFFFF" />
                                ) : (
                                  <Plus size={11} color="#64748B" />
                                )}
                                <Text
                                  style={[
                                    styles.targetChipText,
                                    selected && { color: '#FFFFFF', fontWeight: '700' },
                                  ]}
                                >
                                  {item.name}
                                </Text>
                                {targetType !== 'users' && item.user_count !== undefined && (
                                  <Text
                                    style={[
                                      styles.targetChipMeta,
                                      selected && { color: '#CCFBF1' },
                                    ]}
                                  >
                                    ({item.user_count})
                                  </Text>
                                )}
                                {targetType === 'users' && Boolean(item.designation) && (
                                  <Text
                                    style={[
                                      styles.targetChipMeta,
                                      selected && { color: '#CCFBF1' },
                                    ]}
                                  >
                                    ({item.designation})
                                  </Text>
                                )}
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </View>
                    </View>
                  )}
                </View>

                {/* Schedule & Response Deadline Card */}
                <View style={styles.sectionCard}>
                  <View style={{ gap: 2 }}>
                    <Text style={styles.kickerLabel}>SCHEDULE &amp; RESPONSE DEADLINE</Text>
                    <Text style={styles.subHintText}>
                      Configure active launch timing and automatic closure criteria
                    </Text>
                  </View>

                  <View style={styles.scheduleSubCard}>
                    <View style={styles.rowBetween}>
                      <View style={styles.rowGap}>
                        <Hourglass size={14} color="#0D9488" />
                        <Text style={styles.fieldBoldText}>Start Date &amp; Time</Text>
                      </View>
                      {Boolean(startDate) && (
                        <TouchableOpacity onPress={() => setStartDate('')}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#0D9488' }}>
                            Clear
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <View style={styles.twoColRow}>
                      <View style={{ flex: 1 }}>
                        <DateTimePickerField
                          mode="date"
                          value={startDate}
                          onChange={setStartDate}
                          placeholder="Start Date"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <DateTimePickerField
                          mode="time"
                          value={startTime}
                          onChange={setStartTime}
                          placeholder="Start Time"
                        />
                      </View>
                    </View>
                    <Text style={styles.tinyHint}>
                      Leave empty to open immediately once published
                    </Text>
                  </View>

                  <View style={styles.scheduleSubCard}>
                    <TouchableOpacity
                      style={styles.rowBetween}
                      onPress={() => setHasExpiry((v) => !v)}
                    >
                      <View style={styles.rowGap}>
                        <Hourglass size={14} color="#F43F5E" />
                        <Text style={styles.fieldBoldText}>Set Response Deadline</Text>
                      </View>
                      <View style={[styles.checkboxBox, hasExpiry && styles.checkboxBoxTeal]}>
                        {hasExpiry && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                      </View>
                    </TouchableOpacity>

                    {hasExpiry ? (
                      <View style={styles.twoColRow}>
                        <View style={{ flex: 1 }}>
                          <DateTimePickerField
                            mode="date"
                            value={endDate}
                            onChange={setEndDate}
                            placeholder="End Date"
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <DateTimePickerField
                            mode="time"
                            value={endTime}
                            onChange={setEndTime}
                            placeholder="End Time"
                          />
                        </View>
                      </View>
                    ) : (
                      <Text style={styles.italicMuted}>
                        No deadline set. Submissions will remain open indefinitely until manually closed.
                      </Text>
                    )}
                    <Text style={styles.tinyHint}>
                      Once the deadline passes, submissions are automatically closed.
                    </Text>
                  </View>
                </View>

                {/* Step 1 Footer */}
                <View style={styles.stepFooter}>
                  <TouchableOpacity style={styles.footerCancelBtn} onPress={onClose}>
                    <Text style={styles.footerCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.footerTealBtn}
                    onPress={() => {
                      if (!title.trim()) {
                        Alert.alert('Required', 'Please enter a title before proceeding.');
                        return;
                      }
                      setActiveTab('questions');
                    }}
                  >
                    <Text style={styles.footerTealBtnText}>Continue to Questions</Text>
                    <ArrowRight size={13} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ═════════════════ TAB 2: QUESTIONS & LOGIC ═════════════════ */}
            {activeTab === 'questions' && (
              <View style={{ gap: 16 }}>
                {/* Header Card */}
                <View style={styles.sectionCard}>
                  <View style={styles.rowGap}>
                    <Text style={styles.qHeaderTitle}>
                      Form Questions &amp; Interactive Inputs
                    </Text>
                    <View style={styles.chosenPill}>
                      <Text style={styles.chosenPillText}>
                        {questions.length} question{questions.length !== 1 ? 's' : ''}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.subHintText}>
                    Reorder, configure 10 input types, set required constraints, and wire conditional branching
                  </Text>
                  <TouchableOpacity style={styles.addNewQBtn} onPress={handleAddQuestion}>
                    <Plus size={14} color="#FFFFFF" />
                    <Text style={styles.footerTealBtnText}>Add New Question</Text>
                  </TouchableOpacity>
                </View>

                {/* Question Builder Cards */}
                {questions.map((q, qIdx) => (
                  <View key={String(q.id || qIdx)} style={styles.questionBuilderCard}>
                    {/* Question Top Row */}
                    <View style={styles.qCardTopBar}>
                      <View style={styles.rowGap}>
                        <View style={styles.qNumBadge}>
                          <Text style={styles.qNumText}>{qIdx + 1}</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.qTypeSelect}
                          onPress={() =>
                            setOpenPicker(openPicker === `qtype-${qIdx}` ? null : `qtype-${qIdx}`)
                          }
                        >
                          <Text style={styles.qTypeSelectText} numberOfLines={1}>
                            {QUESTION_TYPES.find((qt) => qt.id === q.question_type)?.label ||
                              'Single Choice'}
                          </Text>
                          <ChevronDown size={13} color="#475569" />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.rowGap}>
                        <TouchableOpacity
                          style={[styles.reqPill, q.is_required && styles.reqPillActive]}
                          onPress={() =>
                            handleUpdateQuestion(qIdx, { is_required: !q.is_required })
                          }
                        >
                          <View
                            style={[
                              styles.checkboxSquareSm,
                              q.is_required && styles.checkboxBoxTeal,
                            ]}
                          >
                            {q.is_required && <Check size={9} color="#FFFFFF" strokeWidth={3} />}
                          </View>
                          <Text style={styles.reqPillText}>Required</Text>
                        </TouchableOpacity>

                        <View style={styles.reorderGroup}>
                          <TouchableOpacity
                            style={styles.reorderBtn}
                            disabled={qIdx === 0}
                            onPress={() => handleMoveQuestion(qIdx, -1)}
                          >
                            <ChevronUp size={13} color={qIdx === 0 ? '#CBD5E1' : '#475569'} />
                          </TouchableOpacity>
                          <View style={styles.reorderDivider} />
                          <TouchableOpacity
                            style={styles.reorderBtn}
                            disabled={qIdx === questions.length - 1}
                            onPress={() => handleMoveQuestion(qIdx, 1)}
                          >
                            <ChevronDown
                              size={13}
                              color={qIdx === questions.length - 1 ? '#CBD5E1' : '#475569'}
                            />
                          </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                          style={styles.qIconAction}
                          onPress={() => handleDuplicateQuestion(qIdx)}
                        >
                          <Copy size={14} color="#0D9488" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.qIconAction}
                          onPress={() => handleRemoveQuestion(qIdx)}
                        >
                          <Trash2 size={14} color="#F43F5E" />
                        </TouchableOpacity>
                      </View>
                    </View>

                    {openPicker === `qtype-${qIdx}` && (
                      <View style={styles.dropdownMenu}>
                        {QUESTION_TYPES.map((qt) => (
                          <TouchableOpacity
                            key={qt.id}
                            style={[
                              styles.dropdownOpt,
                              q.question_type === qt.id && styles.dropdownOptSelected,
                            ]}
                            onPress={() => {
                              handleUpdateQuestion(qIdx, { question_type: qt.id });
                              setOpenPicker(null);
                            }}
                          >
                            <Text style={styles.dropdownOptText}>{qt.label}</Text>
                            {q.question_type === qt.id && <Check size={14} color="#0D9488" />}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {/* Question Text & Subtitle */}
                    <View style={{ gap: 8 }}>
                      <TextInput
                        style={styles.textInputBold}
                        value={q.question_text}
                        onChangeText={(txt) =>
                          handleUpdateQuestion(qIdx, { question_text: txt })
                        }
                        placeholder={
                          q.question_type === 'rating'
                            ? 'e.g. How satisfied are you with our hybrid working setup?'
                            : q.question_type === 'likert_scale'
                              ? 'e.g. I feel empowered to make autonomous decisions in my role.'
                              : 'e.g. What is your primary office location?'
                        }
                        placeholderTextColor="#94A3B8"
                      />
                      <TextInput
                        style={styles.subtitleInput}
                        value={q.description || ''}
                        onChangeText={(txt) => handleUpdateQuestion(qIdx, { description: txt })}
                        placeholder="Optional subtitle / instructional hint shown beneath question..."
                        placeholderTextColor="#94A3B8"
                      />
                    </View>

                    {/* Type-Specific Config */}
                    {['single_choice', 'multiple_choice', 'dropdown'].includes(
                      q.question_type
                    ) && (
                      <View style={styles.qConfigBox}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.kickerSmall}>ANSWER CHOICES:</Text>
                          <Text style={styles.tinyHint}>Min 2 choices required</Text>
                        </View>
                        {(q.options || []).map((opt, optIdx) => (
                          <View key={optIdx} style={styles.choiceRow}>
                            <View
                              style={
                                q.question_type === 'multiple_choice'
                                  ? styles.choiceSquareMarker
                                  : styles.choiceCircleMarker
                              }
                            />
                            <TextInput
                              style={[styles.textInput, { flex: 1, paddingVertical: 7 }]}
                              value={opt}
                              onChangeText={(val) => handleUpdateOption(qIdx, optIdx, val)}
                              placeholder={`Choice ${optIdx + 1}`}
                              placeholderTextColor="#94A3B8"
                            />
                            <TouchableOpacity
                              style={{ padding: 6 }}
                              onPress={() => handleRemoveOption(qIdx, optIdx)}
                            >
                              <X size={14} color="#94A3B8" />
                            </TouchableOpacity>
                          </View>
                        ))}
                        <TouchableOpacity
                          style={styles.addChoiceLink}
                          onPress={() => handleAddOption(qIdx)}
                        >
                          <Plus size={12} color="#0D9488" />
                          <Text style={styles.addChoiceText}>Add Another Choice</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {q.question_type === 'rating' && (
                      <View style={styles.qConfigBox}>
                        <Text style={styles.fieldBoldText}>Rating Scale Maximum:</Text>
                        <View style={styles.twoColRow}>
                          {[5, 10].map((sc) => {
                            const active = (q.rating_scale || 5) === sc;
                            return (
                              <TouchableOpacity
                                key={sc}
                                style={[
                                  styles.scaleBtn,
                                  active && styles.scaleBtnActive,
                                ]}
                                onPress={() => handleUpdateQuestion(qIdx, { rating_scale: sc })}
                              >
                                <Star
                                  size={13}
                                  color={active ? '#78350F' : '#F59E0B'}
                                  fill="#F59E0B"
                                />
                                <Text
                                  style={[
                                    styles.scaleBtnText,
                                    active && { color: '#451A03' },
                                  ]}
                                >
                                  {sc} Stars
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    )}

                    {q.question_type === 'likert_scale' && (
                      <View style={styles.hintBanner}>
                        <Sliders size={14} color="#0D9488" />
                        <Text style={[styles.subHintText, { flex: 1 }]}>
                          Standard 5-point Likert scale will be rendered: Strongly Disagree (1) to Strongly Agree (5).
                        </Text>
                      </View>
                    )}

                    {q.question_type === 'yes_no' && (
                      <View style={styles.hintBanner}>
                        <ThumbsUp size={14} color="#0D9488" />
                        <Text style={[styles.subHintText, { flex: 1 }]}>
                          Two-option boolean binary prompt: Yes or No buttons with thumbs icons.
                        </Text>
                      </View>
                    )}

                    {q.question_type === 'number' && (
                      <View style={[styles.qConfigBox, styles.twoColRow]}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={styles.kickerSmall}>MINIMUM VALUE</Text>
                          <TextInput
                            style={styles.textInput}
                            keyboardType="numeric"
                            value={
                              q.min_value !== null && q.min_value !== undefined
                                ? String(q.min_value)
                                : ''
                            }
                            onChangeText={(v) =>
                              handleUpdateQuestion(qIdx, {
                                min_value: v.trim() === '' ? null : Number(v),
                              })
                            }
                            placeholder="e.g. 0"
                            placeholderTextColor="#94A3B8"
                          />
                        </View>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={styles.kickerSmall}>MAXIMUM VALUE</Text>
                          <TextInput
                            style={styles.textInput}
                            keyboardType="numeric"
                            value={
                              q.max_value !== null && q.max_value !== undefined
                                ? String(q.max_value)
                                : ''
                            }
                            onChangeText={(v) =>
                              handleUpdateQuestion(qIdx, {
                                max_value: v.trim() === '' ? null : Number(v),
                              })
                            }
                            placeholder="e.g. 100"
                            placeholderTextColor="#94A3B8"
                          />
                        </View>
                      </View>
                    )}

                    {/* Conditional Branching Logic */}
                    <View style={styles.logicDivider}>
                      <View style={styles.rowBetween}>
                        <View style={styles.rowGap}>
                          <GitBranch size={13} color="#7C3AED" />
                          <Text style={styles.fieldBoldText}>Conditional Branching Logic</Text>
                          {Boolean(q.conditional_logic) && (
                            <View style={styles.logicBadge}>
                              <Text style={styles.logicBadgeText}>Active Rule</Text>
                            </View>
                          )}
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            if (q.conditional_logic) {
                              handleUpdateQuestion(qIdx, { conditional_logic: null });
                            } else {
                              const parent = questions.slice(0, qIdx)[0];
                              handleUpdateQuestion(qIdx, {
                                conditional_logic: {
                                  depends_on_question_id: parent?.id || '',
                                  operator: 'equals',
                                  value: '',
                                },
                              });
                            }
                          }}
                        >
                          <Text style={styles.logicLink}>
                            {q.conditional_logic ? 'Remove Rule' : '+ Add Show/Hide Rule'}
                          </Text>
                        </TouchableOpacity>
                      </View>

                      {Boolean(q.conditional_logic) && (
                        <View style={styles.logicBox}>
                          <Text style={styles.logicTitle}>Show this question ONLY IF</Text>

                          <TouchableOpacity
                            style={styles.logicSelect}
                            onPress={() =>
                              setOpenPicker(
                                openPicker === `logq-${qIdx}` ? null : `logq-${qIdx}`
                              )
                            }
                          >
                            <Text style={styles.selectBoxText} numberOfLines={1}>
                              {(() => {
                                const pIdx = questions
                                  .slice(0, qIdx)
                                  .findIndex(
                                    (pq) =>
                                      String(pq.id) ===
                                      String(q.conditional_logic?.depends_on_question_id)
                                  );
                                if (pIdx === -1) return 'Select Question...';
                                const pq = questions[pIdx];
                                return `Q${pIdx + 1}: ${pq.question_text ? pq.question_text.slice(0, 32) : 'Untitled'}`;
                              })()}
                            </Text>
                            <ChevronDown size={13} color="#64748B" />
                          </TouchableOpacity>

                          {openPicker === `logq-${qIdx}` && (
                            <View style={styles.dropdownMenu}>
                              {questions.slice(0, qIdx).map((pq, pIdx) => (
                                <TouchableOpacity
                                  key={String(pq.id)}
                                  style={styles.dropdownOpt}
                                  onPress={() => {
                                    handleUpdateQuestion(qIdx, {
                                      conditional_logic: {
                                        ...q.conditional_logic,
                                        depends_on_question_id: pq.id,
                                      },
                                    });
                                    setOpenPicker(null);
                                  }}
                                >
                                  <Text style={styles.dropdownOptText}>
                                    Q{pIdx + 1}: {pq.question_text || 'Untitled'}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}

                          <View style={styles.twoColRow}>
                            <TouchableOpacity
                              style={[styles.logicSelect, { flex: 1 }]}
                              onPress={() =>
                                setOpenPicker(
                                  openPicker === `logop-${qIdx}` ? null : `logop-${qIdx}`
                                )
                              }
                            >
                              <Text style={styles.selectBoxText}>
                                {q.conditional_logic?.operator === 'not_equals'
                                  ? 'does not equal'
                                  : q.conditional_logic?.operator === 'contains'
                                    ? 'contains'
                                    : 'equals'}
                              </Text>
                              <ChevronDown size={13} color="#64748B" />
                            </TouchableOpacity>
                            <TextInput
                              style={[styles.logicSelect, { flex: 1.3, paddingVertical: 6 }]}
                              value={q.conditional_logic?.value || ''}
                              onChangeText={(txt) =>
                                handleUpdateQuestion(qIdx, {
                                  conditional_logic: {
                                    ...q.conditional_logic,
                                    value: txt,
                                  },
                                })
                              }
                              placeholder="Target Value / Choice"
                              placeholderTextColor="#94A3B8"
                            />
                          </View>

                          {openPicker === `logop-${qIdx}` && (
                            <View style={styles.dropdownMenu}>
                              {[
                                { value: 'equals', label: 'equals' },
                                { value: 'not_equals', label: 'does not equal' },
                                { value: 'contains', label: 'contains' },
                              ].map((op) => (
                                <TouchableOpacity
                                  key={op.value}
                                  style={styles.dropdownOpt}
                                  onPress={() => {
                                    handleUpdateQuestion(qIdx, {
                                      conditional_logic: {
                                        ...q.conditional_logic,
                                        operator: op.value,
                                      },
                                    });
                                    setOpenPicker(null);
                                  }}
                                >
                                  <Text style={styles.dropdownOptText}>{op.label}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  </View>
                ))}

                {/* Floating Add Another Question Trigger */}
                <TouchableOpacity style={styles.dashedAddQBtn} onPress={handleAddQuestion}>
                  <Plus size={14} color="#115E59" />
                  <Text style={styles.dashedAddQText}>
                    Add Another Question ({questions.length + 1})
                  </Text>
                </TouchableOpacity>

                {/* Step 2 Footer */}
                <View style={styles.stepFooter}>
                  <TouchableOpacity
                    style={styles.footerCancelBtn}
                    onPress={() => setActiveTab('setup')}
                  >
                    <ArrowLeft size={13} color="#475569" />
                    <Text style={styles.footerCancelText}>Back to Setup</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.footerTealBtn}
                    onPress={() => setActiveTab('privacy')}
                  >
                    <Text style={styles.footerTealBtnText}>Continue to Privacy &amp; Limits</Text>
                    <ArrowRight size={13} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ═════════════════ TAB 3: PRIVACY & GOVERNANCE ═════════════════ */}
            {activeTab === 'privacy' && (
              <View style={{ gap: 16 }}>
                {/* Anonymity Mode Cards */}
                <View style={styles.sectionCard}>
                  <View style={{ gap: 2 }}>
                    <Text style={styles.kickerLabel}>
                      RESPONSE ANONYMITY MODE <Text style={{ color: '#EF4444' }}>*</Text>
                    </Text>
                    <Text style={styles.subHintText}>
                      Set whether employee identities are linked or cryptographically decoupled from survey answers
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.privacyModeCard,
                      responseMode === 'anonymous' && styles.privacyAnonActive,
                    ]}
                    onPress={() => setResponseMode('anonymous')}
                    activeOpacity={0.85}
                  >
                    <View style={styles.anonIconSquare}>
                      <ShieldCheck size={20} color="#047857" />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.badgesWrap}>
                        <Text style={styles.privacyCardTitle}>Zero-Knowledge Anonymous</Text>
                        <View style={styles.gdprBadge}>
                          <Text style={styles.gdprBadgeText}>GDPR Compliant</Text>
                        </View>
                      </View>
                      <Text style={styles.privacyCardDesc}>
                        User names, user IDs, and emails are never written or joined to poll answers. Duplicate voting is blocked cleanly without storing identity links.
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.privacyModeCard,
                      responseMode === 'identified' && styles.privacyIdentActive,
                    ]}
                    onPress={() => setResponseMode('identified')}
                    activeOpacity={0.85}
                  >
                    <View style={styles.identIconSquare}>
                      <IdCard size={20} color="#1D4ED8" />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.badgesWrap}>
                        <Text style={styles.privacyCardTitle}>Identified Mode</Text>
                        <View style={styles.acctBadge}>
                          <Text style={styles.acctBadgeText}>Account Linked</Text>
                        </View>
                      </View>
                      <Text style={styles.privacyCardDesc}>
                        Submissions are linked to the user's account name, email, and department. Ideal for formal sign-offs, training certifications, and requests.
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={{ gap: 6, marginTop: 4 }}>
                    <Text style={styles.kickerLabel}>
                      CUSTOM PRIVACY DISCLOSURE MESSAGE (SHOWN ON RESPONDENT VIEW)
                    </Text>
                    <TextInput
                      style={styles.textInput}
                      value={anonymityNotice}
                      onChangeText={setAnonymityNotice}
                      placeholder={
                        responseMode === 'anonymous'
                          ? 'Your responses are 100% confidential. No identifying information is stored.'
                          : 'Your name, department and submission timestamp will be recorded.'
                      }
                      placeholderTextColor="#94A3B8"
                    />
                  </View>
                </View>

                {/* Participation & Volume Limits */}
                <View style={styles.sectionCard}>
                  <View style={{ gap: 2 }}>
                    <Text style={styles.kickerLabel}>PARTICIPATION &amp; VOLUME LIMITS</Text>
                    <Text style={styles.subHintText}>
                      Prevent ballot stuffing and limit submission volume
                    </Text>
                  </View>

                  <View style={styles.scheduleSubCard}>
                    <Text style={styles.kickerSmall}>PER-EMPLOYEE SUBMISSIONS</Text>
                    <TouchableOpacity
                      style={styles.selectBox}
                      onPress={() => setOpenPicker(openPicker === 'perUser' ? null : 'perUser')}
                    >
                      <Text style={styles.selectBoxText}>
                        {maxResponsesPerUser === 0
                          ? 'Unlimited submissions'
                          : '1 (Single submission only)'}
                      </Text>
                      <ChevronDown size={14} color="#64748B" />
                    </TouchableOpacity>
                    {openPicker === 'perUser' && (
                      <View style={styles.dropdownMenu}>
                        {[
                          { v: 1, label: '1 (Single submission only)' },
                          { v: 0, label: 'Unlimited submissions' },
                        ].map((opt) => (
                          <TouchableOpacity
                            key={opt.v}
                            style={styles.dropdownOpt}
                            onPress={() => {
                              setMaxResponsesPerUser(opt.v);
                              setIsResponseLimitEnabled(opt.v === 1);
                              setOpenPicker(null);
                            }}
                          >
                            <Text style={styles.dropdownOptText}>{opt.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>

                  <View style={styles.scheduleSubCard}>
                    <TouchableOpacity
                      style={styles.rowBetween}
                      onPress={() => setHasTotalCap((v) => !v)}
                    >
                      <Text style={styles.kickerSmall}>TOTAL RESPONSE CAP</Text>
                      <View style={[styles.checkboxBox, hasTotalCap && styles.checkboxBoxTeal]}>
                        {hasTotalCap && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                      </View>
                    </TouchableOpacity>
                    {hasTotalCap ? (
                      <View style={styles.rowBetween}>
                        <Text style={styles.subHintText}>Stop accepting responses after:</Text>
                        <View style={styles.rowGap}>
                          <TextInput
                            style={[styles.textInput, { width: 72, textAlign: 'center' }]}
                            keyboardType="number-pad"
                            value={maxTotalResponses}
                            onChangeText={setMaxTotalResponses}
                          />
                          <Text style={styles.tinyHint}>responses</Text>
                        </View>
                      </View>
                    ) : (
                      <Text style={styles.italicMuted}>
                        No total cap set. Will accept all responses until closed.
                      </Text>
                    )}
                  </View>
                </View>

                {/* Results Visibility, Comments & Retention Policy */}
                <View style={styles.sectionCard}>
                  <View style={{ gap: 2 }}>
                    <Text style={styles.kickerLabel}>
                      RESULTS VISIBILITY, COMMENTS &amp; RETENTION POLICY
                    </Text>
                    <Text style={styles.subHintText}>
                      Configure who sees aggregate charts, feedback comments, and data retention
                    </Text>
                  </View>

                  <View style={styles.scheduleSubCard}>
                    <Text style={styles.fieldBoldText}>Results Visibility:</Text>
                    <TouchableOpacity
                      style={styles.selectBox}
                      onPress={() => setOpenPicker(openPicker === 'vis' ? null : 'vis')}
                    >
                      <Text style={styles.selectBoxText}>
                        {RESULTS_VISIBILITY_OPTIONS.find((r) => r.id === resultsVisibility)
                          ?.label || 'Respondents after voting'}
                      </Text>
                      <ChevronDown size={14} color="#64748B" />
                    </TouchableOpacity>
                    {openPicker === 'vis' && (
                      <View style={styles.dropdownMenu}>
                        {RESULTS_VISIBILITY_OPTIONS.map((opt) => (
                          <TouchableOpacity
                            key={opt.id}
                            style={styles.dropdownOpt}
                            onPress={() => {
                              setResultsVisibility(opt.id);
                              setOpenPicker(null);
                            }}
                          >
                            <Text style={styles.dropdownOptText}>{opt.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.toggleRowBorder}
                      onPress={() => setAllowComments((v) => !v)}
                    >
                      <Text style={styles.fieldBoldText}>Allow Respondent Discussion</Text>
                      <View style={[styles.checkboxBox, allowComments && styles.checkboxBoxTeal]}>
                        {allowComments && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                      </View>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.scheduleSubCard}>
                    <Text style={styles.fieldBoldText}>Data Retention Policy:</Text>
                    <TouchableOpacity
                      style={styles.selectBox}
                      onPress={() => setOpenPicker(openPicker === 'ret' ? null : 'ret')}
                    >
                      <Text style={styles.selectBoxText}>
                        {RETENTION_OPTIONS.find((r) => r.id === retentionPolicy)?.label ||
                          'Indefinite (Keep forever)'}
                      </Text>
                      <ChevronDown size={14} color="#64748B" />
                    </TouchableOpacity>
                    {openPicker === 'ret' && (
                      <View style={styles.dropdownMenu}>
                        {RETENTION_OPTIONS.map((opt) => (
                          <TouchableOpacity
                            key={opt.id}
                            style={styles.dropdownOpt}
                            onPress={() => {
                              setRetentionPolicy(opt.id);
                              setOpenPicker(null);
                            }}
                          >
                            <Text style={styles.dropdownOptText}>{opt.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.toggleRowBorder}
                      onPress={() => setIsPinned((v) => !v)}
                    >
                      <Text style={styles.fieldBoldText}>Pin to Top of Hub</Text>
                      <View style={[styles.checkboxBox, isPinned && styles.checkboxBoxAmber]}>
                        {isPinned && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                      </View>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Step 3 Footer */}
                <View style={styles.stepFooter}>
                  <TouchableOpacity
                    style={styles.footerCancelBtn}
                    onPress={() => setActiveTab('questions')}
                  >
                    <ArrowLeft size={13} color="#475569" />
                    <Text style={styles.footerCancelText}>Back to Questions</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.footerTealBtn}
                    onPress={() => setActiveTab('preview')}
                  >
                    <Text style={styles.footerTealBtnText}>Proceed to Preview Simulator</Text>
                    <Eye size={13} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ═════════════════ TAB 4: LIVE SIMULATOR & TEST ═════════════════ */}
            {activeTab === 'preview' && (
              <View style={{ gap: 16 }}>
                {/* Teal Simulator Banner */}
                <View style={styles.simBanner}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                    <Sparkles size={17} color="#0D9488" />
                    <Text style={styles.simBannerText}>
                      Live Interactive Simulator: Test your form branching logic and verify how respondents will interact with this form.
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.resetSimBtn}
                    onPress={() => setPreviewAnswers({})}
                  >
                    <Text style={styles.resetSimBtnText}>Reset Test Answers</Text>
                  </TouchableOpacity>
                </View>

                {/* Simulated Respondent Form Container */}
                <View style={styles.simCard}>
                  <View style={styles.simHeaderBorder}>
                    <View style={styles.badgesWrap}>
                      <View style={styles.typePill}>
                        <Text style={styles.typePillText}>{type.toUpperCase()}</Text>
                      </View>
                      {responseMode === 'anonymous' ? (
                        <View style={styles.anonPill}>
                          <ShieldCheck size={11} color="#047857" />
                          <Text style={styles.anonPillText}>ANONYMOUS RESPONSE</Text>
                        </View>
                      ) : (
                        <View style={styles.identPill}>
                          <IdCard size={11} color="#1D4ED8" />
                          <Text style={styles.identPillText}>IDENTIFIED RESPONSE</Text>
                        </View>
                      )}
                    </View>

                    <Text style={styles.simTitle}>{title || 'Untitled Poll / Survey'}</Text>
                    {Boolean(description) && <Text style={styles.simDesc}>{description}</Text>}

                    <View
                      style={[
                        styles.simPrivacyNotice,
                        responseMode === 'anonymous' ? styles.simNoticeAnon : styles.simNoticeIdent,
                      ]}
                    >
                      <ShieldCheck
                        size={16}
                        color={responseMode === 'anonymous' ? '#059669' : '#2563EB'}
                      />
                      <Text
                        style={[
                          styles.simPrivacyText,
                          { color: responseMode === 'anonymous' ? '#065F46' : '#1E40AF' },
                        ]}
                      >
                        {anonymityNotice ||
                          (responseMode === 'anonymous'
                            ? 'Your responses are strictly anonymous. Names and emails will not be accessible to survey organizers.'
                            : 'Your name, department, and submission timestamp will be recorded with this response.')}
                      </Text>
                    </View>
                  </View>

                  {/* Render Visible Questions in Simulator */}
                  {questions.map((q, qIdx) => {
                    if (!isQuestionVisibleInPreview(q, previewAnswers)) return null;
                    const qKey = String(q.id);
                    const val = previewAnswers[qKey];

                    return (
                      <View key={qKey} style={styles.simQuestionCard}>
                        <Text style={styles.simQTitle}>
                          {qIdx + 1}. {q.question_text || 'Untitled Question'}{' '}
                          {q.is_required && <Text style={{ color: '#EF4444' }}>*</Text>}
                        </Text>
                        {Boolean(q.description) && (
                          <Text style={styles.subHintText}>{q.description}</Text>
                        )}

                        {/* Single Choice */}
                        {q.question_type === 'single_choice' && (
                          <View style={{ gap: 7 }}>
                            {(q.options || []).map((opt, oi) => {
                              const sel = val === opt;
                              return (
                                <TouchableOpacity
                                  key={oi}
                                  style={[styles.simOptionRow, sel && styles.simOptionRowActive]}
                                  onPress={() =>
                                    setPreviewAnswers((p) => ({ ...p, [qKey]: opt }))
                                  }
                                >
                                  <View
                                    style={[
                                      styles.simRadioOuter,
                                      sel && { borderColor: '#0D9488' },
                                    ]}
                                  >
                                    {sel && <View style={styles.simRadioInner} />}
                                  </View>
                                  <Text
                                    style={[
                                      styles.simOptionText,
                                      sel && { color: '#134E4A', fontWeight: '700' },
                                    ]}
                                  >
                                    {opt}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Multiple Choice */}
                        {q.question_type === 'multiple_choice' && (
                          <View style={{ gap: 7 }}>
                            {(q.options || []).map((opt, oi) => {
                              const arr: string[] = Array.isArray(val) ? val : [];
                              const checked = arr.includes(opt);
                              return (
                                <TouchableOpacity
                                  key={oi}
                                  style={[
                                    styles.simOptionRow,
                                    checked && styles.simOptionRowActive,
                                  ]}
                                  onPress={() =>
                                    setPreviewAnswers((p) => {
                                      const cur: string[] = Array.isArray(p[qKey]) ? p[qKey] : [];
                                      return {
                                        ...p,
                                        [qKey]: cur.includes(opt)
                                          ? cur.filter((x) => x !== opt)
                                          : [...cur, opt],
                                      };
                                    })
                                  }
                                >
                                  <View
                                    style={[
                                      styles.checkboxSquareSm,
                                      checked && styles.checkboxBoxTeal,
                                    ]}
                                  >
                                    {checked && <Check size={9} color="#FFFFFF" strokeWidth={3} />}
                                  </View>
                                  <Text
                                    style={[
                                      styles.simOptionText,
                                      checked && { color: '#134E4A', fontWeight: '700' },
                                    ]}
                                  >
                                    {opt}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Star Rating */}
                        {q.question_type === 'rating' && (
                          <View style={styles.badgesWrap}>
                            {Array.from(
                              { length: Number(q.rating_scale) || 5 },
                              (_, i) => i + 1
                            ).map((st) => {
                              const on = Number(val || 0) >= st;
                              return (
                                <TouchableOpacity
                                  key={st}
                                  style={[styles.simStarBtn, on && styles.simStarBtnActive]}
                                  onPress={() =>
                                    setPreviewAnswers((p) => ({ ...p, [qKey]: st }))
                                  }
                                >
                                  <Star
                                    size={16}
                                    color={on ? '#FFFFFF' : '#94A3B8'}
                                    fill={on ? '#FFFFFF' : 'transparent'}
                                  />
                                </TouchableOpacity>
                              );
                            })}
                            {Boolean(val) && (
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#B45309' }}>
                                {val} / {q.rating_scale || 5} Stars
                              </Text>
                            )}
                          </View>
                        )}

                        {/* Likert Scale */}
                        {q.question_type === 'likert_scale' && (
                          <View style={{ flexDirection: 'row', gap: 5 }}>
                            {LIKERT_LABELS.map((lbl, idx) => {
                              const score = idx + 1;
                              const on = Number(val) === score;
                              return (
                                <TouchableOpacity
                                  key={score}
                                  style={[styles.simLikertBtn, on && styles.simLikertBtnActive]}
                                  onPress={() =>
                                    setPreviewAnswers((p) => ({ ...p, [qKey]: score }))
                                  }
                                >
                                  <Text
                                    style={[
                                      styles.simLikertScore,
                                      on && { color: '#FFFFFF' },
                                    ]}
                                  >
                                    {score}
                                  </Text>
                                  <Text
                                    style={[styles.simLikertLbl, on && { color: '#FFFFFF' }]}
                                    numberOfLines={2}
                                  >
                                    {lbl}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Short Text */}
                        {q.question_type === 'short_text' && (
                          <TextInput
                            style={styles.textInput}
                            value={val || ''}
                            onChangeText={(txt) => setPreviewAnswers((p) => ({ ...p, [qKey]: txt }))}
                            placeholder="Type short response..."
                            placeholderTextColor="#94A3B8"
                          />
                        )}

                        {/* Long Text */}
                        {q.question_type === 'long_text' && (
                          <TextInput
                            style={[styles.textInput, styles.textArea]}
                            multiline
                            value={val || ''}
                            onChangeText={(txt) => setPreviewAnswers((p) => ({ ...p, [qKey]: txt }))}
                            placeholder="Write detailed remarks or comments..."
                            placeholderTextColor="#94A3B8"
                          />
                        )}

                        {/* Dropdown */}
                        {q.question_type === 'dropdown' && (
                          <View>
                            <TouchableOpacity
                              style={styles.selectBox}
                              onPress={() =>
                                setOpenPicker(openPicker === `sim-${qKey}` ? null : `sim-${qKey}`)
                              }
                            >
                              <Text style={styles.selectBoxText}>{val || 'Select option...'}</Text>
                              <ChevronDown size={14} color="#64748B" />
                            </TouchableOpacity>
                            {openPicker === `sim-${qKey}` && (
                              <View style={styles.dropdownMenu}>
                                {(q.options || []).map((opt, oi) => (
                                  <TouchableOpacity
                                    key={oi}
                                    style={styles.dropdownOpt}
                                    onPress={() => {
                                      setPreviewAnswers((p) => ({ ...p, [qKey]: opt }));
                                      setOpenPicker(null);
                                    }}
                                  >
                                    <Text style={styles.dropdownOptText}>{opt}</Text>
                                  </TouchableOpacity>
                                ))}
                              </View>
                            )}
                          </View>
                        )}

                        {/* Yes / No */}
                        {q.question_type === 'yes_no' && (
                          <View style={styles.twoColRow}>
                            {(['Yes', 'No'] as const).map((yn) => {
                              const on = val === yn;
                              return (
                                <TouchableOpacity
                                  key={yn}
                                  style={[styles.simYesNoBtn, on && styles.simLikertBtnActive]}
                                  onPress={() =>
                                    setPreviewAnswers((p) => ({ ...p, [qKey]: yn }))
                                  }
                                >
                                  {yn === 'Yes' ? (
                                    <ThumbsUp size={14} color={on ? '#FFFFFF' : '#475569'} />
                                  ) : (
                                    <ThumbsDown size={14} color={on ? '#FFFFFF' : '#475569'} />
                                  )}
                                  <Text
                                    style={[
                                      styles.simOptionText,
                                      { fontWeight: '700' },
                                      on && { color: '#FFFFFF' },
                                    ]}
                                  >
                                    {yn}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Number */}
                        {q.question_type === 'number' && (
                          <TextInput
                            style={styles.textInput}
                            keyboardType="numeric"
                            value={val !== undefined && val !== null ? String(val) : ''}
                            onChangeText={(txt) => setPreviewAnswers((p) => ({ ...p, [qKey]: txt }))}
                            placeholder="Enter numeric response..."
                            placeholderTextColor="#94A3B8"
                          />
                        )}

                        {/* Date */}
                        {q.question_type === 'date' && (
                          <DateTimePickerField
                            mode="date"
                            value={val || ''}
                            onChange={(dStr) => setPreviewAnswers((p) => ({ ...p, [qKey]: dStr }))}
                            placeholder="YYYY-MM-DD"
                          />
                        )}
                      </View>
                    );
                  })}

                  <View style={styles.simSubmitBar}>
                    <Text style={styles.tinyHint}>Simulated view — test answering above</Text>
                    <TouchableOpacity
                      style={styles.footerTealBtn}
                      onPress={() =>
                        Alert.alert(
                          'Simulator Validated',
                          'This is a live simulator preview! Form logic validated.'
                        )
                      }
                    >
                      <Text style={styles.footerTealBtnText}>Submit Feedback (Test)</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Step 4 Footer */}
                <View style={styles.stepFooter}>
                  <TouchableOpacity
                    style={styles.footerCancelBtn}
                    onPress={() => setActiveTab('privacy')}
                  >
                    <ArrowLeft size={13} color="#475569" />
                    <Text style={styles.footerCancelText}>Back to Privacy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.publishBtn}
                    disabled={submitting}
                    onPress={() => handleSubmit('published')}
                  >
                    <Send size={13} color="#FFFFFF" />
                    <Text style={styles.publishBtnText}>
                      {submitting ? 'Publishing...' : isEdit ? 'Save Changes' : 'Publish Live Now'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  pageContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topStickyBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 10,
  },
  topHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  backIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  badgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  typePill: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
  },
  typePillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0F766E',
  },
  anonPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
  },
  anonPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
  },
  identPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
  },
  identPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  discardBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  discardBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  saveDraftBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  saveDraftBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  publishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#0D9488',
  },
  publishBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'transparent',
  },
  stepPillActive: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
  },
  stepNumCircle: {
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumCircleActive: {
    backgroundColor: '#0D9488',
  },
  stepNumText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#475569',
  },
  stepLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  stepLabelActive: {
    color: '#115E59',
  },
  stepCountBadge: {
    backgroundColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  stepCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
  },
  stepConnector: {
    width: 12,
    height: 2,
    backgroundColor: '#E2E8F0',
  },
  stepPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  stepPreviewPillActive: {
    backgroundColor: '#0D9488',
  },
  stepPreviewLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F766E',
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    padding: 14,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  kickerLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
    letterSpacing: 0.5,
  },
  kickerSmall: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.4,
  },
  subHintText: {
    fontSize: 11.5,
    color: '#64748B',
    lineHeight: 16,
  },
  tinyHint: {
    fontSize: 10.5,
    color: '#94A3B8',
  },
  italicMuted: {
    fontSize: 11.5,
    color: '#94A3B8',
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  formatCard: {
    padding: 15,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    gap: 6,
  },
  formatCardActive: {
    borderColor: '#14B8A6',
    backgroundColor: '#F0FDFA',
  },
  formatIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formatBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  formatBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  formatTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  formatDesc: {
    fontSize: 11.5,
    color: '#64748B',
    lineHeight: 16,
  },
  textInputBold: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12,
    color: '#0F172A',
  },
  textArea: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  subtitleInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 7,
    fontSize: 11.5,
    color: '#475569',
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectBoxText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
    flex: 1,
  },
  dropdownMenu: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
  },
  dropdownOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownOptSelected: {
    backgroundColor: '#F0FDFA',
  },
  dropdownOptText: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '500',
  },
  targetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  targetTile: {
    width: '48%',
    padding: 13,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    gap: 5,
  },
  targetTileActive: {
    borderColor: '#14B8A6',
    backgroundColor: '#F0FDFA',
  },
  targetTileTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    textAlign: 'center',
  },
  targetTileDesc: {
    fontSize: 10,
    color: '#94A3B8',
    textAlign: 'center',
  },
  targetSelectPanel: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 12,
    gap: 10,
  },
  fieldBoldText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  chosenPill: {
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  chosenPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#115E59',
  },
  selectAllBtn: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  selectAllBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F766E',
  },
  searchTargetsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 36,
  },
  searchTargetsInput: {
    flex: 1,
    fontSize: 12,
    color: '#0F172A',
    paddingVertical: 0,
  },
  targetChipsBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 10,
  },
  targetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  targetChipActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  targetChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  targetChipMeta: {
    fontSize: 10,
    color: '#94A3B8',
  },
  scheduleSubCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 13,
    gap: 8,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSquareSm: {
    width: 15,
    height: 15,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxTeal: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  checkboxBoxAmber: {
    backgroundColor: '#F59E0B',
    borderColor: '#F59E0B',
  },
  stepFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  footerCancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  footerCancelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  footerTealBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0D9488',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  footerTealBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  qHeaderTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  addNewQBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#0D9488',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  questionBuilderCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    padding: 15,
    gap: 12,
  },
  qCardTopBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
  },
  qNumBadge: {
    width: 26,
    height: 26,
    borderRadius: 9,
    backgroundColor: '#0D9488',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qNumText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  qTypeSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 185,
  },
  qTypeSelectText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E293B',
    flexShrink: 1,
  },
  reqPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  reqPillActive: {
    borderColor: '#99F6E4',
  },
  reqPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  reorderGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  reorderBtn: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderDivider: {
    width: 1,
    height: 14,
    backgroundColor: '#E2E8F0',
  },
  qIconAction: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qConfigBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  choiceCircleMarker: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
  },
  choiceSquareMarker: {
    width: 14,
    height: 14,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
  },
  addChoiceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 2,
  },
  addChoiceText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0D9488',
  },
  scaleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingVertical: 8,
  },
  scaleBtnActive: {
    backgroundColor: '#FBBF24',
    borderColor: '#F59E0B',
  },
  scaleBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  hintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 11,
  },
  logicDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    gap: 8,
  },
  logicBadge: {
    backgroundColor: '#F3E8FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  logicBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#6B21A8',
  },
  logicLink: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#7C3AED',
  },
  logicBox: {
    backgroundColor: '#FAF5FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  logicTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#581C87',
  },
  logicSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    color: '#1E293B',
  },
  dashedAddQBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#5EEAD4',
    backgroundColor: '#F0FDFA',
    borderRadius: 16,
    paddingVertical: 11,
  },
  dashedAddQText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#115E59',
  },
  privacyModeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  privacyAnonActive: {
    borderColor: '#10B981',
    backgroundColor: '#ECFDF5',
  },
  privacyIdentActive: {
    borderColor: '#3B82F6',
    backgroundColor: '#EFF6FF',
  },
  anonIconSquare: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  identIconSquare: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyCardTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  gdprBadge: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  gdprBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#065F46',
  },
  acctBadge: {
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  acctBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#1E40AF',
  },
  privacyCardDesc: {
    fontSize: 11.5,
    color: '#475569',
    lineHeight: 16,
  },
  toggleRowBorder: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 10,
    marginTop: 2,
  },
  simBanner: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  simBannerText: {
    flex: 1,
    fontSize: 11.5,
    color: '#115E59',
    fontWeight: '600',
    lineHeight: 16,
  },
  resetSimBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  resetSimBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#115E59',
  },
  simCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 14,
  },
  simHeaderBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 14,
    gap: 10,
  },
  simTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0F172A',
  },
  simDesc: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  simPrivacyNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    padding: 11,
  },
  simNoticeAnon: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  simNoticeIdent: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  simPrivacyText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
  },
  simQuestionCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  simQTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  simOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 11,
  },
  simOptionRowActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#2DD4BF',
  },
  simRadioOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  simRadioInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#0D9488',
  },
  simOptionText: {
    fontSize: 12,
    color: '#334155',
    flex: 1,
  },
  simStarBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  simStarBtnActive: {
    backgroundColor: '#FBBF24',
    borderColor: '#F59E0B',
  },
  simLikertBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    gap: 2,
  },
  simLikertBtnActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0F766E',
  },
  simLikertScore: {
    fontSize: 13,
    fontWeight: '800',
    color: '#334155',
  },
  simLikertLbl: {
    fontSize: 8.5,
    textAlign: 'center',
    color: '#64748B',
  },
  simYesNoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  simSubmitBar: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
