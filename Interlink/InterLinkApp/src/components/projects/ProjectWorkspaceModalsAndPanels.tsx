import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pick, types } from '@react-native-documents/picker';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Coins,
  ExternalLink,
  FileText,
  Mail,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Send,
  Shield,
  Trash2,
  TrendingUp,
  UploadCloud,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react-native';
import {
  addProjectMemberApi,
  createProjectBaselineApi,
  deleteProjectDocumentApi,
  emailProjectMembersApi,
  fetchProjectById,
  fetchProjectDocuments,
  fetchProjectGantt,
  fetchProjectMembers,
  fetchProjectMetadata,
  fetchProjectReport,
  ProjectDetailData,
  ProjectDocument,
  ProjectGanttData,
  ProjectItem,
  ProjectMember,
  ProjectMetadataUser,
  ProjectReportData,
  removeProjectMemberApi,
  updateProjectApi,
  uploadProjectDocumentApi,
} from '../../api/projectApi';
import { MeetingItem } from '../../api/meetingApi';
import { getApiBaseUrl, resolveTenantMediaUrl } from '../../api/apiClient';
import { DateTimePickerField } from '../common/DateTimePickerField';

const fmtCurr = (v: number | string | undefined, currency = 'INR') => {
  const num = Number(v) || 0;
  const sym =
    currency === 'USD'
      ? '$'
      : currency === 'EUR'
      ? '€'
      : currency === 'GBP'
      ? '£'
      : '₹';
  return `${sym}${num.toLocaleString()}`;
};

const fmtDate = (d?: string | null) => {
  if (!d) return '—';
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? String(d) : parsed.toLocaleDateString();
};

const DOC_CATEGORIES = [
  { value: 'general', label: 'General Asset' },
  { value: 'brief', label: 'Project Brief' },
  { value: 'contract', label: 'Contract / SOW' },
  { value: 'architecture', label: 'Architecture / Spec' },
  { value: 'report', label: 'Status Report' },
  { value: 'meeting_notes', label: 'Meeting Notes' },
];

// ─── 1. ENHANCED GANTT & BASELINE PANEL ──────────────────────────────────────
export const ProjectGanttPanel: React.FC<{
  projectId: number | string;
  canFreezeBaseline: boolean;
  refreshSignal?: number;
  onUpdated?: () => void;
}> = ({ projectId, canFreezeBaseline, refreshSignal = 0, onUpdated }) => {
  const [loading, setLoading] = useState(true);
  const [freezing, setFreezing] = useState(false);
  const [showBaseline, setShowBaseline] = useState(true);
  const [gantt, setGantt] = useState<ProjectGanttData | null>(null);

  const loadGantt = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchProjectGantt(projectId);
      if (res.success && res.data) setGantt(res.data);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadGantt();
  }, [loadGantt, refreshSignal]);

  const handleFreezeBaseline = async () => {
    setFreezing(true);
    try {
      const res = await createProjectBaselineApi(projectId, {
        name: `Baseline (${new Date().toLocaleDateString()})`,
      });
      if (res.success) {
        Alert.alert('Baseline Frozen', res.message || 'Schedule baseline saved.');
        await loadGantt();
        onUpdated?.();
      } else {
        Alert.alert('Error', res.message || 'Could not freeze baseline.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not freeze baseline.');
    } finally {
      setFreezing(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loaderBox}>
        <ActivityIndicator size="small" color="#17365D" />
        <Text style={styles.loaderText}>Loading Gantt & baseline...</Text>
      </View>
    );
  }

  const phases = gantt?.phases || [];
  const tasks = gantt?.tasks || [];
  const milestones = gantt?.milestones || [];
  const latestBaseline = gantt?.latestBaseline;
  const proj = gantt?.project;

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>Gantt & Schedule Baseline</Text>
          <Text style={styles.subText}>
            {fmtDate(proj?.start_date)} → {fmtDate(proj?.end_date)}
            {latestBaseline ? ` • Baseline: ${fmtDate(latestBaseline.created_at)}` : ''}
          </Text>
        </View>
        {canFreezeBaseline ? (
          <TouchableOpacity
            disabled={freezing}
            onPress={handleFreezeBaseline}
            style={styles.outlineBtn}
          >
            <Camera size={13} color="#17365D" />
            <Text style={styles.outlineBtnText}>
              {freezing ? 'Saving...' : 'Freeze Baseline'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.subLabel}>Show Baseline Comparison</Text>
        <Switch value={showBaseline} onValueChange={setShowBaseline} />
      </View>

      {phases.length === 0 && tasks.length === 0 && milestones.length === 0 ? (
        <Text style={styles.emptyText}>No phases, tasks, or milestones scheduled yet.</Text>
      ) : (
        <View style={{ gap: 10 }}>
          {phases.map((ph) => {
            const pTasks = tasks.filter((t) => Number(t.phase_id) === Number(ph.id));
            return (
              <View key={ph.id} style={styles.ganttGroup}>
                <View style={styles.ganttPhaseHead}>
                  <Text style={styles.ganttPhaseName}>{ph.name}</Text>
                  <Text style={styles.ganttDates}>
                    {fmtDate(ph.start_date)} → {fmtDate(ph.end_date)}
                  </Text>
                </View>
                {pTasks.map((t) => (
                  <GanttTaskRow key={t.id} task={t} showBaseline={showBaseline} />
                ))}
              </View>
            );
          })}

          {tasks.filter((t) => !t.phase_id).length > 0 ? (
            <View style={styles.ganttGroup}>
              <Text style={styles.ganttPhaseName}>Project Tasks</Text>
              {tasks
                .filter((t) => !t.phase_id)
                .map((t) => (
                  <GanttTaskRow key={t.id} task={t} showBaseline={showBaseline} />
                ))}
            </View>
          ) : null}

          {milestones.length > 0 ? (
            <View style={styles.ganttGroup}>
              <Text style={styles.ganttPhaseName}>Milestone Gates</Text>
              {milestones.map((m) => (
                <View key={m.id} style={styles.msPinRow}>
                  <Text style={styles.msPinTitle}>◆ {m.title}</Text>
                  <Text style={styles.ganttDates}>
                    {fmtDate(m.due_date)} ({m.status || 'pending'})
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
};

const GanttTaskRow: React.FC<{ task: any; showBaseline: boolean }> = ({
  task,
  showBaseline,
}) => {
  const pct =
    task.status === 'done' || task.status === 'completed'
      ? 100
      : task.status === 'in_progress'
      ? 55
      : task.status === 'review'
      ? 85
      : 15;
  const barColor =
    pct === 100 ? '#10B981' : task.status === 'blocked' ? '#EF4444' : '#2878C7';

  return (
    <View style={styles.ganttTaskCard}>
      <View style={styles.ganttTaskTop}>
        <Text style={styles.ganttTaskTitle} numberOfLines={1}>
          #{task.task_code} {task.title}
        </Text>
        <Text style={[styles.ganttPct, { color: barColor }]}>{pct}%</Text>
      </View>
      <View style={styles.ganttTrack}>
        <View style={[styles.ganttFill, { width: `${pct}%`, backgroundColor: barColor }]} />
      </View>
      <View style={styles.ganttTaskFoot}>
        <Text style={styles.ganttDates}>
          Plan: {fmtDate(task.start_date)} → {fmtDate(task.due_date)}
        </Text>
        {showBaseline && (task.baseline_start_date || task.baseline_due_date) ? (
          <Text style={styles.baselineText}>
            Baseline: {fmtDate(task.baseline_start_date)} → {fmtDate(task.baseline_due_date)}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

// ─── 2. ENHANCED DOCUMENTS PANEL ─────────────────────────────────────────────
export const ProjectDocumentsPanel: React.FC<{
  projectId: number | string;
  onUpdated?: () => void;
}> = ({ projectId, onUpdated }) => {
  const [docs, setDocs] = useState<ProjectDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [pickedFile, setPickedFile] = useState<any>(null);
  const [category, setCategory] = useState('general');
  const [uploading, setUploading] = useState(false);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchProjectDocuments(projectId);
      if (res.success && Array.isArray(res.data)) setDocs(res.data);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleOpenFile = async (doc: ProjectDocument) => {
    try {
      let url = doc.file_url;
      if (!url && doc.file_path) {
        const base = await getApiBaseUrl();
        const origin = base.replace(/\/api\/?$/, '');
        const cleanFilePath = String(doc.file_path).replace(/^\/?(api\/)?uploads\//, '');
        url = resolveTenantMediaUrl(`/uploads/${cleanFilePath}`, origin);
      } else if (url && !/^https?:\/\//i.test(url)) {
        const base = await getApiBaseUrl();
        const origin = base.replace(/\/api\/?$/, '');
        url = resolveTenantMediaUrl(url, origin);
      }
      if (url) await Linking.openURL(url);
    } catch {
      Alert.alert('Cannot Open File', 'Failed to open attachment URL.');
    }
  };

  const handlePickFile = async () => {
    try {
      const [file] = await pick({ type: [types.allFiles] });
      if (file) setPickedFile(file);
    } catch {
      // user cancelled
    }
  };

  const handleUpload = async () => {
    if (!pickedFile) {
      Alert.alert('Select File', 'Please pick a file to upload.');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', {
        uri: pickedFile.uri,
        name: pickedFile.name || 'document',
        type: pickedFile.type || 'application/octet-stream',
      } as any);
      fd.append('category', category);

      const res = await uploadProjectDocumentApi(projectId, fd);
      if (res.success) {
        setPickedFile(null);
        setUploadModalOpen(false);
        await loadDocs();
        onUpdated?.();
      } else {
        Alert.alert('Upload Failed', res.message || 'Could not upload file.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = (doc: ProjectDocument) => {
    Alert.alert('Delete File', `Delete "${doc.file_name || doc.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteProjectDocumentApi(doc.id);
          if (res.success) {
            await loadDocs();
            onUpdated?.();
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>Project Files ({docs.length})</Text>
        <TouchableOpacity
          onPress={() => setUploadModalOpen(true)}
          style={styles.primaryBtn}
        >
          <UploadCloud size={13} color="#FFFFFF" />
          <Text style={styles.primaryBtnText}>Upload</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="small" color="#17365D" />
      ) : docs.length === 0 ? (
        <Text style={styles.emptyText}>No documents uploaded to this project yet.</Text>
      ) : (
        <View style={{ gap: 8 }}>
          {docs.map((doc) => (
            <View key={doc.id} style={styles.docRow}>
              <TouchableOpacity
                onPress={() => handleOpenFile(doc)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}
              >
                <View style={styles.docIcon}>
                  <Paperclip size={15} color="#2878C7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.docName} numberOfLines={1}>
                    {doc.file_name || doc.title}
                  </Text>
                  <Text style={styles.docMeta}>
                    {(doc.category || 'general').toUpperCase()} • {fmtDate(doc.created_at)}
                    {doc.uploader_name ? ` • ${doc.uploader_name}` : ''}
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => handleOpenFile(doc)} style={styles.iconBtn}>
                <ExternalLink size={14} color="#2878C7" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => handleDelete(doc)} style={styles.iconBtn}>
                <Trash2 size={14} color="#DC2626" />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <Modal
        visible={uploadModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setUploadModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Attach Project Document</Text>
              <TouchableOpacity onPress={() => setUploadModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity onPress={handlePickFile} style={styles.pickBox}>
              <FileText size={20} color="#2878C7" />
              <Text style={styles.pickText}>
                {pickedFile ? pickedFile.name : 'Tap to choose file from device'}
              </Text>
            </TouchableOpacity>

            <Text style={styles.fieldLabel}>Category</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginBottom: 12 }}
            >
              {DOC_CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c.value}
                  onPress={() => setCategory(c.value)}
                  style={[styles.chip, category === c.value && styles.chipActive]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      category === c.value && { color: '#FFFFFF' },
                    ]}
                  >
                    {c.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              disabled={uploading}
              onPress={handleUpload}
              style={styles.saveBtn}
            >
              <Text style={styles.saveBtnText}>
                {uploading ? 'Uploading...' : 'Upload Document'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

// ─── 3. MEETINGS TAB PANEL ───────────────────────────────────────────────────
export const ProjectMeetingsPanel: React.FC<{
  meetings: MeetingItem[];
  starting: boolean;
  onStartMeeting: () => void;
  onOpenStudio: () => void;
  onJoinMeeting: (roomCode: string) => void;
}> = ({ meetings, starting, onStartMeeting, onOpenStudio, onJoinMeeting }) => (
  <View style={styles.card}>
    <View style={styles.cardHead}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>Project Sync & Meetings ({meetings.length})</Text>
        <Text style={styles.subText}>Private syncs scoped to this project team</Text>
      </View>
      <TouchableOpacity
        disabled={starting}
        onPress={onStartMeeting}
        style={[styles.primaryBtn, { backgroundColor: '#059669' }]}
      >
        <Video size={13} color="#FFFFFF" />
        <Text style={styles.primaryBtnText}>
          {starting ? 'Starting...' : 'Start Sync'}
        </Text>
      </TouchableOpacity>
    </View>

    <TouchableOpacity onPress={onOpenStudio} style={styles.studioLinkBtn}>
      <Text style={styles.studioLinkText}>Open Full Meetings Studio</Text>
    </TouchableOpacity>

    {meetings.length === 0 ? (
      <Text style={styles.emptyText}>No meetings recorded for this project yet.</Text>
    ) : (
      <View style={{ gap: 8, marginTop: 8 }}>
        {meetings.map((m) => (
          <View key={m.id} style={styles.mtgRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.docName}>{m.title}</Text>
              <Text style={styles.docMeta}>
                {m.status?.toUpperCase()} • {m.room_code} • Host: {m.host_name || 'Host'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => onJoinMeeting(m.room_code)}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>
                {m.status === 'live' ? 'Join' : m.status === 'ended' ? 'Recap' : 'Enter'}
              </Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    )}
  </View>
);

// ─── 4. ENHANCED EXECUTIVE STATUS REPORT PANEL ───────────────────────────────
export const ProjectExecutiveReportPanel: React.FC<{
  project: ProjectDetailData | null;
  report: ProjectReportData | null;
}> = ({ project, report }) => {
  const b = report?.budgetSummary;
  const exp = report?.expenseSummary;
  const taskBreakdown = report?.taskBreakdown || [];
  const milestoneBreakdown = report?.milestoneBreakdown || [];
  const topRisks = report?.topRisks || [];
  const currency = report?.project?.currency || project?.currency || 'INR';

  const totalTasks = taskBreakdown.reduce((a, t) => a + Number(t.count || 0), 0);
  const completedTasks =
    taskBreakdown.find((t) => t.status === 'done')?.count || 0;
  const rate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <TrendingUp size={16} color="#10B981" />
          <Text style={styles.cardTitle}>Executive Status Scorecard</Text>
        </View>

        <View style={styles.reportGrid}>
          <View style={styles.reportTile}>
            <Text style={styles.tileLabel}>BUDGET CONSUMED</Text>
            <Text style={styles.tileVal}>
              {fmtCurr(b?.actual ?? project?.actual_cost, currency)}
            </Text>
            <Text style={styles.tileSub}>
              of {fmtCurr(b?.approved ?? project?.approved_budget, currency)} ({b?.burnRate ?? 0}% burn)
            </Text>
          </View>

          <View style={styles.reportTile}>
            <Text style={styles.tileLabel}>BUDGET VARIANCE</Text>
            <Text
              style={[
                styles.tileVal,
                { color: (b?.variance ?? 0) < 0 ? '#DC2626' : '#047857' },
              ]}
            >
              {fmtCurr(b?.variance ?? 0, currency)}
            </Text>
            {exp && exp.claim_count > 0 ? (
              <Text style={styles.tileSub}>
                Expenses: {fmtCurr(exp.total_approved_expenses, currency)} ({exp.claim_count})
              </Text>
            ) : (
              <Text style={styles.tileSub}>Approved budget delta</Text>
            )}
          </View>

          <View style={styles.reportTile}>
            <Text style={styles.tileLabel}>TASK DELIVERY</Text>
            <Text style={styles.tileVal}>
              {completedTasks} / {totalTasks}
            </Text>
            <Text style={styles.tileSub}>{rate}% completion velocity</Text>
          </View>

          <View style={styles.reportTile}>
            <Text style={styles.tileLabel}>STAKEHOLDERS</Text>
            <Text style={styles.tileSub} numberOfLines={1}>
              Lead: {report?.project?.owner_name || project?.owner_name || 'Unassigned'}
            </Text>
            <Text style={styles.tileSub} numberOfLines={1}>
              Sponsor: {report?.project?.sponsor_name || project?.sponsor_name || 'None'}
            </Text>
          </View>
        </View>
      </View>

      {taskBreakdown.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Work Breakdown by Status</Text>
          <View style={styles.breakdownRow}>
            {taskBreakdown.map((tb) => (
              <View key={tb.status} style={styles.breakdownTile}>
                <Text style={styles.tileLabel}>{tb.status.toUpperCase()}</Text>
                <Text style={styles.tileVal}>{tb.count}</Text>
                <Text style={styles.tileSub}>Est: {Number(tb.total_est || 0)}h</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {milestoneBreakdown.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Milestones by Status</Text>
          <View style={styles.breakdownRow}>
            {milestoneBreakdown.map((mb) => (
              <View key={mb.status} style={styles.breakdownTile}>
                <Text style={styles.tileLabel}>{(mb.status || 'pending').toUpperCase()}</Text>
                <Text style={styles.tileVal}>{mb.count}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <Shield size={15} color="#D97706" />
          <Text style={styles.cardTitle}>Top Critical Risks ({topRisks.length})</Text>
        </View>
        {topRisks.length === 0 ? (
          <Text style={styles.emptyText}>No open high-severity risks recorded.</Text>
        ) : (
          <View style={{ gap: 8 }}>
            {topRisks.map((r, i) => (
              <View key={i} style={styles.topRiskRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.docName}>{r.title}</Text>
                  {r.mitigation_plan ? (
                    <Text style={styles.docMeta}>Mitigation: {r.mitigation_plan}</Text>
                  ) : null}
                </View>
                <Text style={styles.riskScorePill}>Score {r.severity_score}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

// ─── 5. EMAIL TEAM MODAL ─────────────────────────────────────────────────────
export const ProjectEmailTeamModal: React.FC<{
  visible: boolean;
  project: ProjectDetailData | null;
  onClose: () => void;
}> = ({ visible, project, onClose }) => {
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (visible && project?.id) {
      setSubject(`Update on ${project.name} (${project.code})`);
      setMessage('');
      fetchProjectMembers(project.id)
        .then((res) => {
          if (res.success && Array.isArray(res.data)) setMembers(res.data);
        })
        .catch(() => {});
    }
  }, [visible, project]);

  const validEmails = members.filter((m) => m.email && m.email.trim());

  const handleSend = async () => {
    if (!project) return;
    if (!message.trim()) {
      Alert.alert('Message Required', 'Please enter a message.');
      return;
    }
    setSending(true);
    try {
      const res = await emailProjectMembersApi(project.id, {
        subject: subject.trim(),
        message: message.trim(),
      });
      if (res.success) {
        Alert.alert('Sent', res.message || 'Email dispatched to enrolled members.');
        onClose();
      } else {
        Alert.alert('Error', res.message || 'Failed to send email.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to broadcast email.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Mail size={16} color="#0284C7" />
              <Text style={styles.modalTitle}>Email Enrolled Team</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>
          <Text style={styles.subText}>
            Recipients: {validEmails.length} enrolled member(s) with email
          </Text>
          <Text style={styles.fieldLabel}>Subject</Text>
          <TextInput value={subject} onChangeText={setSubject} style={styles.textInput} />
          <Text style={styles.fieldLabel}>Message *</Text>
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="Write project update..."
            multiline
            numberOfLines={4}
            style={[styles.textInput, { minHeight: 90, textAlignVertical: 'top' }]}
          />
          <TouchableOpacity disabled={sending} onPress={handleSend} style={styles.saveBtn}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Send size={14} color="#FFFFFF" />
              <Text style={styles.saveBtnText}>
                {sending ? 'Sending...' : 'Send Broadcast Email'}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

// ─── 6. MANAGE MEMBERS MODAL ─────────────────────────────────────────────────
export const ProjectMembersModal: React.FC<{
  visible: boolean;
  projectId: number | string;
  members: ProjectMember[];
  onClose: () => void;
  onUpdated: () => void;
}> = ({ visible, projectId, members, onClose, onUpdated }) => {
  const [users, setUsers] = useState<ProjectMetadataUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [role, setRole] = useState('contributor');
  const [alloc, setAlloc] = useState('100');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      fetchProjectMetadata()
        .then((res) => {
          if (res.success && res.data?.users) setUsers(res.data.users);
        })
        .catch(() => {});
    }
  }, [visible]);

  const existingIds = new Set(members.map((m) => Number(m.user_id || m.id)));
  const availableUsers = users.filter((u) => !existingIds.has(Number(u.id)));

  const handleAdd = async () => {
    if (!selectedUserId) {
      Alert.alert('Select User', 'Please pick a user to enroll.');
      return;
    }
    setSaving(true);
    try {
      const res = await addProjectMemberApi(projectId, {
        user_id: selectedUserId,
        role,
        allocation_percentage: Number(alloc) || 100,
      });
      if (res.success) {
        setSelectedUserId(null);
        onUpdated();
      } else {
        Alert.alert('Error', res.message || 'Could not add member.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = (m: ProjectMember) => {
    const uid = m.user_id || m.id;
    Alert.alert('Remove Member', `Remove ${m.name} from project?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const res = await removeProjectMemberApi(projectId, uid);
          if (res.success) onUpdated();
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Users size={16} color="#17365D" />
              <Text style={styles.modalTitle}>Manage Project Team</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          <Text style={styles.fieldLabel}>Add Member</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, marginBottom: 8 }}
          >
            {availableUsers.slice(0, 25).map((u) => (
              <TouchableOpacity
                key={u.id}
                onPress={() => setSelectedUserId(u.id)}
                style={[styles.chip, selectedUserId === u.id && styles.chipActive]}
              >
                <Text
                  style={[
                    styles.chipText,
                    selectedUserId === u.id && { color: '#FFFFFF' },
                  ]}
                >
                  {u.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
            {['contributor', 'project_manager', 'reviewer', 'observer'].map((r) => (
              <TouchableOpacity
                key={r}
                onPress={() => setRole(r)}
                style={[styles.chip, role === r && styles.chipActive]}
              >
                <Text style={[styles.chipText, role === r && { color: '#FFFFFF' }]}>
                  {r.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            <TextInput
              value={alloc}
              onChangeText={setAlloc}
              keyboardType="numeric"
              placeholder="100%"
              style={[styles.textInput, { flex: 1, marginBottom: 0 }]}
            />
            <TouchableOpacity disabled={saving} onPress={handleAdd} style={styles.primaryBtn}>
              <UserPlus size={14} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>{saving ? '...' : 'Enroll'}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.fieldLabel}>Current Members ({members.length})</Text>
          <ScrollView style={{ maxHeight: 200 }}>
            {members.map((m) => (
              <View key={m.id} style={styles.memberListRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.docName}>{m.name}</Text>
                  <Text style={styles.docMeta}>
                    {m.role?.replace('_', ' ')} • {m.allocation_percentage ?? 100}%
                  </Text>
                </View>
                <TouchableOpacity onPress={() => handleRemove(m)} style={styles.iconBtn}>
                  <Trash2 size={14} color="#DC2626" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const STATUS_OPTIONS = [
  { value: 'planning', label: 'Planning' },
  { value: 'active', label: 'Active' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'archived', label: 'Archived' },
];

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low Priority' },
  { value: 'medium', label: 'Medium Priority' },
  { value: 'high', label: 'High Priority' },
  { value: 'urgent', label: 'Urgent' },
];

const VISIBILITY_OPTIONS = [
  { value: 'public', label: 'Public' },
  { value: 'private', label: 'Private' },
];

const CURRENCY_OPTIONS = [
  { value: 'INR', label: 'INR (₹)' },
  { value: 'USD', label: 'USD ($)' },
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'GBP', label: 'GBP (£)' },
  { value: 'CAD', label: 'CAD ($)' },
  { value: 'AUD', label: 'AUD ($)' },
];

type EditTabKey = 'basic' | 'finance' | 'notes_details';
type EditDropdownKey = 'status' | 'priority' | 'visibility' | 'owner' | 'sponsor' | 'currency' | null;

// ─── 7. WORKSPACE EDIT PROJECT MODAL ─────────────────────────────────────────
export const WorkspaceProjectEditModal: React.FC<{
  visible: boolean;
  project: ProjectDetailData | ProjectItem | null;
  companyId?: number;
  onClose: () => void;
  onUpdated: () => void;
}> = ({ visible, project, companyId, onClose, onUpdated }) => {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<EditTabKey>('basic');
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [users, setUsers] = useState<ProjectMetadataUser[]>([]);
  const [openDrop, setOpenDrop] = useState<EditDropdownKey>(null);

  // 1. Basic Info
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('planning');
  const [priority, setPriority] = useState('medium');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [progress, setProgress] = useState('0');
  const [desc, setDesc] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState('');

  // 2. Governance & Budget
  const [ownerId, setOwnerId] = useState<number | null>(null);
  const [sponsorId, setSponsorId] = useState<number | null>(null);
  const [currency, setCurrency] = useState('INR');
  const [estimatedBudget, setEstimatedBudget] = useState('');
  const [approvedBudget, setApprovedBudget] = useState('');
  const [actualCost, setActualCost] = useState('');
  const [isBudgetApproved, setIsBudgetApproved] = useState(false);

  // 3. Notes & Details
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible || !project) return;
    let active = true;

    // Immediate seed from passed project object
    setActiveTab('basic');
    setOpenDrop(null);
    setMemberSearch('');
    setName(project.name || '');
    setCode(project.code || '');
    setDesc(project.description || '');
    setNotes(project.notes || '');
    setStatus(project.status || 'planning');
    setPriority((project.priority || 'medium').toLowerCase());
    setVisibility(((project.visibility || 'public').toLowerCase() === 'private' ? 'private' : 'public'));
    setProgress(String(project.progress_percentage ?? 0));
    setOwnerId(project.owner_id ?? null);
    setSponsorId(project.sponsor_id ?? null);
    setStartDate(project.start_date ? String(project.start_date).slice(0, 10) : '');
    setEndDate(project.end_date ? String(project.end_date).slice(0, 10) : '');
    setCurrency(project.currency || 'INR');
    setEstimatedBudget(
      project.estimated_budget !== undefined && project.estimated_budget !== null
        ? String(project.estimated_budget)
        : ''
    );
    setApprovedBudget(
      project.approved_budget !== undefined && project.approved_budget !== null
        ? String(project.approved_budget)
        : ''
    );
    setActualCost(
      project.actual_cost !== undefined && project.actual_cost !== null
        ? String(project.actual_cost)
        : ''
    );
    setIsBudgetApproved(Boolean(project.is_budget_approved));
    const initialMembers = (project as ProjectDetailData).members;
    if (Array.isArray(initialMembers)) {
      setSelectedMemberIds(
        initialMembers.map((m) => Number(m.user_id || m.id)).filter(Boolean)
      );
    } else {
      setSelectedMemberIds([]);
    }

    // Fetch metadata users
    fetchProjectMetadata(companyId)
      .then((metaRes) => {
        if (active && metaRes.success && metaRes.data) {
          setUsers(metaRes.data.users || []);
        }
      })
      .catch(() => {});

    // Hydrate full latest specifications (notes, members, governance fields)
    if (project.id) {
      setLoadingDetail(true);
      fetchProjectById(project.id, companyId)
        .then((res) => {
          if (!active || !res.success || !res.data) return;
          const d = res.data;
          setName(d.name || '');
          setCode(d.code || '');
          setDesc(d.description || '');
          setNotes(d.notes || '');
          setStatus(d.status || 'planning');
          setPriority((d.priority || 'medium').toLowerCase());
          setVisibility(((d.visibility || 'public').toLowerCase() === 'private' ? 'private' : 'public'));
          setProgress(String(d.progress_percentage ?? 0));
          setOwnerId(d.owner_id ?? null);
          setSponsorId(d.sponsor_id ?? null);
          setStartDate(d.start_date ? String(d.start_date).slice(0, 10) : '');
          setEndDate(d.end_date ? String(d.end_date).slice(0, 10) : '');
          setCurrency(d.currency || 'INR');
          setEstimatedBudget(
            d.estimated_budget !== undefined && d.estimated_budget !== null
              ? String(d.estimated_budget)
              : ''
          );
          setApprovedBudget(
            d.approved_budget !== undefined && d.approved_budget !== null
              ? String(d.approved_budget)
              : ''
          );
          setActualCost(
            d.actual_cost !== undefined && d.actual_cost !== null
              ? String(d.actual_cost)
              : ''
          );
          setIsBudgetApproved(Boolean(d.is_budget_approved));
          if (Array.isArray(d.members)) {
            setSelectedMemberIds(
              d.members.map((m) => Number(m.user_id || m.id)).filter(Boolean)
            );
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingDetail(false);
        });
    }

    return () => {
      active = false;
    };
  }, [visible, project, companyId]);

  const toggleMember = (userId: number) => {
    setSelectedMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const filteredUsers = users.filter((u) => {
    if (!memberSearch.trim()) return true;
    const q = memberSearch.toLowerCase();
    return (
      u.name?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q) ||
      u.username?.toLowerCase().includes(q)
    );
  });

  const handleSave = async () => {
    if (!project) return;
    if (!name.trim()) {
      Alert.alert('Required Field', 'Project name is required.');
      setActiveTab('basic');
      return;
    }

    setSaving(true);
    try {
      const res = await updateProjectApi(
        project.id,
        {
          name: name.trim(),
          code: code.trim() || undefined,
          description: desc.trim(),
          notes: notes.trim(),
          status,
          priority,
          visibility,
          progress_percentage: Math.min(100, Math.max(0, Number(progress) || 0)),
          owner_id: ownerId || null,
          sponsor_id: sponsorId || null,
          start_date: startDate.trim() || null,
          end_date: endDate.trim() || null,
          currency: currency || 'INR',
          estimated_budget: estimatedBudget !== '' ? Number(estimatedBudget) : 0,
          approved_budget: approvedBudget !== '' ? Number(approvedBudget) : 0,
          actual_cost: actualCost !== '' ? Number(actualCost) : 0,
          is_budget_approved: isBudgetApproved,
          members: selectedMemberIds,
        },
        companyId
      );
      if (res.success) {
        Alert.alert('Success', 'Project updated successfully!');
        onClose();
        onUpdated();
      } else {
        Alert.alert('Error', res.message || 'Update failed.');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update project.';
      Alert.alert('Error', message);
    } finally {
      setSaving(false);
    }
  };

  const selectedOwner = users.find((u) => Number(u.id) === Number(ownerId));
  const selectedSponsor = users.find((u) => Number(u.id) === Number(sponsorId));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.sheetBackdrop}
      >
        <View style={[styles.editSheetCard, { maxHeight: '90%' }]}>
          {/* Header */}
          <View style={styles.editModalHeader}>
            <View style={styles.editHeaderIconWrap}>
              <Pencil size={17} color="#2878C7" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Edit Project Specifications</Text>
              {!!(code || project?.code) && (
                <Text style={styles.editHeaderCode}>{code || project?.code}</Text>
              )}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.editCloseBtn}>
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* 3-Tab Navigation Strip */}
          <View style={styles.editTabBar}>
            {[
              { key: 'basic' as const, label: '1. Basic Info' },
              { key: 'finance' as const, label: '2. Governance & Budget' },
              { key: 'notes_details' as const, label: '3. Notes & Details' },
            ].map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.editTabItem, isActive && styles.editTabItemActive]}
                  onPress={() => {
                    setOpenDrop(null);
                    setActiveTab(tab.key);
                  }}
                >
                  <Text
                    style={[styles.editTabText, isActive && styles.editTabTextActive]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Scrollable Body */}
          <ScrollView
            style={{ flexShrink: 1, paddingHorizontal: 16 }}
            contentContainerStyle={{ paddingBottom: 24, paddingTop: 12 }}
            nestedScrollEnabled
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
          >
            {loadingDetail && (
              <View style={styles.loadingDetailBanner}>
                <ActivityIndicator size="small" color="#2878C7" />
                <Text style={styles.loadingDetailText}>
                  Loading latest project specifications...
                </Text>
              </View>
            )}

            {/* ── TAB 1: BASIC INFO ── */}
            {activeTab === 'basic' && (
              <View>
                <Text style={styles.fieldLabel}>
                  Project Name <Text style={{ color: '#EF4444' }}>*</Text>
                </Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Project title"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Project Code</Text>
                    <TextInput
                      value={code}
                      onChangeText={(v) => setCode(v.toUpperCase())}
                      placeholder="PRJ-XXXX"
                      placeholderTextColor="#94A3B8"
                      autoCapitalize="characters"
                      style={styles.textInput}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Progress (%)</Text>
                    <TextInput
                      value={progress}
                      onChangeText={(val) => setProgress(val.replace(/[^0-9]/g, ''))}
                      placeholder="0 - 100"
                      placeholderTextColor="#94A3B8"
                      keyboardType="numeric"
                      style={styles.textInput}
                    />
                  </View>
                </View>

                {/* Status Dropdown */}
                <Text style={styles.fieldLabel}>Status</Text>
                <TouchableOpacity
                  onPress={() => setOpenDrop(openDrop === 'status' ? null : 'status')}
                  style={styles.dropdownBtn}
                >
                  <Text style={styles.dropdownBtnText}>
                    {STATUS_OPTIONS.find((s) => s.value === status)?.label || status}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {openDrop === 'status' && (
                  <View style={styles.dropdownList}>
                    {STATUS_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => {
                          setStatus(opt.value);
                          setOpenDrop(null);
                        }}
                        style={[
                          styles.dropdownRow,
                          status === opt.value && { backgroundColor: '#EFF6FF' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownRowText,
                            status === opt.value && { color: '#17365D', fontWeight: '700' },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {status === opt.value ? <Check size={14} color="#17365D" /> : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {/* Priority Dropdown */}
                <Text style={styles.fieldLabel}>Priority</Text>
                <TouchableOpacity
                  onPress={() => setOpenDrop(openDrop === 'priority' ? null : 'priority')}
                  style={styles.dropdownBtn}
                >
                  <Text style={styles.dropdownBtnText}>
                    {PRIORITY_OPTIONS.find((p) => p.value === priority)?.label || priority}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {openDrop === 'priority' && (
                  <View style={styles.dropdownList}>
                    {PRIORITY_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => {
                          setPriority(opt.value);
                          setOpenDrop(null);
                        }}
                        style={[
                          styles.dropdownRow,
                          priority === opt.value && { backgroundColor: '#EFF6FF' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownRowText,
                            priority === opt.value && { color: '#17365D', fontWeight: '700' },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {priority === opt.value ? <Check size={14} color="#17365D" /> : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {/* Visibility Dropdown */}
                <Text style={styles.fieldLabel}>Visibility</Text>
                <TouchableOpacity
                  onPress={() => setOpenDrop(openDrop === 'visibility' ? null : 'visibility')}
                  style={styles.dropdownBtn}
                >
                  <Text style={styles.dropdownBtnText}>
                    {VISIBILITY_OPTIONS.find((v) => v.value === visibility)?.label || visibility}
                  </Text>
                  <ChevronDown size={16} color="#64748B" />
                </TouchableOpacity>
                {openDrop === 'visibility' && (
                  <View style={styles.dropdownList}>
                    {VISIBILITY_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => {
                          setVisibility(opt.value as 'public' | 'private');
                          setOpenDrop(null);
                        }}
                        style={[
                          styles.dropdownRow,
                          visibility === opt.value && { backgroundColor: '#EFF6FF' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownRowText,
                            visibility === opt.value && { color: '#17365D', fontWeight: '700' },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {visibility === opt.value ? <Check size={14} color="#17365D" /> : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <Text style={styles.fieldLabel}>Description / Charter</Text>
                <TextInput
                  value={desc}
                  onChangeText={setDesc}
                  multiline
                  numberOfLines={3}
                  placeholder="Executive summary, core deliverables, and scope objectives..."
                  placeholderTextColor="#94A3B8"
                  style={[styles.textInput, { minHeight: 74, textAlignVertical: 'top' }]}
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <DateTimePickerField
                      label="Start Date"
                      labelStyle={styles.fieldLabel}
                      mode="date"
                      value={startDate}
                      onChange={setStartDate}
                      placeholder="YYYY-MM-DD"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <DateTimePickerField
                      label="Target End Date"
                      labelStyle={styles.fieldLabel}
                      mode="date"
                      value={endDate}
                      onChange={setEndDate}
                      placeholder="YYYY-MM-DD"
                    />
                  </View>
                </View>

                {/* Included Team Members Picker */}
                <View style={styles.memberSectionBox}>
                  <View style={styles.memberHeaderRow}>
                    <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>
                      Included Team Members
                    </Text>
                    <Text style={styles.memberSelectedBadge}>
                      {selectedMemberIds.length} Selected
                    </Text>
                  </View>
                  <View style={styles.memberSearchRow}>
                    <Search size={14} color="#94A3B8" />
                    <TextInput
                      style={styles.memberSearchInput}
                      placeholder="Search staff by name or email..."
                      placeholderTextColor="#94A3B8"
                      value={memberSearch}
                      onChangeText={setMemberSearch}
                    />
                    {!!memberSearch && (
                      <TouchableOpacity onPress={() => setMemberSearch('')}>
                        <X size={14} color="#94A3B8" />
                      </TouchableOpacity>
                    )}
                  </View>
                  <ScrollView style={styles.memberListBox} nestedScrollEnabled>
                    {filteredUsers.length === 0 ? (
                      <Text style={styles.emptyMemberText}>No matching personnel found</Text>
                    ) : (
                      filteredUsers.map((u) => {
                        const checked = selectedMemberIds.includes(u.id);
                        return (
                          <TouchableOpacity
                            key={u.id}
                            style={[styles.memberPickRow, checked && styles.memberPickRowActive]}
                            onPress={() => toggleMember(u.id)}
                          >
                            <View
                              style={[
                                styles.memberCheckbox,
                                checked && styles.memberCheckboxActive,
                              ]}
                            >
                              {checked && <Check size={12} color="#FFFFFF" />}
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.memberPickName} numberOfLines={1}>
                                {u.name}
                              </Text>
                              <Text style={styles.memberPickRole} numberOfLines={1}>
                                {u.role || u.email || 'Member'}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </View>
              </View>
            )}

            {/* ── TAB 2: GOVERNANCE & BUDGET ── */}
            {activeTab === 'finance' && (
              <View>
                <View style={styles.editSectionCard}>
                  <Text style={styles.editSectionHeading}>Ownership & Accountability</Text>

                  <Text style={styles.fieldLabel}>Project Owner / Lead</Text>
                  <TouchableOpacity
                    onPress={() => setOpenDrop(openDrop === 'owner' ? null : 'owner')}
                    style={styles.dropdownBtn}
                  >
                    <Text style={styles.dropdownBtnText} numberOfLines={1}>
                      {selectedOwner
                        ? `${selectedOwner.name} (${selectedOwner.role || 'Staff'})`
                        : '-- Unassigned --'}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>
                  {openDrop === 'owner' && (
                    <ScrollView style={[styles.dropdownList, { maxHeight: 180 }]} nestedScrollEnabled>
                      <TouchableOpacity
                        style={[styles.dropdownRow, ownerId === null && { backgroundColor: '#EFF6FF' }]}
                        onPress={() => {
                          setOwnerId(null);
                          setOpenDrop(null);
                        }}
                      >
                        <Text style={styles.dropdownRowText}>-- Unassigned --</Text>
                        {ownerId === null && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                      {users.map((u) => (
                        <TouchableOpacity
                          key={u.id}
                          style={[
                            styles.dropdownRow,
                            Number(ownerId) === Number(u.id) && { backgroundColor: '#EFF6FF' },
                          ]}
                          onPress={() => {
                            setOwnerId(u.id);
                            setOpenDrop(null);
                          }}
                        >
                          <Text
                            style={[
                              styles.dropdownRowText,
                              Number(ownerId) === Number(u.id) && {
                                color: '#17365D',
                                fontWeight: '700',
                              },
                            ]}
                          >
                            {u.name} ({u.role || 'Staff'})
                          </Text>
                          {Number(ownerId) === Number(u.id) && (
                            <Check size={14} color="#17365D" />
                          )}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}

                  <Text style={styles.fieldLabel}>Executive Sponsor</Text>
                  <TouchableOpacity
                    onPress={() => setOpenDrop(openDrop === 'sponsor' ? null : 'sponsor')}
                    style={styles.dropdownBtn}
                  >
                    <Text style={styles.dropdownBtnText} numberOfLines={1}>
                      {selectedSponsor
                        ? `${selectedSponsor.name} (${selectedSponsor.role || 'Executive'})`
                        : '-- Unassigned --'}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>
                  {openDrop === 'sponsor' && (
                    <ScrollView style={[styles.dropdownList, { maxHeight: 180 }]} nestedScrollEnabled>
                      <TouchableOpacity
                        style={[
                          styles.dropdownRow,
                          sponsorId === null && { backgroundColor: '#EFF6FF' },
                        ]}
                        onPress={() => {
                          setSponsorId(null);
                          setOpenDrop(null);
                        }}
                      >
                        <Text style={styles.dropdownRowText}>-- Unassigned --</Text>
                        {sponsorId === null && <Check size={14} color="#17365D" />}
                      </TouchableOpacity>
                      {users.map((u) => (
                        <TouchableOpacity
                          key={u.id}
                          style={[
                            styles.dropdownRow,
                            Number(sponsorId) === Number(u.id) && { backgroundColor: '#EFF6FF' },
                          ]}
                          onPress={() => {
                            setSponsorId(u.id);
                            setOpenDrop(null);
                          }}
                        >
                          <Text
                            style={[
                              styles.dropdownRowText,
                              Number(sponsorId) === Number(u.id) && {
                                color: '#17365D',
                                fontWeight: '700',
                              },
                            ]}
                          >
                            {u.name} ({u.role || 'Executive'})
                          </Text>
                          {Number(sponsorId) === Number(u.id) && (
                            <Check size={14} color="#17365D" />
                          )}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                </View>

                <View style={styles.editSectionCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <Coins size={15} color="#17365D" />
                    <Text style={[styles.editSectionHeading, { marginBottom: 0 }]}>
                      Financial Allocations
                    </Text>
                  </View>

                  <Text style={styles.fieldLabel}>Currency</Text>
                  <TouchableOpacity
                    onPress={() => setOpenDrop(openDrop === 'currency' ? null : 'currency')}
                    style={styles.dropdownBtn}
                  >
                    <Text style={styles.dropdownBtnText}>
                      {CURRENCY_OPTIONS.find((c) => c.value === currency)?.label || currency}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </TouchableOpacity>
                  {openDrop === 'currency' && (
                    <View style={styles.dropdownList}>
                      {CURRENCY_OPTIONS.map((opt) => (
                        <TouchableOpacity
                          key={opt.value}
                          style={[
                            styles.dropdownRow,
                            currency === opt.value && { backgroundColor: '#EFF6FF' },
                          ]}
                          onPress={() => {
                            setCurrency(opt.value);
                            setOpenDrop(null);
                          }}
                        >
                          <Text
                            style={[
                              styles.dropdownRowText,
                              currency === opt.value && { color: '#17365D', fontWeight: '700' },
                            ]}
                          >
                            {opt.label}
                          </Text>
                          {currency === opt.value && <Check size={14} color="#17365D" />}
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Estimated Budget</Text>
                      <TextInput
                        value={estimatedBudget}
                        onChangeText={setEstimatedBudget}
                        placeholder="50000"
                        placeholderTextColor="#94A3B8"
                        keyboardType="numeric"
                        style={styles.textInput}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Approved Budget</Text>
                      <TextInput
                        value={approvedBudget}
                        onChangeText={setApprovedBudget}
                        placeholder="50000"
                        placeholderTextColor="#94A3B8"
                        keyboardType="numeric"
                        style={styles.textInput}
                      />
                    </View>
                  </View>

                  <Text style={styles.fieldLabel}>Actual Cost</Text>
                  <TextInput
                    value={actualCost}
                    onChangeText={setActualCost}
                    placeholder="0"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    style={styles.textInput}
                  />

                  <View style={styles.budgetApprovalBox}>
                    <Switch
                      value={isBudgetApproved}
                      onValueChange={setIsBudgetApproved}
                      trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
                      thumbColor={isBudgetApproved ? '#17365D' : '#F8FAFC'}
                    />
                    <Text style={styles.budgetApprovalLabel}>
                      Formally mark project budget as Approved by Sponsor
                    </Text>
                  </View>
                </View>
              </View>
            )}

            {/* ── TAB 3: NOTES & DETAILS ── */}
            {activeTab === 'notes_details' && (
              <View>
                <Text style={styles.fieldLabel}>
                  Project Notes, Scope & Operating Guidelines
                </Text>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  multiline
                  numberOfLines={7}
                  placeholder="Add context, general guidelines, operational instructions, key deliverables, or handover notes for the project team..."
                  placeholderTextColor="#94A3B8"
                  style={[styles.textInput, { minHeight: 150, textAlignVertical: 'top' }]}
                />

                {/* Specification Summary Preview */}
                <View style={styles.summaryPreviewCard}>
                  <View style={styles.summaryPreviewHeader}>
                    <ClipboardCheck size={15} color="#2878C7" />
                    <Text style={styles.summaryPreviewTitle}>SPECIFICATION SUMMARY PREVIEW</Text>
                  </View>
                  <View style={styles.summaryPreviewGrid}>
                    <View style={styles.summaryPreviewTile}>
                      <Text style={styles.summaryPreviewLabel}>STATUS</Text>
                      <Text
                        style={[styles.summaryPreviewValue, { textTransform: 'capitalize' }]}
                        numberOfLines={1}
                      >
                        {status.replace(/_/g, ' ')}
                      </Text>
                    </View>
                    <View style={styles.summaryPreviewTile}>
                      <Text style={styles.summaryPreviewLabel}>PRIORITY</Text>
                      <Text
                        style={[styles.summaryPreviewValue, { textTransform: 'capitalize' }]}
                        numberOfLines={1}
                      >
                        {priority}
                      </Text>
                    </View>
                    <View style={styles.summaryPreviewTile}>
                      <Text style={styles.summaryPreviewLabel}>EST. BUDGET</Text>
                      <Text style={styles.summaryPreviewValue} numberOfLines={1}>
                        {fmtCurr(Number(estimatedBudget) || 0, currency)}
                      </Text>
                    </View>
                    <View style={styles.summaryPreviewTile}>
                      <Text style={styles.summaryPreviewLabel}>MEMBERS</Text>
                      <Text style={styles.summaryPreviewValue} numberOfLines={1}>
                        {selectedMemberIds.length} Assigned
                      </Text>
                    </View>
                  </View>
                </View>
              </View>
            )}
          </ScrollView>

          {/* Footer */}
          <View style={[styles.editFooter, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            <TouchableOpacity onPress={onClose} disabled={saving} style={styles.cancelFooterBtn}>
              <Text style={styles.cancelFooterText}>Cancel</Text>
            </TouchableOpacity>
            {activeTab !== 'notes_details' && (
              <TouchableOpacity
                onPress={() => {
                  setOpenDrop(null);
                  setActiveTab(activeTab === 'basic' ? 'finance' : 'notes_details');
                }}
                disabled={saving}
                style={styles.nextStepBtn}
              >
                <Text style={styles.nextStepBtnText}>Next Step</Text>
                <ChevronRight size={14} color="#17365D" />
              </TouchableOpacity>
            )}
            <TouchableOpacity disabled={saving} onPress={handleSave} style={styles.saveFooterBtn}>
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveBtnText}>Save Specifications</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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
    gap: 8,
    marginBottom: 10,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#17212F' },
  subText: { fontSize: 11, color: '#64748B', marginTop: 2 },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  outlineBtnText: { fontSize: 11, fontWeight: '700', color: '#17365D' },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#17365D',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  primaryBtnText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
  },
  subLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  emptyText: { fontSize: 12, color: '#64748B', textAlign: 'center', paddingVertical: 12 },
  ganttGroup: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    gap: 8,
  },
  ganttPhaseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  ganttPhaseName: { fontSize: 13, fontWeight: '800', color: '#17365D' },
  ganttDates: { fontSize: 10, color: '#64748B', fontWeight: '600' },
  ganttTaskCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 9,
    gap: 5,
  },
  ganttTaskTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  ganttTaskTitle: { flex: 1, fontSize: 12, fontWeight: '700', color: '#17212F' },
  ganttPct: { fontSize: 11, fontWeight: '800' },
  ganttTrack: { height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', overflow: 'hidden' },
  ganttFill: { height: '100%', borderRadius: 3 },
  ganttTaskFoot: { gap: 2 },
  baselineText: { fontSize: 10, color: '#059669', fontWeight: '700' },
  msPinRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#FFFBEB',
    borderRadius: 8,
    padding: 8,
  },
  msPinTitle: { fontSize: 12, fontWeight: '700', color: '#92400E', flex: 1 },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  docIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docName: { fontSize: 13, fontWeight: '700', color: '#17212F' },
  docMeta: { fontSize: 10, color: '#64748B', marginTop: 2 },
  iconBtn: { padding: 6 },
  pickBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  pickText: { fontSize: 12, fontWeight: '700', color: '#17365D', textAlign: 'center' },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  chipActive: { backgroundColor: '#17365D', borderColor: '#17365D' },
  chipText: { fontSize: 11, fontWeight: '700', color: '#475569', textTransform: 'capitalize' },
  studioLinkBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 9,
    paddingVertical: 8,
    alignItems: 'center',
  },
  studioLinkText: { fontSize: 12, fontWeight: '700', color: '#17365D' },
  mtgRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  reportGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reportTile: {
    width: '48.5%',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  tileLabel: { fontSize: 9, fontWeight: '800', color: '#64748B' },
  tileVal: { fontSize: 16, fontWeight: '800', color: '#17212F', marginTop: 2 },
  tileSub: { fontSize: 10, color: '#475569', marginTop: 2 },
  breakdownRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  breakdownTile: {
    minWidth: '47%',
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  topRiskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    padding: 10,
  },
  riskScorePill: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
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
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: '#17212F' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#17212F', marginBottom: 4, marginTop: 6 },
  textInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: '#17212F',
    marginBottom: 8,
  },
  saveBtn: {
    backgroundColor: '#17365D',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  memberListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  editSheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
    width: '100%',
    overflow: 'hidden',
  },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
  },
  dropdownBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#17212F',
  },
  dropdownList: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    overflow: 'hidden',
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownRowText: {
    fontSize: 13,
    color: '#1E293B',
  },
  editFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  cancelFooterBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelFooterText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  saveFooterBtn: {
    flex: 1.5,
    backgroundColor: '#17365D',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextStepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  nextStepBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#17365D',
  },
  editModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    flexShrink: 0,
  },
  editHeaderIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editHeaderCode: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  editCloseBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  editTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    flexShrink: 0,
  },
  editTabItem: {
    paddingVertical: 11,
    paddingHorizontal: 8,
    marginRight: 6,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  editTabItemActive: {
    borderBottomColor: '#17365D',
  },
  editTabText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  editTabTextActive: {
    color: '#17365D',
  },
  loadingDetailBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  loadingDetailText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#17365D',
  },
  editSectionCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 14,
  },
  editSectionHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: '#17365D',
    marginBottom: 8,
  },
  budgetApprovalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    padding: 10,
    marginTop: 6,
  },
  budgetApprovalLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#17365D',
  },
  memberSectionBox: {
    marginTop: 6,
    marginBottom: 8,
  },
  memberHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  memberSelectedBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  memberSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
  },
  memberSearchInput: {
    flex: 1,
    fontSize: 12,
    color: '#17212F',
    paddingVertical: 2,
  },
  memberListBox: {
    maxHeight: 190,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
  },
  emptyMemberText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    paddingVertical: 14,
  },
  memberPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  memberPickRowActive: {
    backgroundColor: '#EFF6FF',
  },
  memberCheckbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  memberCheckboxActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  memberPickName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  memberPickRole: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 1,
  },
  summaryPreviewCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    marginTop: 10,
  },
  summaryPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  summaryPreviewTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#17365D',
    letterSpacing: 0.4,
  },
  summaryPreviewGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  summaryPreviewTile: {
    width: '48.5%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  summaryPreviewLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 3,
  },
  summaryPreviewValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#17212F',
  },
});
