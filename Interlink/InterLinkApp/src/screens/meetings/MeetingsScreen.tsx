import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  Clipboard,
  Platform,
  RefreshControl,
} from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import {
  Video,
  VideoOff,
  Calendar,
  Clock,
  Search,
  Plus,
  Play,
  Share2,
  Copy,
  PenTool,
  RotateCcw,
  Trash2,
  Save,
  X,
  CheckCircle2,
  Layers,
  Sparkles,
  Radio,
  Users,
  Folder,
  SlidersHorizontal,
  ChevronDown,
} from 'lucide-react-native';
import { AppHeader } from '../../components/common/AppHeader';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { DateTimePickerField } from '../../components/common/DateTimePickerField';
import { usePermissionStore } from '../../store/permissionStore';
import {
  getMeetings,
  getMeetingToken,
  createInstantMeeting,
  scheduleMeeting,
  cancelMeeting,
  endMeeting,
  MeetingItem,
} from '../../api/meetingApi';
import { fetchProjects, ProjectItem } from '../../api/projectApi';
import { useAuthStore } from '../../store/authStore';
import { WhiteboardCanvas } from './WhiteboardCanvas';
import { MeetingRoomModal } from './MeetingRoomModal';
import { MeetingSummaryModal } from './MeetingSummaryModal';
import { theme } from '../../constants/theme';

export const MeetingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuthStore();
  const { hasPermission, isAdmin } = usePermissionStore();

  const canReadMeetings =
    isAdmin ||
    user?.role === 'admin' ||
    user?.role === 'super admin' ||
    hasPermission('meetings', 'read');

  if (!canReadMeetings) {
    return (
      <NoPermissionView
        moduleName="Meetings & Whiteboard"
        headerTitle="Meetings"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  // Meeting State
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [filterTab, setFilterTab] = useState<'all' | 'live' | 'scheduled' | 'ended' | 'whiteboard'>('all');
  const [scope, setScope] = useState<'all' | 'my'>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [projectsList, setProjectsList] = useState<ProjectItem[]>([]);

  // Modals & Active Session State
  const [isInstantCreating, setIsInstantCreating] = useState(false);
  const [isSchedulerOpen, setIsSchedulerOpen] = useState(false);
  const [activeMeetingRoom, setActiveMeetingRoom] = useState<MeetingItem | null>(null);
  const [summaryMeetingId, setSummaryMeetingId] = useState<number | null>(null);

  // Dedicated Whiteboard Studio State
  const [studioMeetingId, setStudioMeetingId] = useState<number | null>(null);
  const [studioTitle, setStudioTitle] = useState('Whiteboard Studio');

  // Scheduler Form State
  const [scheduleTitle, setScheduleTitle] = useState('');
  const [scheduleDesc, setScheduleDesc] = useState('');
  const [scheduleDate, setScheduleDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [scheduleTime, setScheduleTime] = useState('10:00');
  const [scheduleDuration, setScheduleDuration] = useState(30);
  const [schedulerProjectId, setSchedulerProjectId] = useState<number | undefined>(undefined);
  const [isLobbyEnabled, setIsLobbyEnabled] = useState(true);
  const [submittingSchedule, setSubmittingSchedule] = useState(false);

  // Fetch Meetings (fetches full company dataset so counters & tabs stay reactive)
  const fetchMeetingsList = useCallback(
    async (isPull = false) => {
      try {
        if (!isPull) setLoading(true);
        const params: any = {};
        if (searchQuery.trim()) params.search = searchQuery.trim();
        if (selectedProjectId !== 'all') params.project_id = selectedProjectId;

        const res = await getMeetings(params);
        const list = (res as any).meetings || res.data?.meetings || (Array.isArray(res) ? res : []);
        setMeetings(list);
      } catch (err) {
        console.error('Failed to load meetings in mobile app:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [searchQuery, selectedProjectId]
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchMeetingsList(true);
  }, [fetchMeetingsList]);

  // Initial load
  useEffect(() => {
    fetchMeetingsList();
  }, [fetchMeetingsList]);

  // Re-fetch every time screen is focused (returning from background, other tab, or meeting room)
  useFocusEffect(
    useCallback(() => {
      fetchMeetingsList(true);
    }, [fetchMeetingsList])
  );

  // Load Projects for linkage filter
  useEffect(() => {
    fetchProjects()
      .then((res: any) => {
        if (res.success && res.data) {
          setProjectsList(Array.isArray(res.data) ? res.data : res.data.projects || []);
        }
      })
      .catch(() => {});
  }, []);

  // Filtered by Scope ("My Meetings" vs "All Company") and Active Tab
  const filteredMeetings = useMemo(() => {
    return meetings.filter((m) => {
      if (scope === 'my') {
        const isHost =
          (user?.id && m.host_id === user.id) ||
          (user?.email && m.host_email === user.email);
        if (!isHost) return false;
      }

      if (filterTab === 'live') {
        const isLive =
          m.status === 'live' ||
          (m.meeting_type === 'instant' && m.status !== 'ended' && m.status !== 'cancelled');
        if (!isLive) return false;
      }
      if (filterTab === 'scheduled') {
        if (m.status !== 'scheduled' || m.meeting_type === 'instant') return false;
      }
      if (filterTab === 'ended') {
        if (m.status !== 'ended' && m.status !== 'cancelled') return false;
      }

      if (selectedProjectId !== 'all' && String(m.project_id) !== String(selectedProjectId)) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesTitle = m.title?.toLowerCase().includes(q);
        const matchesRoom = m.room_code?.toLowerCase().includes(q);
        const matchesHost = m.host_name?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesRoom && !matchesHost) return false;
      }

      return true;
    });
  }, [meetings, scope, filterTab, selectedProjectId, searchQuery, user]);

  // Meeting Stats (Real-Time Badge Counters)
  const liveCount = useMemo(
    () =>
      meetings.filter(
        (m) =>
          m.status === 'live' ||
          (m.meeting_type === 'instant' && m.status !== 'ended' && m.status !== 'cancelled')
      ).length,
    [meetings]
  );
  const scheduledCount = useMemo(
    () => meetings.filter((m) => m.status === 'scheduled' && m.meeting_type !== 'instant').length,
    [meetings]
  );
  const endedCount = useMemo(
    () => meetings.filter((m) => m.status === 'ended' || m.status === 'cancelled').length,
    [meetings]
  );

  // Start Instant Meeting
  const handleStartInstant = async () => {
    try {
      setIsInstantCreating(true);
      const res = await createInstantMeeting({
        title: `${user?.name || user?.username || 'User'}'s Instant Meeting`,
        is_lobby_enabled: true,
      });

      const newMeeting = (res as any).meeting || res.data?.meeting;
      if (res.success && newMeeting) {
        // Request token to transition meeting status to 'live' on backend
        getMeetingToken(newMeeting.room_code).catch(() => {});
        fetchMeetingsList(true);
        // Immediately launch meeting room
        setActiveMeetingRoom({ ...newMeeting, status: 'live' });
      } else {
        Alert.alert('Notice', res.message || 'Failed to start instant meeting');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not start instant meeting');
    } finally {
      setIsInstantCreating(false);
    }
  };

  // Schedule Meeting Submission
  const handleScheduleSubmit = async () => {
    if (!scheduleTitle.trim()) {
      Alert.alert('Required', 'Please enter a meeting title');
      return;
    }

    try {
      setSubmittingSchedule(true);
      const scheduledStart = new Date(`${scheduleDate}T${scheduleTime}:00`);
      const res = await scheduleMeeting({
        title: scheduleTitle.trim(),
        description: scheduleDesc.trim() || undefined,
        scheduled_start: scheduledStart.toISOString(),
        duration_minutes: scheduleDuration,
        project_id: schedulerProjectId,
        is_lobby_enabled: isLobbyEnabled,
      });

      if (res.success) {
        Alert.alert('Success', 'Meeting scheduled successfully!');
        setIsSchedulerOpen(false);
        setScheduleTitle('');
        setScheduleDesc('');
        fetchMeetingsList();
      } else {
        Alert.alert('Notice', res.message || 'Failed to schedule meeting');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to schedule meeting');
    } finally {
      setSubmittingSchedule(false);
    }
  };

  // Copy Room Code / Share Link
  const handleCopyCode = (roomCode: string) => {
    Clipboard.setString(roomCode);
    Alert.alert('Copied', `Room Code ${roomCode} copied to clipboard!`);
  };

  // Cancel Meeting
  const handleCancelMeeting = (m: MeetingItem) => {
    Alert.alert('Cancel Meeting', `Are you sure you want to cancel "${m.title}"?`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel Meeting',
        style: 'destructive',
        onPress: async () => {
          try {
            await cancelMeeting(m.room_code);
            fetchMeetingsList();
          } catch {}
        },
      },
    ]);
  };

  // Open Whiteboard for meeting
  const handleOpenMeetingWhiteboard = (m: MeetingItem) => {
    setStudioMeetingId(m.id);
    setStudioTitle(`${m.title} - Whiteboard`);
    setFilterTab('whiteboard');
  };

  return (
    <View style={styles.screen}>
      <AppHeader
        title="Meetings & Whiteboard"
        onBackPress={() => navigation.goBack()}
        showBack
        rightElement={
          <TouchableOpacity
            style={styles.headerRefreshBtn}
            onPress={onRefresh}
            disabled={refreshing}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <RotateCcw size={18} color="#FFFFFF" strokeWidth={2.4} />
            )}
          </TouchableOpacity>
        }
      />

      {/* ─── ACTION BANNER & INSTANT LAUNCHER ────────────────────────────── */}
      <View style={styles.actionHeaderCard}>
        <View style={styles.actionHeaderTop}>
          <View style={styles.actionIconWrap}>
            <Video size={24} color="#FFFFFF" />
          </View>
          <View style={styles.actionTextCol}>
            <Text style={styles.actionHeaderTitle}>Studio & Conference</Text>
               <View style={styles.actionButtonsRow}>
          <TouchableOpacity
            style={[styles.instantBtn, isInstantCreating && styles.btnDisabled]}
            activeOpacity={0.8}
            onPress={handleStartInstant}
            disabled={isInstantCreating}
          >
            {isInstantCreating ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
                <Text style={styles.instantBtnText}>Instant Meeting</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.scheduleBtn}
            activeOpacity={0.8}
            onPress={() => setIsSchedulerOpen(true)}
          >
            <Calendar size={15} color="#17365D" />
            <Text style={styles.scheduleBtnText}>Schedule Meeting</Text>
          </TouchableOpacity>
        </View>
            {/* <Text style={styles.actionHeaderSubtitle}>
              Interactive meetings, video rooms & live whiteboard
            </Text> */}
          </View>
        </View>

     
      </View>

      {/* ─── SCOPE FILTER ROW & LIVE STATS ───────────────────────────────── */}
      <View style={styles.scopeStatsRow}>
        {/* Scope Selector: All vs My */}
        <View style={styles.scopeButtonGroup}>
          <TouchableOpacity
            style={[styles.scopeBtn, scope === 'all' && styles.scopeBtnActive]}
            onPress={() => setScope('all')}
          >
            <Text style={[styles.scopeBtnText, scope === 'all' && styles.scopeBtnTextActive]}>
              All Company
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.scopeBtn, scope === 'my' && styles.scopeBtnActive]}
            onPress={() => setScope('my')}
          >
            <Text style={[styles.scopeBtnText, scope === 'my' && styles.scopeBtnTextActive]}>
              My Meetings
            </Text>
          </TouchableOpacity>
        </View>

        {/* Live Badge Counter */}
        {liveCount > 0 && (
          <View style={styles.liveStatBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveStatText}>{liveCount} Live</Text>
          </View>
        )}
      </View>

      {/* ─── FILTER TABS & WHITEBOARD TAB ────────────────────────────────── */}
      <View style={styles.tabsContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsScroll}
        >
          <TouchableOpacity
            style={[styles.tabPill, filterTab === 'all' && styles.tabPillActive]}
            onPress={() => setFilterTab('all')}
          >
            <Layers size={13} color={filterTab === 'all' ? '#FFFFFF' : '#64748B'} />
            <Text style={[styles.tabPillText, filterTab === 'all' && styles.tabPillTextActive]}>
              All ({filteredMeetings.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabPill, filterTab === 'live' && styles.tabPillActive]}
            onPress={() => setFilterTab('live')}
          >
            <Radio size={13} color={filterTab === 'live' ? '#FFFFFF' : '#EF4444'} />
            <Text style={[styles.tabPillText, filterTab === 'live' && styles.tabPillTextActive]}>
              Live Now {liveCount > 0 ? `(${liveCount})` : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabPill, filterTab === 'scheduled' && styles.tabPillActive]}
            onPress={() => setFilterTab('scheduled')}
          >
            <Clock size={13} color={filterTab === 'scheduled' ? '#FFFFFF' : '#2563EB'} />
            <Text
              style={[
                styles.tabPillText,
                filterTab === 'scheduled' && styles.tabPillTextActive,
              ]}
            >
              Scheduled {scheduledCount > 0 ? `(${scheduledCount})` : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabPill, filterTab === 'ended' && styles.tabPillActive]}
            onPress={() => setFilterTab('ended')}
          >
            <CheckCircle2 size={13} color={filterTab === 'ended' ? '#FFFFFF' : '#64748B'} />
            <Text style={[styles.tabPillText, filterTab === 'ended' && styles.tabPillTextActive]}>
              Completed {endedCount > 0 ? `(${endedCount})` : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.tabPill,
              styles.tabPillWhiteboard,
              filterTab === 'whiteboard' && styles.tabPillWhiteboardActive,
            ]}
            onPress={() => {
              setStudioMeetingId(null);
              setStudioTitle('Whiteboard Studio');
              setFilterTab('whiteboard');
            }}
          >
            <PenTool size={13} color={filterTab === 'whiteboard' ? '#FFFFFF' : '#D97706'} />
            <Text
              style={[
                styles.tabPillText,
                styles.tabPillTextAmber,
                filterTab === 'whiteboard' && styles.tabPillTextActive,
              ]}
            >
              Whiteboard Studio
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* ─── MAIN CONTENT: WHITEBOARD STUDIO OR MEETINGS LIST ─────────────── */}
      {filterTab === 'whiteboard' ? (
        /* Standalone Whiteboard Studio with Full Canvas Tooling & Meeting Linker */
        <View style={styles.whiteboardStudioWrapper}>
          <View style={styles.studioMeetingSelectorBar}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.studioSelectorScroll}
            >
              <TouchableOpacity
                style={[
                  styles.studioSelectorChip,
                  !studioMeetingId && styles.studioSelectorChipActive,
                ]}
                onPress={() => {
                  setStudioMeetingId(null);
                  setStudioTitle('Whiteboard Studio');
                }}
              >
                <Sparkles size={12} color={!studioMeetingId ? '#FFFFFF' : '#D97706'} />
                <Text
                  style={[
                    styles.studioSelectorChipText,
                    !studioMeetingId && styles.studioSelectorChipTextActive,
                  ]}
                >
                  Blank Studio Canvas
                </Text>
              </TouchableOpacity>

              {meetings.map((m) => (
                <TouchableOpacity
                  key={m.id}
                  style={[
                    styles.studioSelectorChip,
                    studioMeetingId === m.id && styles.studioSelectorChipActive,
                  ]}
                  onPress={() => {
                    setStudioMeetingId(m.id);
                    setStudioTitle(`${m.title} - Whiteboard`);
                  }}
                >
                  <PenTool size={12} color={studioMeetingId === m.id ? '#FFFFFF' : '#475569'} />
                  <Text
                    style={[
                      styles.studioSelectorChipText,
                      studioMeetingId === m.id && styles.studioSelectorChipTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {m.title}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          <WhiteboardCanvas
            meetingId={studioMeetingId}
            meetingTitle={studioTitle}
            showHeader
            onSaveSuccess={() => fetchMeetingsList(true)}
          />
        </View>
      ) : (
        /* Meetings List */
        <ScrollView
          style={styles.listContainer}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[theme.colors.primary]}
              tintColor={theme.colors.primary}
            />
          }
        >
          {/* Search Bar */}
          <View style={styles.searchBar}>
            <Search size={16} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by meeting title or room code..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={() => fetchMeetingsList()}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <X size={15} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {/* Project Filter Chips (if projects exist) */}
          {projectsList.length > 0 && (
            <View style={styles.projectFilterRow}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.projectScroll}>
                <TouchableOpacity
                  style={[
                    styles.projectFilterChip,
                    selectedProjectId === 'all' && styles.projectFilterChipActive,
                  ]}
                  onPress={() => setSelectedProjectId('all')}
                >
                  <Text
                    style={[
                      styles.projectFilterChipText,
                      selectedProjectId === 'all' && styles.projectFilterChipTextActive,
                    ]}
                  >
                    All Projects
                  </Text>
                </TouchableOpacity>

                {projectsList.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[
                      styles.projectFilterChip,
                      selectedProjectId === p.id && styles.projectFilterChipActive,
                    ]}
                    onPress={() => setSelectedProjectId(p.id)}
                  >
                    <Text
                      style={[
                        styles.projectFilterChipText,
                        selectedProjectId === p.id && styles.projectFilterChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {p.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Content Loading / Empty / Cards */}
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
              <Text style={styles.loadingText}>Loading conference studio...</Text>
            </View>
          ) : filteredMeetings.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <VideoOff size={32} color="#94A3B8" />
              </View>
              <Text style={styles.emptyTitle}>No Meetings Found</Text>
              <Text style={styles.emptySubtitle}>
                {searchQuery
                  ? 'No meetings match your current search query.'
                  : 'Start an instant meeting with your team or schedule one in advance.'}
              </Text>
              <TouchableOpacity style={styles.emptyActionBtn} onPress={handleStartInstant}>
                <Plus size={15} color="#FFFFFF" />
                <Text style={styles.emptyActionText}>Start Instant Meeting</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredMeetings.map((m) => {
              const isLive = m.status === 'live';
              const isScheduled = m.status === 'scheduled';
              const isEnded = m.status === 'ended';
              const isHostOfMeeting =
                (user?.id && m.host_id === user.id) ||
                (user?.email && m.host_email === user.email);

              return (
                <View key={m.id} style={styles.meetingCard}>
                  {/* Top Status & Room Code */}
                  <View style={styles.cardHeader}>
                    {isLive && (
                      <View style={styles.liveBadge}>
                        <View style={styles.liveDot} />
                        <Text style={styles.liveBadgeText}>LIVE NOW</Text>
                      </View>
                    )}
                    {isScheduled && (
                      <View style={styles.scheduledBadge}>
                        <Clock size={11} color="#2563EB" />
                        <Text style={styles.scheduledBadgeText}>
                          {m.meeting_type === 'instant' ? 'Green Room' : 'Scheduled'}
                        </Text>
                      </View>
                    )}
                    {isEnded && (
                      <View style={styles.endedBadge}>
                        <CheckCircle2 size={11} color="#64748B" />
                        <Text style={styles.endedBadgeText}>Completed</Text>
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.roomCodePill}
                      onPress={() => handleCopyCode(m.room_code)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.roomCodeText}>{m.room_code}</Text>
                      <Copy size={11} color="#475569" />
                    </TouchableOpacity>
                  </View>

                  {/* Title & Description */}
                  <Text style={styles.cardTitle}>{m.title}</Text>
                  {m.description ? (
                    <Text style={styles.cardDescription} numberOfLines={2}>
                      {m.description}
                    </Text>
                  ) : null}

                  {/* Tags (Project, Task) */}
                  {(m.project_name || m.task_name) && (
                    <View style={styles.tagsRow}>
                      {m.project_name && (
                        <View style={styles.projectTag}>
                          <Text style={styles.projectTagText} numberOfLines={1}>
                            📁 {m.project_name}
                          </Text>
                        </View>
                      )}
                      {m.task_name && (
                        <View style={styles.taskTag}>
                          <Text style={styles.taskTagText} numberOfLines={1}>
                            ✓ {m.task_name}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Host & Date info */}
                  <View style={styles.hostDateRow}>
                    <View style={styles.hostWrap}>
                      <View
                        style={[
                          styles.hostAvatar,
                          isHostOfMeeting && styles.hostAvatarMine,
                        ]}
                      >
                        <Text style={styles.hostAvatarText}>
                          {(m.host_name || 'H').charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <Text style={styles.hostNameText} numberOfLines={1}>
                        {m.host_name || 'Host'} {isHostOfMeeting ? '(You)' : ''}
                      </Text>
                    </View>

                    <Text style={styles.dateText}>
                      {m.scheduled_start
                        ? new Date(m.scheduled_start).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Instant Session'}
                    </Text>
                  </View>

                  {/* Bottom Actions Row */}
                  <View style={styles.cardFooter}>
                    <TouchableOpacity
                      style={styles.cardFooterActionBtn}
                      onPress={() => handleCopyCode(m.room_code)}
                    >
                      <Share2 size={13} color="#475569" />
                      <Text style={styles.cardFooterActionText}>Share</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.cardFooterActionBtn}
                      onPress={() => handleOpenMeetingWhiteboard(m)}
                    >
                      <PenTool size={13} color="#D97706" />
                      <Text style={[styles.cardFooterActionText, styles.textAmber]}>
                        Whiteboard
                      </Text>
                    </TouchableOpacity>

                    {/* Join / Summary Button */}
                    <TouchableOpacity
                      style={[
                        styles.cardPrimaryBtn,
                        isLive && styles.cardPrimaryBtnLive,
                        isEnded && styles.cardPrimaryBtnEnded,
                      ]}
                      onPress={() => {
                        if (isEnded) {
                          setSummaryMeetingId(m.id);
                        } else {
                          setActiveMeetingRoom(m);
                        }
                      }}
                    >
                      <Text style={styles.cardPrimaryBtnText}>
                        {isLive ? 'Join Live' : isEnded ? 'Summary' : 'Enter Room'}
                      </Text>
                    </TouchableOpacity>

                    {/* Cancel button if host & scheduled */}
                    {isHostOfMeeting && isScheduled && (
                      <TouchableOpacity
                        style={styles.cancelIconBtn}
                        onPress={() => handleCancelMeeting(m)}
                      >
                        <Trash2 size={14} color="#EF4444" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* ─── LIVE MEETING ROOM MODAL (AUDIO, VIDEO, WHITEBOARD, CHAT, NOTES) ─── */}
      <MeetingRoomModal
        visible={!!activeMeetingRoom}
        meeting={activeMeetingRoom}
        onClose={(didEnd) => {
          setActiveMeetingRoom(null);
          fetchMeetingsList(true);
        }}
      />

      {/* ─── POST-MEETING SUMMARY MODAL (OVERVIEW, NOTES, WHITEBOARD VIEWER) ─── */}
      <MeetingSummaryModal
        visible={!!summaryMeetingId}
        meetingId={summaryMeetingId}
        onClose={() => setSummaryMeetingId(null)}
        onOpenWhiteboardStudio={(wb) => {
          if (summaryMeetingId) {
            setStudioMeetingId(summaryMeetingId);
            setStudioTitle(wb?.title || 'Meeting Whiteboard');
            setFilterTab('whiteboard');
          }
        }}
      />

      {/* ─── SCHEDULE MEETING MODAL ───────────────────────────────────────── */}
      <Modal
        visible={isSchedulerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsSchedulerOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalHeaderTitle}>Schedule Meeting</Text>
                <Text style={styles.modalHeaderSubtitle}>
                  Set date, duration & project linkage
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsSchedulerOpen(false)}
                style={styles.modalCloseBtn}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalForm} contentContainerStyle={styles.modalFormContent}>
              <Text style={styles.formLabel}>
                Meeting Title <Text style={styles.requiredAsterisk}>*</Text>
              </Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Architecture Sync & Sprint Planning"
                placeholderTextColor="#94A3B8"
                value={scheduleTitle}
                onChangeText={setScheduleTitle}
              />

              <Text style={styles.formLabel}>Agenda & Description</Text>
              <TextInput
                style={[styles.formInput, styles.formTextArea]}
                placeholder="Key topics, review points..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={3}
                value={scheduleDesc}
                onChangeText={setScheduleDesc}
              />

              <View style={styles.formRow}>
                <View style={styles.formCol}>
                  <DateTimePickerField
                    label="Date"
                    labelStyle={styles.formLabel}
                    mode="date"
                    value={scheduleDate}
                    onChange={setScheduleDate}
                    placeholder="YYYY-MM-DD"
                    containerStyle={{ marginBottom: 0 }}
                  />
                </View>
                <View style={styles.formCol}>
                  <DateTimePickerField
                    label="Time"
                    labelStyle={styles.formLabel}
                    mode="time"
                    value={scheduleTime}
                    onChange={setScheduleTime}
                    placeholder="HH:mm"
                    containerStyle={{ marginBottom: 0 }}
                  />
                </View>
              </View>

              <Text style={styles.formLabel}>Duration (Minutes)</Text>
              <View style={styles.durationRow}>
                {[15, 30, 45, 60, 90, 120].map((d) => (
                  <TouchableOpacity
                    key={d}
                    style={[
                      styles.durationPill,
                      scheduleDuration === d && styles.durationPillActive,
                    ]}
                    onPress={() => setScheduleDuration(d)}
                  >
                    <Text
                      style={[
                        styles.durationPillText,
                        scheduleDuration === d && styles.durationPillTextActive,
                      ]}
                    >
                      {d}m
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.formLabel}>Link Project</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.projectPickRow}>
                <TouchableOpacity
                  style={[
                    styles.projectPickChip,
                    schedulerProjectId === undefined && styles.projectPickChipActive,
                  ]}
                  onPress={() => setSchedulerProjectId(undefined)}
                >
                  <Text
                    style={[
                      styles.projectPickText,
                      schedulerProjectId === undefined && styles.projectPickTextActive,
                    ]}
                  >
                    None
                  </Text>
                </TouchableOpacity>
                {projectsList.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    style={[
                      styles.projectPickChip,
                      schedulerProjectId === p.id && styles.projectPickChipActive,
                    ]}
                    onPress={() => setSchedulerProjectId(p.id)}
                  >
                    <Text
                      style={[
                        styles.projectPickText,
                        schedulerProjectId === p.id && styles.projectPickTextActive,
                      ]}
                    >
                      {p.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Lobby Toggle */}
              <TouchableOpacity
                style={styles.toggleRow}
                onPress={() => setIsLobbyEnabled(!isLobbyEnabled)}
                activeOpacity={0.8}
              >
                <View style={styles.toggleTextGroup}>
                  <Text style={styles.toggleTitle}>Enable Waiting Room / Lobby</Text>
                  <Text style={styles.toggleSubtitle}>
                    Host admits participants individually
                  </Text>
                </View>
                <View style={[styles.toggleSwitch, isLobbyEnabled && styles.toggleSwitchActive]}>
                  <View style={[styles.toggleThumb, isLobbyEnabled && styles.toggleThumbActive]} />
                </View>
              </TouchableOpacity>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsSchedulerOpen(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalSubmitBtn, submittingSchedule && styles.btnDisabled]}
                onPress={handleScheduleSubmit}
                disabled={submittingSchedule}
              >
                {submittingSchedule ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>Schedule Meeting</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  headerRefreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  actionHeaderCard: {
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  actionHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  actionIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  actionTextCol: {
    flex: 1,
  },
  actionHeaderTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  actionHeaderSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  instantBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#059669',
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
  },
  instantBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
  },
  scheduleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 6,
  },
  scheduleBtnText: {
    color: '#17365D',
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  scopeStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 14,
  },
  scopeButtonGroup: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 3,
  },
  scopeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
  },
  scopeBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  scopeBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  scopeBtnTextActive: {
    color: '#0F172A',
    fontWeight: theme.typography.weights.bold,
  },
  liveStatBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 5,
  },
  liveStatText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#DC2626',
  },
  tabsContainer: {
    marginTop: 10,
    marginBottom: 8,
  },
  tabsScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  tabPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  tabPillWhiteboard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  tabPillWhiteboardActive: {
    backgroundColor: '#D97706',
    borderColor: '#D97706',
  },
  tabPillText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  tabPillTextActive: {
    color: '#FFFFFF',
  },
  tabPillTextAmber: {
    color: '#B45309',
  },
  whiteboardStudioWrapper: {
    flex: 1,
  },
  studioMeetingSelectorBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 8,
  },
  studioSelectorScroll: {
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  studioSelectorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    gap: 6,
  },
  studioSelectorChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  studioSelectorChipText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
    maxWidth: 160,
  },
  studioSelectorChipTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  listContainer: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    padding: 0,
  },
  projectFilterRow: {
    marginBottom: 12,
  },
  projectScroll: {
    gap: 6,
  },
  projectFilterChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  projectFilterChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  projectFilterChipText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: theme.typography.weights.medium,
  },
  projectFilterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  loadingContainer: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 8,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 10,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
    marginTop: 16,
    gap: 6,
  },
  emptyActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
  },
  meetingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 5,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 4,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#DC2626',
  },
  liveBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#DC2626',
  },
  scheduledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 4,
  },
  scheduledBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#2563EB',
  },
  endedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 4,
  },
  endedBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#64748B',
  },
  roomCodePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 4,
  },
  roomCodeText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#334155',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  cardDescription: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 3,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  projectTag: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  projectTagText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.semibold,
    color: '#4338CA',
  },
  taskTag: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  taskTagText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.semibold,
    color: '#047857',
  },
  hostDateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  hostWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hostAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hostAvatarMine: {
    backgroundColor: '#059669',
  },
  hostAvatarText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  hostNameText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.medium,
    color: '#334155',
    maxWidth: 140,
  },
  dateText: {
    fontSize: 11,
    color: '#64748B',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cardFooterActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 34,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginRight: 6,
    gap: 4,
  },
  cardFooterActionText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  textAmber: {
    color: '#D97706',
  },
  cardPrimaryBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 34,
    backgroundColor: '#2563EB',
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  cardPrimaryBtnLive: {
    backgroundColor: '#DC2626',
  },
  cardPrimaryBtnEnded: {
    backgroundColor: '#64748B',
  },
  cardPrimaryBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  cancelIconBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    marginLeft: 6,
  },

  /* Modal Styles */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalHeaderTitle: {
    fontSize: 17,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  modalHeaderSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 6,
  },
  modalForm: {
    maxHeight: 460,
  },
  modalFormContent: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: theme.typography.weights.bold,
    color: '#334155',
    marginBottom: 6,
    marginTop: 10,
    textTransform: 'uppercase',
  },
  requiredAsterisk: {
    color: '#EF4444',
  },
  formInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  formTextArea: {
    height: 70,
    textAlignVertical: 'top',
  },
  formRow: {
    flexDirection: 'row',
    gap: 12,
  },
  formCol: {
    flex: 1,
  },
  durationRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  durationPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  durationPillActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  durationPillText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#475569',
  },
  durationPillTextActive: {
    color: '#FFFFFF',
  },
  projectPickRow: {
    gap: 8,
    paddingVertical: 4,
  },
  projectPickChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  projectPickChipActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  projectPickText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: theme.typography.weights.medium,
  },
  projectPickTextActive: {
    color: '#FFFFFF',
    fontWeight: theme.typography.weights.bold,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  toggleTextGroup: {
    flex: 1,
    marginRight: 10,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#0F172A',
  },
  toggleSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  toggleSwitch: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#CBD5E1',
    padding: 2,
    justifyContent: 'center',
  },
  toggleSwitchActive: {
    backgroundColor: '#2563EB',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  toggleThumbActive: {
    alignSelf: 'flex-end',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 10,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  modalSubmitBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
});
