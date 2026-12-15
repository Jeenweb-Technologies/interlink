import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
  KeyboardAvoidingView,
  RefreshControl,
  Share,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import {
  BarChart3,
  Plus,
  Search,
  Pin,
  Lock,
  Unlock,
  Trash2,
  Edit2,
  PieChart,
  Users,
  Clock,
  CheckCircle2,
  ArrowRight,
  Star,
  ThumbsUp,
  ThumbsDown,
  Shield,
  Download,
  Copy,
  ArrowUp,
  ArrowDown,
  X,
  Send,
  Sliders,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { CreatePollModal } from '../../components/polls/CreatePollModal';
import {
  getPolls,
  getPollStats,
  getPollById,
  deletePoll,
  submitPollResponse,
  getPollResults,
  exportPollResults,
  togglePollStatus,
  togglePinPoll,
  purgeExpiredResponses,
  getAudienceTargets,
  PollItem,
  PollStats,
  PollQuestionItem,
  PollAnswerPayload,
  PollResultsResponse,
} from '../../api/pollApi';
import { AudienceTargetsResponse } from '../../api/announcementApi';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { RootStackParamList } from '../../navigation/types';

type ScopeFilter = 'all' | 'pending' | 'my_created' | 'closed';

const LIKERT_LABELS = ['Strongly Disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly Agree'];

const formatDateShort = (val?: string | null): string => {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return val;
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const isQuestionVisible = (
  q: PollQuestionItem,
  currentAnswers: Record<string, any>
): boolean => {
  if (!q.conditional_logic) return true;
  const { depends_on_question_id, operator, value } = q.conditional_logic;
  if (!depends_on_question_id) return true;
  const parentAnswer = currentAnswers[String(depends_on_question_id)];
  if (parentAnswer === undefined || parentAnswer === null) return false;

  const strVal = String(value || '').toLowerCase();
  const parentStr = Array.isArray(parentAnswer)
    ? parentAnswer.map((v) => String(v).toLowerCase())
    : String(parentAnswer).toLowerCase();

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

export const PollsSurveysScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<RootStackParamList, 'PollsSurveysScreen'>>();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const { hasPermission, isAdmin: isPermAdmin, permissions } = usePermissionStore();

  const role = (user?.role || '').toLowerCase();
  const isAdmin =
    role === 'admin' ||
    role === 'super admin' ||
    role === 'super_admin' ||
    role === 'developer' ||
    isPermAdmin;

  const canRead = hasPermission('polls', 'read');
  const canCreate = hasPermission('polls', 'write');

  // Feed & Stats State
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [stats, setStats] = useState<PollStats>({
    total_active: 0,
    pending_my_response: 0,
    my_participations: 0,
    my_created: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [activeScope, setActiveScope] = useState<ScopeFilter>('all');
  const [selectedType, setSelectedType] = useState<'all' | 'poll' | 'survey' | 'form'>('all');
  const [responseModeFilter, setResponseModeFilter] = useState<'all' | 'anonymous' | 'identified'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  // Audience metadata
  const [audienceTargets, setAudienceTargets] = useState<AudienceTargetsResponse>({
    departments: [],
    teams: [],
    users: [],
  });

  // Take Poll / Survey Modal
  const [takingPoll, setTakingPoll] = useState<PollItem | null>(null);
  const [loadingTakePoll, setLoadingTakePoll] = useState(false);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [submittingVote, setSubmittingVote] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const startTimeRef = useRef<number>(Date.now());

  // Results Modal
  const [resultsPollId, setResultsPollId] = useState<number | null>(null);
  const [resultsData, setResultsData] = useState<PollResultsResponse | null>(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsTab, setResultsTab] = useState<'charts' | 'individual'>('charts');

  // Export & Retention Modal
  const [exportPoll, setExportPoll] = useState<PollItem | null>(null);
  const [exporting, setExporting] = useState(false);
  const [purging, setPurging] = useState(false);

  // Create / Edit Modal
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [editingPollId, setEditingPollId] = useState<number | null>(null);

  const modalBottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 12;

  const fetchFeed = useCallback(async () => {
    try {
      setLoading(true);
      const [feedRes, statsRes] = await Promise.all([
        getPolls({
          scope: activeScope,
          type: selectedType,
          search: searchQuery.trim() || undefined,
        }),
        getPollStats().catch(() => null),
      ]);

      if (feedRes?.success) {
        const list = feedRes.polls || (feedRes.data as any)?.polls || [];
        setPolls(Array.isArray(list) ? list : []);
      }
      if (statsRes?.success) {
        const st = statsRes.stats || (statsRes.data as any)?.stats;
        if (st) setStats(st);
      }
    } catch {
      // Fail gracefully
    } finally {
      setLoading(false);
    }
  }, [activeScope, selectedType, searchQuery]);

  const loadTargets = useCallback(async () => {
    try {
      const res = await getAudienceTargets();
      if (res.success) {
        const targets = res.targets || (res.data as any)?.targets;
        if (targets) {
          setAudienceTargets({
            departments: targets.departments || [],
            teams: targets.teams || [],
            users: targets.users || [],
          });
        }
      }
    } catch {
      // Ignore secondary lookup error
    }
  }, []);

  useEffect(() => {
    if (!canRead) return;
    loadTargets();
  }, [canRead, loadTargets]);

  useEffect(() => {
    if (!canRead) return;
    fetchFeed();
  }, [canRead, fetchFeed]);

  useEffect(() => {
    if (route.params?.openCreate && canCreate) {
      openBuilderModal(null);
    }
  }, [route.params?.openCreate, canCreate]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchFeed(), loadTargets()]);
    } finally {
      setRefreshing(false);
    }
  };

  const processedPolls = useMemo(() => {
    return polls.filter(
      (p) => responseModeFilter === 'all' || p.response_mode === responseModeFilter
    );
  }, [polls, responseModeFilter]);

  // Open Take Poll / Survey Modal
  const openTakePollModal = async (pollId: number) => {
    setTakingPoll(null);
    setSubmittedSuccess(false);
    setAnswers({});
    setLoadingTakePoll(true);
    startTimeRef.current = Date.now();
    try {
      const res = await getPollById(pollId);
      if (res.success && (res.poll || (res.data as any)?.poll)) {
        const p: PollItem = res.poll || (res.data as any).poll;
        setTakingPoll(p);
        if (p.my_answers) {
          const prefill: Record<string, any> = {};
          Object.entries(p.my_answers).forEach(([qId, ans]) => {
            if (ans.selected_options?.length) {
              prefill[qId] =
                ans.selected_options.length === 1
                  ? ans.selected_options[0]
                  : ans.selected_options;
            } else if (ans.number_value !== null && ans.number_value !== undefined) {
              prefill[qId] = String(ans.number_value);
            } else if (ans.text_value) {
              prefill[qId] = ans.text_value;
            } else if (ans.date_value) {
              prefill[qId] = String(ans.date_value).slice(0, 10);
            }
          });
          setAnswers(prefill);
        }
      } else {
        Alert.alert('Notice', res.message || 'Failed to load poll details.');
      }
    } catch {
      Alert.alert('Error', 'Failed to load poll details.');
    } finally {
      setLoadingTakePoll(false);
    }
  };

  const handleSubmitResponse = async () => {
    if (!takingPoll) return;
    const visibleQs = (takingPoll.questions || []).filter((q) =>
      isQuestionVisible(q, answers)
    );

    for (const q of visibleQs) {
      if (q.is_required) {
        const ans = answers[String(q.id)];
        const isEmpty =
          ans === undefined ||
          ans === null ||
          ans === '' ||
          (Array.isArray(ans) && ans.length === 0);
        if (isEmpty) {
          Alert.alert('Required', `Please answer: "${q.question_text}"`);
          return;
        }
      }
    }

    const timeSpent = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    const formattedAnswers: PollAnswerPayload[] = visibleQs.map((q) => {
      const raw = answers[String(q.id)];
      const payload: PollAnswerPayload = { question_id: q.id };

      if (['single_choice', 'dropdown', 'yes_no'].includes(q.question_type)) {
        payload.selected_options = raw ? [String(raw)] : [];
      } else if (q.question_type === 'multiple_choice') {
        payload.selected_options = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
      } else if (['rating', 'likert_scale', 'number'].includes(q.question_type)) {
        payload.number_value =
          raw !== undefined && raw !== null && raw !== '' ? Number(raw) : null;
      } else if (['short_text', 'long_text'].includes(q.question_type)) {
        payload.text_value = raw || '';
      } else if (q.question_type === 'date') {
        payload.date_value = raw || null;
      }
      return payload;
    });

    try {
      setSubmittingVote(true);
      const res = await submitPollResponse(takingPoll.id, {
        answers: formattedAnswers,
        time_spent_seconds: timeSpent,
      });
      if (res.success) {
        setSubmittedSuccess(true);
        fetchFeed();
      } else {
        Alert.alert('Notice', res.message || 'Failed to submit response.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to submit response.');
    } finally {
      setSubmittingVote(false);
    }
  };

  // Open Results Dashboard Modal
  const openResultsModal = async (pollId: number) => {
    setResultsPollId(pollId);
    setResultsData(null);
    setResultsTab('charts');
    setLoadingResults(true);
    try {
      const res = await getPollResults(pollId);
      if (res.success && (res.results || (res.data as any)?.results)) {
        setResultsData(res.results || (res.data as any).results);
      } else {
        Alert.alert('Restricted', res.message || 'Results are not available yet.');
        setResultsPollId(null);
      }
    } catch {
      Alert.alert('Error', 'Failed to load poll results.');
      setResultsPollId(null);
    } finally {
      setLoadingResults(false);
    }
  };

  // Governance Actions
  const handleToggleClose = (poll: PollItem) => {
    const isClosed = poll.effective_status === 'closed';
    const nextStatus = isClosed ? 'published' : 'closed';
    Alert.alert(
      isClosed ? 'Reopen Poll' : 'Close Poll',
      isClosed
        ? 'Reopen this poll for submissions?'
        : 'Close this poll? No further submissions will be accepted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isClosed ? 'Reopen' : 'Close',
          onPress: async () => {
            try {
              const res = await togglePollStatus(poll.id, nextStatus);
              if (res.success) fetchFeed();
              else Alert.alert('Notice', res.message || 'Failed to change status.');
            } catch {
              Alert.alert('Error', 'Failed to update status.');
            }
          },
        },
      ]
    );
  };

  const handleTogglePin = async (poll: PollItem) => {
    try {
      const res = await togglePinPoll(poll.id, !poll.is_pinned);
      if (res.success) fetchFeed();
      else Alert.alert('Notice', res.message || 'Failed to update pin.');
    } catch {
      Alert.alert('Error', 'Failed to update pin.');
    }
  };

  const handleDeletePoll = (pollId: number) => {
    Alert.alert(
      'Delete Poll',
      'Permanently delete this poll/survey and all its responses?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deletePoll(pollId);
              if (res.success) fetchFeed();
              else Alert.alert('Notice', res.message || 'Failed to delete poll.');
            } catch {
              Alert.alert('Error', 'Failed to delete poll.');
            }
          },
        },
      ]
    );
  };

  // Export & Retention Handlers
  const handleExportJsonShare = async (pollId: number) => {
    try {
      setExporting(true);
      const res = await exportPollResults(pollId, 'json');
      const exportObj = res.export || (res.data as any)?.export;
      if (res.success && exportObj) {
        await Share.share({
          title: `Poll #${pollId} Export`,
          message: JSON.stringify(exportObj, null, 2),
        });
      } else {
        Alert.alert('Notice', res.message || 'No export data available.');
      }
    } catch {
      Alert.alert('Error', 'Failed to export poll data.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsvShare = async (pollId: number) => {
    try {
      setExporting(true);
      const res = await exportPollResults(pollId, 'json');
      const exportData = res.export || (res.data as any)?.export;
      if (res.success && exportData) {
        const headers = ['Response ID', 'Respondent', 'Email', 'Department', 'Submitted At'];
        (exportData.questions || []).forEach((q: any) =>
          headers.push(`"${String(q.text || '').replace(/"/g, '""')}"`)
        );
        const lines = [headers.join(',')];
        (exportData.rows || []).forEach((r: any) => {
          const line = [
            r.response_id,
            `"${String(r.respondent || '').replace(/"/g, '""')}"`,
            `"${String(r.email || '').replace(/"/g, '""')}"`,
            `"${String(r.department || '').replace(/"/g, '""')}"`,
            `"${r.submitted_at || ''}"`,
          ];
          (exportData.questions || []).forEach((q: any) => {
            line.push(`"${String(r.answers?.[q.id] || '').replace(/"/g, '""')}"`);
          });
          lines.push(line.join(','));
        });
        await Share.share({
          title: `poll_${pollId}_export.csv`,
          message: lines.join('\n'),
        });
      } else {
        Alert.alert('Notice', res.message || 'No export data available.');
      }
    } catch {
      Alert.alert('Error', 'Failed to generate CSV export.');
    } finally {
      setExporting(false);
    }
  };

  const handlePurgeResponses = (pollId: number) => {
    Alert.alert(
      'Purge Expired Responses',
      'Purge responses older than the active retention window? This is permanent.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Purge Now',
          style: 'destructive',
          onPress: async () => {
            try {
              setPurging(true);
              const res = await purgeExpiredResponses(pollId);
              if (res.success) {
                Alert.alert('Done', res.message || 'Expired responses purged.');
                fetchFeed();
              } else {
                Alert.alert('Notice', res.message || 'Failed to purge responses.');
              }
            } catch {
              Alert.alert('Error', 'Failed to purge responses.');
            } finally {
              setPurging(false);
            }
          },
        },
      ]
    );
  };

  // Builder Modal Setup
  const openBuilderModal = (pollId: number | null) => {
    setEditingPollId(pollId);
    setIsBuilderOpen(true);
  };

  if (!canRead) {
    return (
      <NoPermissionView
        moduleName="Polls & Surveys"
        headerTitle="Polls & Surveys"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper dark={false} edges={['left', 'right']} statusBarStyle="light-content">
      <AppHeader
        title="Polls & Surveys"
        onBackPress={() => navigation.goBack()}
        showBack
        backgroundColor={theme.colors.primary}
        curveRadius={65}
        rightElement={
          canCreate ? (
            <TouchableOpacity
              style={styles.headerAddBtn}
              onPress={() => openBuilderModal(null)}
              activeOpacity={0.8}
            >
              <Plus size={18} color="#FFFFFF" />
            </TouchableOpacity>
          ) : undefined
        }
      />

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[theme.colors.primary]}
          />
        }
      >
        {/* Quick Stats Cards (Matches PollsSurveysPage.jsx 2x2) */}
        <View style={styles.statsGrid}>
          <TouchableOpacity
            style={[styles.statCard, activeScope === 'all' && styles.statCardActiveBlue]}
            onPress={() => setActiveScope('all')}
          >
            <View style={[styles.statIconBox, { backgroundColor: '#F0FDFA' }]}>
              <BarChart3 size={16} color="#0F766E" />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.statVal}>{stats.total_active || 0}</Text>
              <Text style={styles.statLbl} numberOfLines={1}>
                Active Polls
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.statCard, activeScope === 'pending' && styles.statCardActiveAmber]}
            onPress={() => setActiveScope('pending')}
          >
            <View
              style={[
                styles.statIconBox,
                {
                  backgroundColor:
                    (stats.pending_my_response || 0) > 0 ? '#F59E0B' : '#F1F5F9',
                },
              ]}
            >
              <Clock
                size={16}
                color={(stats.pending_my_response || 0) > 0 ? '#FFFFFF' : '#475569'}
              />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.statVal}>{stats.pending_my_response || 0}</Text>
              <Text style={styles.statLbl} numberOfLines={1}>
                Pending Vote
              </Text>
            </View>
          </TouchableOpacity>

          <View style={styles.statCard}>
            <View style={[styles.statIconBox, { backgroundColor: '#EFF6FF' }]}>
              <CheckCircle2 size={16} color="#1D4ED8" />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.statVal}>{stats.my_participations || 0}</Text>
              <Text style={styles.statLbl} numberOfLines={1}>
                Participated
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.statCard, activeScope === 'my_created' && styles.statCardActivePurple]}
            onPress={() => setActiveScope('my_created')}
          >
            <View style={[styles.statIconBox, { backgroundColor: '#F5F3FF' }]}>
              <Users size={16} color="#7C3AED" />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.statVal}>{stats.my_created || 0}</Text>
              <Text style={styles.statLbl} numberOfLines={1}>
                Created By You
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Create Poll or Survey Button */}
        {canCreate && (
          <TouchableOpacity
            style={styles.createBtn}
            onPress={() => openBuilderModal(null)}
            activeOpacity={0.85}
          >
            <Plus size={16} color="#FFFFFF" />
            <Text style={styles.createBtnText}>Create Poll or Survey</Text>
          </TouchableOpacity>
        )}

        {/* Search & Filter Toggle */}
        <View style={styles.searchFilterRow}>
          <View style={[styles.searchWrap, styles.flex1]}>
            <Search size={16} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search title or topic..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <X size={15} color="#94A3B8" />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity
            style={[styles.filterToggleBtn, showFilters && styles.filterToggleBtnActive]}
            onPress={() => setShowFilters((v) => !v)}
          >
            <Sliders size={16} color={showFilters ? '#0056CF' : '#475569'} />
          </TouchableOpacity>
        </View>

        {/* Scope Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {(
            [
              { id: 'all', label: 'All Available' },
              { id: 'pending', label: `Pending (${stats.pending_my_response || 0})` },
              { id: 'my_created', label: `My Created (${stats.my_created || 0})` },
              { id: 'closed', label: 'Closed' },
            ] as const
          ).map((s) => (
            <TouchableOpacity
              key={s.id}
              style={[styles.scopeChip, activeScope === s.id && styles.scopeChipActive]}
              onPress={() => setActiveScope(s.id)}
            >
              <Text
                style={[styles.scopeChipText, activeScope === s.id && styles.scopeChipTextActive]}
              >
                {s.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Extra Format & Mode Filters */}
        {showFilters && (
          <View style={styles.extraFilterCard}>
            <Text style={styles.extraFilterLabel}>Format Type</Text>
            <View style={styles.extraChipsWrap}>
              {(['all', 'poll', 'survey', 'form'] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.miniChip, selectedType === t && styles.miniChipActive]}
                  onPress={() => setSelectedType(t)}
                >
                  <Text
                    style={[
                      styles.miniChipText,
                      selectedType === t && styles.miniChipTextActive,
                    ]}
                  >
                    {t === 'all' ? 'All Formats' : t.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.extraFilterLabel, styles.mt8]}>Response Mode</Text>
            <View style={styles.extraChipsWrap}>
              {(['all', 'anonymous', 'identified'] as const).map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.miniChip, responseModeFilter === m && styles.miniChipActive]}
                  onPress={() => setResponseModeFilter(m)}
                >
                  <Text
                    style={[
                      styles.miniChipText,
                      responseModeFilter === m && styles.miniChipTextActive,
                    ]}
                  >
                    {m === 'all' ? 'All Modes' : m === 'anonymous' ? 'Anonymous' : 'Identified'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Polls List */}
        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.loadingText}>Loading polls &amp; surveys...</Text>
          </View>
        ) : processedPolls.length === 0 ? (
          <View style={styles.emptyCard}>
            <BarChart3 size={30} color="#0F766E" />
            <Text style={styles.emptyTitle}>No Polls or Surveys Found</Text>
            <Text style={styles.emptySub}>
              Try adjusting your filters or create a new poll for your team.
            </Text>
          </View>
        ) : (
          <View style={styles.feedList}>
            {processedPolls.map((poll) => {
              const isClosed = poll.effective_status === 'closed';
              const hasVoted = Boolean(poll.has_voted);
              const canManage = isAdmin || Boolean(poll.is_author);
              const audienceLabel =
                poll.target_type === 'company'
                  ? 'Entire Company'
                  : poll.target_type === 'department'
                    ? `${poll.target_ids?.length || 0} Depts`
                    : poll.target_type === 'team'
                      ? `${poll.target_ids?.length || 0} Teams`
                      : `${poll.target_ids?.length || 0} Users`;

              return (
                <View key={poll.id} style={styles.card}>
                  {/* Header Badges */}
                  <View style={styles.cardTopRow}>
                    <View style={styles.badgesWrap}>
                      {poll.is_pinned && (
                        <View style={styles.pinnedPill}>
                          <Pin size={10} color="#B45309" />
                          <Text style={styles.pinnedPillText}>Pinned</Text>
                        </View>
                      )}
                      <View style={styles.typePill}>
                        <Text style={styles.typePillText}>{poll.type.toUpperCase()}</Text>
                      </View>
                      {poll.response_mode === 'anonymous' ? (
                        <View style={styles.anonPill}>
                          <Lock size={9} color="#047857" />
                          <Text style={styles.anonPillText}>Anonymous</Text>
                        </View>
                      ) : (
                        <View style={styles.identPill}>
                          <Text style={styles.identPillText}>Identified</Text>
                        </View>
                      )}
                    </View>

                    <View
                      style={[
                        styles.statusPill,
                        isClosed
                          ? styles.statusClosed
                          : hasVoted
                            ? styles.statusVoted
                            : styles.statusPending,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          isClosed
                            ? { color: '#BE123C' }
                            : hasVoted
                              ? { color: '#047857' }
                              : { color: '#B45309' },
                        ]}
                      >
                        {isClosed ? 'Closed' : hasVoted ? 'Submitted' : 'Pending'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.cardTitle}>{poll.title}</Text>
                  {poll.description ? (
                    <Text style={styles.cardDesc} numberOfLines={2}>
                      {poll.description}
                    </Text>
                  ) : null}

                  <View style={styles.cardMetaRow}>
                    <View style={styles.metaItem}>
                      <Users size={12} color="#64748B" />
                      <Text style={styles.metaText}>{audienceLabel}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <BarChart3 size={12} color="#0D9488" />
                      <Text style={styles.metaText}>
                        {poll.responses_count || 0} response
                        {poll.responses_count === 1 ? '' : 's'}
                      </Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Clock size={12} color="#94A3B8" />
                      <Text style={styles.metaText}>
                        {poll.end_at ? formatDateShort(poll.end_at) : 'No deadline'}
                      </Text>
                    </View>
                  </View>

                  {/* Actions Row */}
                  <View style={styles.cardActionsFooter}>
                    {!hasVoted && !isClosed ? (
                      <TouchableOpacity
                        style={styles.takeSurveyBtn}
                        onPress={() => openTakePollModal(poll.id)}
                      >
                        <Text style={styles.takeSurveyBtnText}>Take Survey</Text>
                        <ArrowRight size={13} color="#FFFFFF" />
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={styles.viewResultsBtn}
                        onPress={() => openResultsModal(poll.id)}
                      >
                        <PieChart size={13} color="#0F766E" />
                        <Text style={styles.viewResultsBtnText}>View Results</Text>
                      </TouchableOpacity>
                    )}

                    {canManage && (
                      <View style={styles.manageIconsRow}>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => setExportPoll(poll)}
                        >
                          <Download size={15} color="#0F766E" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.iconActionBtn,
                            poll.is_pinned && { backgroundColor: '#FFFBEB' },
                          ]}
                          onPress={() => handleTogglePin(poll)}
                        >
                          <Pin size={15} color={poll.is_pinned ? '#D97706' : '#64748B'} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => openBuilderModal(poll.id)}
                        >
                          <Edit2 size={15} color="#2563EB" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => handleToggleClose(poll)}
                        >
                          {isClosed ? (
                            <Unlock size={15} color="#059669" />
                          ) : (
                            <Lock size={15} color="#64748B" />
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.iconActionBtn}
                          onPress={() => handleDeletePoll(poll.id)}
                        >
                          <Trash2 size={15} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 1: TAKE POLL / SURVEY MODAL
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={loadingTakePoll || Boolean(takingPoll)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setTakingPoll(null);
          setLoadingTakePoll(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => {
              setTakingPoll(null);
              setLoadingTakePoll(false);
            }}
          />
          <View style={[styles.modalSheetLarge, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.dragHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.flex1}>
                <Text style={styles.modalTitle} numberOfLines={2}>
                  {takingPoll?.title || 'Loading Survey...'}
                </Text>
                {takingPoll?.description ? (
                  <Text style={styles.modalSub} numberOfLines={2}>
                    {takingPoll.description}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={() => {
                  setTakingPoll(null);
                  setLoadingTakePoll(false);
                }}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {loadingTakePoll ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="large" color="#0F766E" />
                <Text style={styles.loadingText}>Loading questions...</Text>
              </View>
            ) : submittedSuccess && takingPoll ? (
              <View style={styles.successBox}>
                <CheckCircle2 size={44} color="#059669" />
                <Text style={styles.successTitle}>Response Submitted!</Text>
                <Text style={styles.successSub}>
                  Thank you for participating in "{takingPoll.title}".
                </Text>
                <View style={styles.successBtns}>
                  <TouchableOpacity
                    style={styles.viewResultsBtn}
                    onPress={() => {
                      const pid = takingPoll.id;
                      setTakingPoll(null);
                      openResultsModal(pid);
                    }}
                  >
                    <PieChart size={14} color="#0F766E" />
                    <Text style={styles.viewResultsBtnText}>View Results</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.doneBtn}
                    onPress={() => setTakingPoll(null)}
                  >
                    <Text style={styles.doneBtnText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : takingPoll ? (
              <>
                <ScrollView
                  style={styles.modalBody}
                  contentContainerStyle={styles.modalBodyPad}
                  keyboardShouldPersistTaps="handled"
                >
                  {/* Privacy Notice */}
                  <View
                    style={[
                      styles.privacyBanner,
                      takingPoll.response_mode === 'anonymous'
                        ? styles.privacyAnon
                        : styles.privacyIdent,
                    ]}
                  >
                    <Shield
                      size={16}
                      color={takingPoll.response_mode === 'anonymous' ? '#047857' : '#1D4ED8'}
                    />
                    <Text
                      style={[
                        styles.privacyText,
                        {
                          color:
                            takingPoll.response_mode === 'anonymous' ? '#065F46' : '#1E40AF',
                        },
                      ]}
                    >
                      {takingPoll.anonymity_notice ||
                        (takingPoll.response_mode === 'anonymous'
                          ? 'Strict Anonymity: Answers are stored without any user ID or email link.'
                          : 'Identified Notice: Your response is recorded with your profile name and department.')}
                    </Text>
                  </View>

                  {(takingPoll.questions || []).map((q, qIdx) => {
                    if (!isQuestionVisible(q, answers)) return null;
                    const qKey = String(q.id);
                    const val = answers[qKey];

                    return (
                      <View key={qKey} style={styles.qCard}>
                        <Text style={styles.qTitle}>
                          {qIdx + 1}. {q.question_text}{' '}
                          {q.is_required ? <Text style={styles.requiredAsterisk}>*</Text> : null}
                        </Text>
                        {q.description ? (
                          <Text style={styles.qDesc}>{q.description}</Text>
                        ) : null}

                        {/* Single Choice / Dropdown */}
                        {(q.question_type === 'single_choice' || q.question_type === 'dropdown') && (
                          <View style={styles.optionsCol}>
                            {(q.options || []).map((opt, oIdx) => {
                              const selected = val === opt;
                              return (
                                <TouchableOpacity
                                  key={oIdx}
                                  style={[styles.optionBtn, selected && styles.optionBtnActive]}
                                  onPress={() => setAnswers((p) => ({ ...p, [qKey]: opt }))}
                                >
                                  <Text
                                    style={[
                                      styles.optionBtnText,
                                      selected && styles.optionBtnTextActive,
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
                          <View style={styles.optionsCol}>
                            {(q.options || []).map((opt, oIdx) => {
                              const arr: string[] = Array.isArray(val) ? val : [];
                              const checked = arr.includes(opt);
                              return (
                                <TouchableOpacity
                                  key={oIdx}
                                  style={[styles.optionBtn, checked && styles.optionBtnActive]}
                                  onPress={() =>
                                    setAnswers((p) => {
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
                                  <Text
                                    style={[
                                      styles.optionBtnText,
                                      checked && styles.optionBtnTextActive,
                                    ]}
                                  >
                                    {checked ? '✓ ' : ''}
                                    {opt}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Star Rating */}
                        {q.question_type === 'rating' && (
                          <View style={styles.starsRow}>
                            {Array.from(
                              { length: Number(q.rating_scale) || 5 },
                              (_, i) => i + 1
                            ).map((star) => {
                              const active = Number(val || 0) >= star;
                              return (
                                <TouchableOpacity
                                  key={star}
                                  style={[styles.starBtn, active && styles.starBtnActive]}
                                  onPress={() => setAnswers((p) => ({ ...p, [qKey]: star }))}
                                >
                                  <Star
                                    size={18}
                                    color={active ? '#FFFFFF' : '#94A3B8'}
                                    fill={active ? '#FFFFFF' : 'transparent'}
                                  />
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Likert Scale */}
                        {q.question_type === 'likert_scale' && (
                          <View style={styles.likertRow}>
                            {LIKERT_LABELS.map((lbl, idx) => {
                              const score = idx + 1;
                              const active = Number(val) === score;
                              return (
                                <TouchableOpacity
                                  key={score}
                                  style={[styles.likertBtn, active && styles.likertBtnActive]}
                                  onPress={() => setAnswers((p) => ({ ...p, [qKey]: score }))}
                                >
                                  <Text
                                    style={[
                                      styles.likertNum,
                                      active && styles.optionBtnTextActive,
                                    ]}
                                  >
                                    {score}
                                  </Text>
                                  <Text
                                    style={[
                                      styles.likertLbl,
                                      active && styles.optionBtnTextActive,
                                    ]}
                                    numberOfLines={2}
                                  >
                                    {lbl}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}

                        {/* Yes / No */}
                        {q.question_type === 'yes_no' && (
                          <View style={styles.yesNoRow}>
                            {(['Yes', 'No'] as const).map((yn) => {
                              const active = val === yn;
                              return (
                                <TouchableOpacity
                                  key={yn}
                                  style={[styles.yesNoBtn, active && styles.likertBtnActive]}
                                  onPress={() => setAnswers((p) => ({ ...p, [qKey]: yn }))}
                                >
                                  {yn === 'Yes' ? (
                                    <ThumbsUp size={15} color={active ? '#FFFFFF' : '#475569'} />
                                  ) : (
                                    <ThumbsDown size={15} color={active ? '#FFFFFF' : '#475569'} />
                                  )}
                                  <Text
                                    style={[
                                      styles.optionBtnText,
                                      active && styles.optionBtnTextActive,
                                    ]}
                                  >
                                    {yn}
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
                            onChangeText={(txt) => setAnswers((p) => ({ ...p, [qKey]: txt }))}
                            placeholder="Enter your response..."
                            placeholderTextColor="#94A3B8"
                          />
                        )}

                        {/* Long Text */}
                        {q.question_type === 'long_text' && (
                          <TextInput
                            style={[styles.textInput, styles.textArea]}
                            value={val || ''}
                            onChangeText={(txt) => setAnswers((p) => ({ ...p, [qKey]: txt }))}
                            placeholder="Type your detailed remarks..."
                            placeholderTextColor="#94A3B8"
                            multiline
                            numberOfLines={3}
                          />
                        )}

                        {/* Number */}
                        {q.question_type === 'number' && (
                          <TextInput
                            style={styles.textInput}
                            keyboardType="numeric"
                            value={val !== undefined && val !== null ? String(val) : ''}
                            onChangeText={(txt) => setAnswers((p) => ({ ...p, [qKey]: txt }))}
                            placeholder="Enter number..."
                            placeholderTextColor="#94A3B8"
                          />
                        )}

                        {/* Date */}
                        {q.question_type === 'date' && (
                          <DateTimePickerField
                            mode="date"
                            value={val || ''}
                            onChange={(dStr) => setAnswers((p) => ({ ...p, [qKey]: dStr }))}
                            placeholder="YYYY-MM-DD"
                          />
                        )}
                      </View>
                    );
                  })}
                </ScrollView>

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.modalCancelBtn}
                    onPress={() => setTakingPoll(null)}
                  >
                    <Text style={styles.modalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitVoteBtn, submittingVote && styles.btnDisabled]}
                    onPress={handleSubmitResponse}
                    disabled={submittingVote}
                  >
                    {submittingVote ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Send size={14} color="#FFFFFF" />
                        <Text style={styles.submitVoteBtnText}>Submit Response</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 2: POLL RESULTS DASHBOARD MODAL
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(resultsPollId)}
        transparent
        animationType="slide"
        onRequestClose={() => setResultsPollId(null)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setResultsPollId(null)}
          />
          <View style={[styles.modalSheetLarge, { paddingBottom: modalBottomPadding }]}>
            <View style={styles.dragHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.flex1}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {resultsData?.poll?.title || 'Poll Results'}
                </Text>
                <Text style={styles.modalSub}>
                  {resultsData?.poll?.response_mode === 'anonymous'
                    ? 'Anonymous Data'
                    : 'Identified Data'}{' '}
                  • Analytics &amp; Breakdowns
                </Text>
              </View>
              <TouchableOpacity onPress={() => setResultsPollId(null)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {loadingResults ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="large" color="#0F766E" />
                <Text style={styles.loadingText}>Computing analytics...</Text>
              </View>
            ) : resultsData ? (
              <>
                <View style={styles.composeTabsRow}>
                  <TouchableOpacity
                    style={[
                      styles.composeTabBtn,
                      resultsTab === 'charts' && styles.composeTabActive,
                    ]}
                    onPress={() => setResultsTab('charts')}
                  >
                    <Text
                      style={[
                        styles.composeTabText,
                        resultsTab === 'charts' && styles.composeTabTextActive,
                      ]}
                    >
                      Aggregations
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.composeTabBtn,
                      resultsTab === 'individual' && styles.composeTabActive,
                    ]}
                    onPress={() => setResultsTab('individual')}
                  >
                    <Text
                      style={[
                        styles.composeTabText,
                        resultsTab === 'individual' && styles.composeTabTextActive,
                      ]}
                    >
                      Submissions ({resultsData.total_responses || 0})
                    </Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyPad}>
                  <View style={styles.statsGrid}>
                    <View style={styles.reportStatBox}>
                      <Text style={styles.reportStatVal}>
                        {resultsData.total_responses || 0}
                      </Text>
                      <Text style={styles.reportStatLbl}>Total Submissions</Text>
                    </View>
                    <View style={styles.reportStatBox}>
                      <Text style={styles.reportStatVal}>
                        {resultsData.avg_time_spent_seconds || 0}s
                      </Text>
                      <Text style={styles.reportStatLbl}>Avg Time Spent</Text>
                    </View>
                  </View>

                  {resultsTab === 'charts' ? (
                    (resultsData.questions || []).map((q, idx) => (
                      <View key={q.id} style={[styles.qCard, styles.mt10]}>
                        <View style={styles.resultQHeader}>
                          <Text style={[styles.qTitle, styles.flex1]}>
                            {idx + 1}. {q.question_text}
                          </Text>
                          {q.average_score !== null && q.average_score !== undefined && (
                            <Text style={styles.avgScoreBadge}>Avg: {q.average_score}</Text>
                          )}
                        </View>
                        <Text style={styles.qSubMeta}>
                          {q.question_type.replace(/_/g, ' ')} • {q.total_answers} answers
                        </Text>

                        {Array.isArray(q.breakdown) &&
                          q.breakdown.map((b, bIdx) => (
                            <View key={bIdx} style={styles.barItem}>
                              <View style={styles.barLabelRow}>
                                <Text style={styles.barLabel}>{b.label}</Text>
                                <Text style={styles.barCount}>
                                  {b.count} ({b.percentage}%)
                                </Text>
                              </View>
                              <View style={styles.barTrack}>
                                <View
                                  style={[
                                    styles.barFill,
                                    { width: `${Math.max(b.percentage, 3)}%` },
                                  ]}
                                />
                              </View>
                            </View>
                          ))}

                        {q.recent_texts && q.recent_texts.length > 0 && (
                          <View style={styles.mt8}>
                            {q.recent_texts.map((t, ti) => (
                              <Text key={ti} style={styles.recentTextItem}>
                                "{t}"
                              </Text>
                            ))}
                          </View>
                        )}
                      </View>
                    ))
                  ) : (
                    <View style={styles.mt10}>
                      {(resultsData.individual_responses || []).length === 0 ? (
                        <Text style={styles.emptySub}>No submissions recorded yet.</Text>
                      ) : (
                        (resultsData.individual_responses || []).map((row, rIdx) => (
                          <View key={row.id} style={styles.indRow}>
                            <View style={styles.flex1}>
                              <Text style={styles.indName}>
                                #{rIdx + 1} {row.respondent}
                              </Text>
                              <Text style={styles.indMeta}>
                                {row.department || 'General'} • {row.time_spent_seconds || 0}s
                              </Text>
                            </View>
                            <Text style={styles.indTime}>
                              {formatDateShort(row.submitted_at)}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  )}
                </ScrollView>

                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={styles.viewResultsBtn}
                    onPress={() => handleExportCsvShare(resultsPollId!)}
                  >
                    <Download size={14} color="#0F766E" />
                    <Text style={styles.viewResultsBtnText}>Export CSV</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.doneBtn}
                    onPress={() => setResultsPollId(null)}
                  >
                    <Text style={styles.doneBtnText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 3: EXPORT & RETENTION CONTROLS
      ───────────────────────────────────────────────────────────── */}
      <Modal
        visible={Boolean(exportPoll)}
        transparent
        animationType="fade"
        onRequestClose={() => setExportPoll(null)}
      >
        <View style={styles.modalOverlayCenter}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setExportPoll(null)}
          />
          {exportPoll && (
            <View style={[styles.modalCenterCard, { paddingBottom: modalBottomPadding }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Export &amp; Retention</Text>
                <TouchableOpacity onPress={() => setExportPoll(null)}>
                  <X size={20} color="#64748B" />
                </TouchableOpacity>
              </View>
              <View style={styles.modalBodyPad}>
                <Text style={styles.cardTitle}>{exportPoll.title}</Text>
                <Text style={styles.cardDesc}>
                  {exportPoll.responses_count || 0} submissions • Policy:{' '}
                  {exportPoll.retention_policy || 'forever'}
                </Text>

                <View style={styles.exportBtnsRow}>
                  <TouchableOpacity
                    style={styles.exportActionCard}
                    disabled={exporting}
                    onPress={() => handleExportCsvShare(exportPoll.id)}
                  >
                    <Download size={18} color="#0F766E" />
                    <Text style={styles.exportCardTitle}>Export CSV</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.exportActionCard}
                    disabled={exporting}
                    onPress={() => handleExportJsonShare(exportPoll.id)}
                  >
                    <Download size={18} color="#7C3AED" />
                    <Text style={styles.exportCardTitle}>Export JSON</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[styles.purgeBtn, purging && styles.btnDisabled]}
                  disabled={purging}
                  onPress={() => handlePurgeResponses(exportPoll.id)}
                >
                  <Trash2 size={14} color="#DC2626" />
                  <Text style={styles.purgeBtnText}>
                    {purging ? 'Purging...' : 'Purge Expired Responses'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* ─────────────────────────────────────────────────────────────
          MODAL 4: CREATE / EDIT POLL OR SURVEY BUILDER
      ───────────────────────────────────────────────────────────── */}
      <CreatePollModal
        visible={isBuilderOpen}
        editPollId={editingPollId}
        audienceTargets={audienceTargets}
        onClose={() => setIsBuilderOpen(false)}
        onSaved={fetchFeed}
      />
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  mt8: { marginTop: 8 },
  mt10: { marginTop: 10 },
  mb10: { marginBottom: 10 },
  headerAddBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainScroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 12,
  },

  /* Stats */
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statCardActiveBlue: { borderColor: '#2563EB' },
  statCardActiveAmber: { borderColor: '#F59E0B' },
  statCardActivePurple: { borderColor: '#7C3AED' },
  statIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statVal: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  statLbl: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: theme.typography.weights.semibold,
  },

  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    paddingVertical: 12,
    borderRadius: 14,
  },
  createBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
  },

  /* Search & Filters */
  searchFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 4,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
  },
  filterToggleBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterToggleBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#0056CF',
  },
  chipsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  scopeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  scopeChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  scopeChipText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  scopeChipTextActive: {
    color: '#FFFFFF',
  },
  extraFilterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
  },
  extraFilterLabel: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  extraChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  miniChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  miniChipText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: theme.typography.weights.semibold,
  },
  miniChipTextActive: {
    color: '#1D4ED8',
  },

  /* Loading & Empty */
  loadingWrap: {
    paddingVertical: 44,
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 8,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  emptySub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
  },

  /* Cards */
  feedList: { gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  badgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  pinnedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  pinnedPillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#B45309',
  },
  typePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  typePillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#475569',
  },
  anonPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  anonPillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#047857',
  },
  identPill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  identPillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#1D4ED8',
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  statusClosed: { backgroundColor: '#FFF1F2' },
  statusVoted: { backgroundColor: '#ECFDF5' },
  statusPending: { backgroundColor: '#FFFBEB' },
  statusPillText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  cardDesc: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  cardMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 11,
    color: '#64748B',
  },
  cardActionsFooter: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  takeSurveyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0D9488',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  takeSurveyBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
  },
  viewResultsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  viewResultsBtnText: {
    color: '#0F766E',
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
  },
  manageIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Modals */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalOverlayCenter: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  modalCenterCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
  },
  modalBackdrop: { flex: 1 },
  modalSheetLarge: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginTop: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  modalSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  modalBody: { maxHeight: 480 },
  modalBodyPad: { paddingHorizontal: 18, paddingVertical: 14 },

  /* Take Poll Form */
  privacyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  privacyAnon: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  privacyIdent: { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' },
  privacyText: { flex: 1, fontSize: 11, lineHeight: 16 },
  qCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    gap: 8,
  },
  qTitle: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  qDesc: {
    fontSize: 11,
    color: '#64748B',
  },
  requiredAsterisk: { color: '#EF4444' },
  optionsCol: { gap: 6 },
  optionBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  optionBtnActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#0D9488',
  },
  optionBtnText: {
    fontSize: 13,
    color: '#334155',
    fontWeight: theme.typography.weights.medium,
  },
  optionBtnTextActive: {
    color: '#0F766E',
    fontWeight: theme.typography.weights.bold,
  },
  starsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  starBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  starBtnActive: {
    backgroundColor: '#F59E0B',
    borderColor: '#D97706',
  },
  likertRow: { flexDirection: 'row', gap: 4 },
  likertBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 2,
  },
  likertBtnActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0F766E',
  },
  likertNum: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  likertLbl: { fontSize: 9, color: '#64748B', textAlign: 'center' },
  yesNoRow: { flexDirection: 'row', gap: 10 },
  yesNoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingVertical: 10,
  },
  successBox: {
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  successTitle: { fontSize: 18, fontWeight: 'bold', color: '#0F172A' },
  successSub: { fontSize: 12, color: '#64748B', textAlign: 'center' },
  successBtns: { flexDirection: 'row', gap: 10, marginTop: 8 },
  doneBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
  },
  doneBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: 'bold' },

  /* Results */
  composeTabsRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    marginHorizontal: 18,
    marginTop: 10,
    padding: 3,
    borderRadius: 10,
  },
  composeTabBtn: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 8 },
  composeTabActive: { backgroundColor: '#FFFFFF' },
  composeTabText: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  composeTabTextActive: { color: '#0F172A' },
  reportStatBox: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  reportStatVal: { fontSize: 16, fontWeight: 'bold', color: '#0F172A' },
  reportStatLbl: { fontSize: 10, color: '#64748B' },
  resultQHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  avgScoreBadge: { fontSize: 12, fontWeight: 'bold', color: '#0D9488' },
  qSubMeta: { fontSize: 10, color: '#64748B', textTransform: 'uppercase' },
  barItem: { gap: 4 },
  barLabelRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  barLabel: { fontSize: 12, color: '#334155', flex: 1 },
  barCount: { fontSize: 11, fontWeight: 'bold', color: '#475569' },
  barTrack: { height: 8, backgroundColor: '#E2E8F0', borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: '#0D9488', borderRadius: 4 },
  recentTextItem: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#475569',
    backgroundColor: '#FFFFFF',
    padding: 8,
    borderRadius: 8,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  indRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  indName: { fontSize: 13, fontWeight: 'bold', color: '#0F172A' },
  indMeta: { fontSize: 11, color: '#64748B' },
  indTime: { fontSize: 10, color: '#94A3B8' },

  /* Export Modal */
  exportBtnsRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  exportActionCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  exportCardTitle: { fontSize: 12, fontWeight: 'bold', color: '#0F172A' },
  purgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  purgeBtnText: { fontSize: 12, fontWeight: 'bold', color: '#DC2626' },

  /* Builder */
  inputLabel: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#334155',
    textTransform: 'uppercase',
    marginTop: 12,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  textArea: { height: 84, textAlignVertical: 'top' },
  pickChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickChipActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  pickChipText: { fontSize: 12, color: '#475569', fontWeight: '500' },
  pickChipTextActive: { color: '#FFFFFF', fontWeight: 'bold' },
  audiencePickerBox: {
    marginTop: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  qBuilderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  qBuilderTitle: { fontSize: 12, fontWeight: 'bold', color: '#17365D' },
  qBuilderActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optEditRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  addOptBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  addOptText: { fontSize: 12, color: '#0056CF', fontWeight: '600' },
  addQuestionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
  },
  addQuestionBtnText: { fontSize: 13, fontWeight: 'bold', color: '#0056CF' },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  toggleLabel: { fontSize: 13, fontWeight: '600', color: '#0F172A' },
  switchTrack: {
    width: 42,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#CBD5E1',
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackOn: { backgroundColor: '#0D9488' },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
  switchThumbOn: { alignSelf: 'flex-end' },

  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  modalCancelBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
  modalCancelText: { fontSize: 13, fontWeight: '600', color: '#64748B' },
  submitVoteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0D9488',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  submitVoteBtnText: { fontSize: 13, fontWeight: 'bold', color: '#FFFFFF' },
  btnDisabled: { opacity: 0.55 },
});
