import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  Clipboard,
  Alert,
} from 'react-native';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import {
  X,
  Calendar,
  Clock,
  User,
  Users,
  FileText,
  PenTool,
  Copy,
  CheckCircle2,
  Folder,
  Layers,
} from 'lucide-react-native';
import { getMeetingSummary, MeetingSummaryData } from '../../api/meetingApi';
import { theme } from '../../constants/theme';

interface MeetingSummaryModalProps {
  visible: boolean;
  meetingId: number | null;
  onClose: () => void;
  onOpenWhiteboardStudio?: (data: any) => void;
}

export const MeetingSummaryModal: React.FC<MeetingSummaryModalProps> = ({
  visible,
  meetingId,
  onClose,
  onOpenWhiteboardStudio,
}) => {
  const [loading, setLoading] = useState(true);
  const [summaryData, setSummaryData] = useState<MeetingSummaryData | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'notes' | 'whiteboard'>('overview');

  useEffect(() => {
    if (visible && meetingId) {
      fetchSummary(meetingId);
    } else {
      setSummaryData(null);
    }
  }, [visible, meetingId]);

  const fetchSummary = async (id: number) => {
    try {
      setLoading(true);
      const res = await getMeetingSummary(id);
      const summary = (res as any).summary || res.data?.summary;
      if (res.success && summary) {
        setSummaryData(summary);
      }
    } catch {
      // Error handling
    } finally {
      setLoading(false);
    }
  };

  const handleCopySummary = () => {
    if (!summaryData) return;
    const m = summaryData.meeting;
    const text = `Meeting Summary: ${m.title}\nRoom Code: ${m.room_code}\nDate: ${
      m.actual_start || m.scheduled_start || 'N/A'
    }\nDuration: ${m.duration_minutes || 30} mins\nHost: ${m.host_name || 'Host'}`;
    Clipboard.setString(text);
    Alert.alert('Copied', 'Meeting summary copied to clipboard');
  };

  // Parse saved whiteboard paths
  const parsedWhiteboardElements = React.useMemo(() => {
    if (!summaryData?.whiteboard?.canvas_data) return [];
    try {
      const parsed = JSON.parse(summaryData.whiteboard.canvas_data);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [summaryData]);

  if (!visible) return null;

  const meeting = summaryData?.meeting;
  const participants = summaryData?.participants || [];
  const notes = summaryData?.notes;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <View style={styles.statusRow}>
                <View style={styles.completedBadge}>
                  <CheckCircle2 size={12} color="#059669" />
                  <Text style={styles.completedBadgeText}>COMPLETED</Text>
                </View>
                <Text style={styles.roomCodePillText}>
                  {meeting?.room_code || 'ROOM'}
                </Text>
              </View>
              <Text style={styles.meetingTitleText} numberOfLines={1}>
                {meeting?.title || 'Meeting Summary'}
              </Text>
            </View>

            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Tab Selector */}
          <View style={styles.tabsRow}>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'overview' && styles.tabBtnActive]}
              onPress={() => setActiveTab('overview')}
            >
              <Layers size={14} color={activeTab === 'overview' ? '#2563EB' : '#64748B'} />
              <Text style={[styles.tabBtnText, activeTab === 'overview' && styles.tabBtnTextActive]}>
                Overview
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'notes' && styles.tabBtnActive]}
              onPress={() => setActiveTab('notes')}
            >
              <FileText size={14} color={activeTab === 'notes' ? '#2563EB' : '#64748B'} />
              <Text style={[styles.tabBtnText, activeTab === 'notes' && styles.tabBtnTextActive]}>
                Notes & Minutes
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'whiteboard' && styles.tabBtnActive]}
              onPress={() => setActiveTab('whiteboard')}
            >
              <PenTool size={14} color={activeTab === 'whiteboard' ? '#2563EB' : '#64748B'} />
              <Text style={[styles.tabBtnText, activeTab === 'whiteboard' && styles.tabBtnTextActive]}>
                Whiteboard
              </Text>
            </TouchableOpacity>
          </View>

          {/* Body Content */}
          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
              <Text style={styles.loadingText}>Fetching meeting records...</Text>
            </View>
          ) : !summaryData ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Summary not available for this session.</Text>
            </View>
          ) : (
            <ScrollView style={styles.contentScroll} contentContainerStyle={styles.contentPadding}>
              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <View style={styles.tabSection}>
                  {/* Key Stats Grid */}
                  <View style={styles.statsGrid}>
                    <View style={styles.statCard}>
                      <Calendar size={16} color="#2563EB" />
                      <Text style={styles.statLabel}>Date</Text>
                      <Text style={styles.statValue}>
                        {meeting?.actual_start
                          ? new Date(meeting.actual_start).toLocaleDateString([], {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : 'Recent'}
                      </Text>
                    </View>

                    <View style={styles.statCard}>
                      <Clock size={16} color="#059669" />
                      <Text style={styles.statLabel}>Duration</Text>
                      <Text style={styles.statValue}>
                        {meeting?.duration_minutes ? `${meeting.duration_minutes} mins` : '30 mins'}
                      </Text>
                    </View>

                    <View style={styles.statCard}>
                      <Users size={16} color="#8B5CF6" />
                      <Text style={styles.statLabel}>Attendees</Text>
                      <Text style={styles.statValue}>{Math.max(1, participants.length)}</Text>
                    </View>
                  </View>

                  {/* Host and Project info */}
                  <View style={styles.infoCard}>
                    <View style={styles.infoRow}>
                      <User size={16} color="#64748B" />
                      <View style={styles.infoTextCol}>
                        <Text style={styles.infoRowLabel}>Host</Text>
                        <Text style={styles.infoRowValue}>
                          {meeting?.host_name || 'Meeting Host'} {meeting?.host_email ? `(${meeting.host_email})` : ''}
                        </Text>
                      </View>
                    </View>

                    {meeting?.project_name ? (
                      <View style={[styles.infoRow, styles.infoRowBorder]}>
                        <Folder size={16} color="#2563EB" />
                        <View style={styles.infoTextCol}>
                          <Text style={styles.infoRowLabel}>Linked Project</Text>
                          <Text style={styles.infoRowValue}>{meeting.project_name}</Text>
                        </View>
                      </View>
                    ) : null}

                    {meeting?.description ? (
                      <View style={[styles.infoRow, styles.infoRowBorder]}>
                        <FileText size={16} color="#D97706" />
                        <View style={styles.infoTextCol}>
                          <Text style={styles.infoRowLabel}>Agenda / Description</Text>
                          <Text style={styles.infoRowValue}>{meeting.description}</Text>
                        </View>
                      </View>
                    ) : null}
                  </View>

                  {/* Participants List */}
                  <Text style={styles.sectionHeaderTitle}>Attendees List</Text>
                  <View style={styles.participantsContainer}>
                    {participants.length === 0 ? (
                      <View style={styles.participantRow}>
                        <View style={styles.participantAvatar}>
                          <Text style={styles.participantAvatarText}>H</Text>
                        </View>
                        <View style={styles.participantTextCol}>
                          <Text style={styles.participantName}>
                            {meeting?.host_name || 'Host (Organizer)'}
                          </Text>
                          <Text style={styles.participantRole}>Host</Text>
                        </View>
                      </View>
                    ) : (
                      participants.map((p, idx) => (
                        <View key={p.id || idx} style={styles.participantRow}>
                          <View
                            style={[
                              styles.participantAvatar,
                              p.role === 'host' && styles.participantAvatarHost,
                            ]}
                          >
                            <Text style={styles.participantAvatarText}>
                              {(p.name || p.username || 'U').charAt(0).toUpperCase()}
                            </Text>
                          </View>
                          <View style={styles.participantTextCol}>
                            <Text style={styles.participantName}>
                              {p.name || p.username || 'Participant'}
                            </Text>
                            <Text style={styles.participantRole}>
                              {p.role === 'host' ? 'Host' : 'Participant'} • {p.status || 'Attended'}
                            </Text>
                          </View>
                        </View>
                      ))
                    )}
                  </View>
                </View>
              )}

              {/* TAB 2: NOTES & MINUTES */}
              {activeTab === 'notes' && (
                <View style={styles.tabSection}>
                  {notes?.notes_content ? (
                    <View style={styles.notesCard}>
                      <Text style={styles.notesCardTitle}>Collaborative Meeting Notes</Text>
                      <Text style={styles.notesCardBody}>{notes.notes_content}</Text>

                      {notes.action_items ? (
                        <>
                          <View style={styles.notesDivider} />
                          <Text style={styles.actionItemsTitle}>Action Items</Text>
                          <Text style={styles.notesCardBody}>{notes.action_items}</Text>
                        </>
                      ) : null}
                    </View>
                  ) : (
                    <View style={styles.emptyTabCard}>
                      <FileText size={32} color="#CBD5E1" />
                      <Text style={styles.emptyTabTitle}>No Notes Recorded</Text>
                      <Text style={styles.emptyTabSubtitle}>
                        No written minutes or action items were saved during this meeting session.
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {/* TAB 3: WHITEBOARD PREVIEW */}
              {activeTab === 'whiteboard' && (
                <View style={styles.tabSection}>
                  {parsedWhiteboardElements.length > 0 ? (
                    <View style={styles.whiteboardViewerBox}>
                      <View style={styles.whiteboardViewerHeader}>
                        <Text style={styles.whiteboardViewerTitle}>
                          {summaryData.whiteboard?.title || 'Saved Whiteboard Artwork'}
                        </Text>
                        {onOpenWhiteboardStudio && (
                          <TouchableOpacity
                            style={styles.openInStudioBtn}
                            onPress={() => {
                              onClose();
                              onOpenWhiteboardStudio(summaryData.whiteboard);
                            }}
                          >
                            <Text style={styles.openInStudioBtnText}>Open in Studio</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {/* SVG Viewer Frame */}
                      <View style={styles.whiteboardSvgFrame}>
                        <Svg style={StyleSheet.absoluteFill}>
                          {parsedWhiteboardElements.map((item: any, i: number) => {
                            if (item.type === 'path' && item.d) {
                              return (
                                <Path
                                  key={`wb-p-${i}`}
                                  d={item.d}
                                  stroke={item.color || '#2563EB'}
                                  strokeWidth={item.strokeWidth || 3}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  fill="none"
                                  opacity={item.opacity || 1}
                                />
                              );
                            }
                            if (item.type === 'rect') {
                              return (
                                <Rect
                                  key={`wb-r-${i}`}
                                  x={item.x}
                                  y={item.y}
                                  width={item.width}
                                  height={item.height}
                                  stroke={item.color || '#2563EB'}
                                  strokeWidth={item.strokeWidth || 2}
                                  fill={item.color || '#2563EB'}
                                  fillOpacity={0.08}
                                  rx={6}
                                />
                              );
                            }
                            if (item.type === 'circle') {
                              return (
                                <Circle
                                  key={`wb-c-${i}`}
                                  cx={item.x}
                                  cy={item.y}
                                  r={item.width || 20}
                                  stroke={item.color || '#2563EB'}
                                  strokeWidth={item.strokeWidth || 2}
                                  fill={item.color || '#2563EB'}
                                  fillOpacity={0.08}
                                />
                              );
                            }
                            return null;
                          })}
                        </Svg>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.emptyTabCard}>
                      <PenTool size={32} color="#CBD5E1" />
                      <Text style={styles.emptyTabTitle}>No Whiteboard Artwork</Text>
                      <Text style={styles.emptyTabSubtitle}>
                        No drawings or diagrams were saved for this meeting.
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </ScrollView>
          )}

          {/* Footer Actions */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.copySummaryBtn} onPress={handleCopySummary}>
              <Copy size={15} color="#334155" />
              <Text style={styles.copySummaryBtnText}>Copy Summary</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.doneBtn} onPress={onClose}>
              <Text style={styles.doneBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    height: '85%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerTitleGroup: {
    flex: 1,
    paddingRight: 10,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  completedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 4,
  },
  completedBadgeText: {
    fontSize: 10,
    fontWeight: theme.typography.weights.heavy,
    color: '#059669',
  },
  roomCodePillText: {
    fontSize: 11,
    color: '#64748B',
    fontFamily: 'monospace',
  },
  meetingTitleText: {
    fontSize: 18,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  closeBtn: {
    padding: 6,
  },
  tabsRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 6,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: {
    borderBottomColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#64748B',
  },
  tabBtnTextActive: {
    color: '#2563EB',
    fontWeight: theme.typography.weights.bold,
  },
  contentScroll: {
    flex: 1,
  },
  contentPadding: {
    padding: 20,
  },
  tabSection: {
    gap: 16,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    gap: 4,
  },
  statLabel: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: theme.typography.weights.medium,
  },
  statValue: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  infoCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 14,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 6,
  },
  infoRowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    marginTop: 6,
    paddingTop: 10,
  },
  infoTextCol: {
    flex: 1,
  },
  infoRowLabel: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: theme.typography.weights.bold,
    textTransform: 'uppercase',
  },
  infoRowValue: {
    fontSize: 13,
    color: '#1E293B',
    fontWeight: theme.typography.weights.medium,
    marginTop: 2,
  },
  sectionHeaderTitle: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 6,
  },
  participantsContainer: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 8,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    gap: 10,
  },
  participantAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#3B82F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  participantAvatarHost: {
    backgroundColor: '#10B981',
  },
  participantAvatarText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
  participantTextCol: {
    flex: 1,
  },
  participantName: {
    fontSize: 13,
    fontWeight: theme.typography.weights.semibold,
    color: '#0F172A',
  },
  participantRole: {
    fontSize: 11,
    color: '#64748B',
  },
  notesCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 16,
    padding: 16,
  },
  notesCardTitle: {
    fontSize: 14,
    fontWeight: theme.typography.weights.bold,
    color: '#92400E',
    marginBottom: 8,
  },
  notesCardBody: {
    fontSize: 13,
    color: '#78350F',
    lineHeight: 20,
  },
  notesDivider: {
    height: 1,
    backgroundColor: '#FDE68A',
    marginVertical: 12,
  },
  actionItemsTitle: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#92400E',
    marginBottom: 6,
  },
  emptyTabCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTabTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    marginTop: 10,
  },
  emptyTabSubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  whiteboardViewerBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  whiteboardViewerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  whiteboardViewerTitle: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
  },
  openInStudioBtn: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  openInStudioBtnText: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: '#2563EB',
  },
  whiteboardSvgFrame: {
    width: '100%',
    height: 260,
    backgroundColor: '#FFFFFF',
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 10,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
  },
  emptyText: {
    fontSize: 13,
    color: '#64748B',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  copySummaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  copySummaryBtnText: {
    fontSize: 12,
    fontWeight: theme.typography.weights.semibold,
    color: '#334155',
  },
  doneBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 10,
  },
  doneBtnText: {
    fontSize: 13,
    fontWeight: theme.typography.weights.bold,
    color: '#FFFFFF',
  },
});
