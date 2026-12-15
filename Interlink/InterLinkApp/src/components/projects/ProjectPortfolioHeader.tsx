import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Flag,
  Layers,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  createProjectFromTemplateApi,
  deleteProjectApi,
  PortfolioMetricsData,
  ProjectItem,
  ProjectMetadataUser,
  ProjectTemplateItem,
  UpcomingMilestone,
} from '../../api/projectApi';
import { DateTimePickerField } from '../common/DateTimePickerField';

const formatDateShort = (dateStr?: string) => {
  if (!dateStr) return '—';
  const ymd = String(dateStr).slice(0, 10);
  const parts = ymd.split('-').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString();
  }
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? String(dateStr) : d.toLocaleDateString();
};

interface PortfolioOverviewCardsProps {
  metrics: PortfolioMetricsData | null;
  onPressMilestone: (m: UpcomingMilestone) => void;
}

export const PortfolioOverviewCards: React.FC<PortfolioOverviewCardsProps> = ({
  metrics,
  onPressMilestone,
}) => {
  const [watchlistOpen, setWatchlistOpen] = useState(true);
  const overdueList = metrics?.overdueMilestones || [];
  const upcomingList = metrics?.upcomingMilestones || [];
  const overdueCount = Number(
    metrics?.overdueMilestonesCount ?? overdueList.length
  );
  const upcomingCount = Number(
    metrics?.upcomingMilestonesCount ?? upcomingList.length
  );

  const [msTab, setMsTab] = useState<'overdue' | 'upcoming'>(
    overdueCount > 0 ? 'overdue' : 'upcoming'
  );

  if (!metrics || (overdueCount === 0 && upcomingCount === 0)) return null;

  const activeList = msTab === 'overdue' ? overdueList : upcomingList;

  return (
    <View style={styles.wrap}>
      {/* Portfolio Milestones & Gates Watchlist */}
      <View style={styles.watchlistCard}>
        <TouchableOpacity
          onPress={() => setWatchlistOpen((v) => !v)}
          style={styles.watchlistHeader}
          activeOpacity={0.75}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Flag
              size={14}
              color={overdueCount > 0 ? '#E11D48' : '#D97706'}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.watchlistTitle}>
                Portfolio Milestones & Gates
              </Text>
              <Text style={styles.watchlistSub}>
                Tap a milestone to open its project stage gates
              </Text>
            </View>
          </View>
          {watchlistOpen ? (
            <ChevronUp size={16} color="#64748B" />
          ) : (
            <ChevronDown size={16} color="#64748B" />
          )}
        </TouchableOpacity>

        {watchlistOpen ? (
          <View style={{ padding: 12, gap: 10 }}>
            <View style={styles.msTabRow}>
              <TouchableOpacity
                onPress={() => setMsTab('overdue')}
                style={[
                  styles.msTabBtn,
                  msTab === 'overdue' && {
                    backgroundColor: '#E11D48',
                    borderColor: '#E11D48',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.msTabText,
                    msTab === 'overdue' && { color: '#FFFFFF' },
                  ]}
                >
                  Overdue ({overdueCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setMsTab('upcoming')}
                style={[
                  styles.msTabBtn,
                  msTab === 'upcoming' && {
                    backgroundColor: '#17365D',
                    borderColor: '#17365D',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.msTabText,
                    msTab === 'upcoming' && { color: '#FFFFFF' },
                  ]}
                >
                  Upcoming ({upcomingCount})
                </Text>
              </TouchableOpacity>
            </View>

            {activeList.length === 0 ? (
              <Text style={styles.emptyWatchText}>
                {msTab === 'overdue'
                  ? 'No overdue milestones across active projects.'
                  : 'No upcoming milestones scheduled.'}
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {activeList.slice(0, 6).map((m) => {
                  const isOver = msTab === 'overdue';
                  const days = isOver
                    ? Number(m.days_overdue || 0)
                    : Number(m.days_remaining || 0);
                  return (
                    <TouchableOpacity
                      key={`${msTab}_${m.id}`}
                      onPress={() => onPressMilestone(m)}
                      style={[
                        styles.msItem,
                        isOver && {
                          backgroundColor: '#FFF1F2',
                          borderColor: '#FECDD3',
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                          <Text style={styles.msProjCode}>{m.project_code}</Text>
                          <Text style={styles.msProjName} numberOfLines={1}>
                            {m.project_name}
                          </Text>
                        </View>
                        <Text style={styles.msItemTitle} numberOfLines={1}>
                          {m.title}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
                          <Calendar size={11} color={isOver ? '#BE123C' : '#64748B'} />
                          <Text style={[styles.msDateText, isOver && { color: '#BE123C' }]}>
                            {formatDateShort(m.due_date)}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.msDaysChip,
                          isOver
                            ? { backgroundColor: '#FFE4E6' }
                            : { backgroundColor: '#DBEAFE' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.msDaysText,
                            isOver ? { color: '#BE123C' } : { color: '#17365D' },
                          ]}
                        >
                          {isOver
                            ? `${days}d late`
                            : days === 0
                            ? 'Today'
                            : `In ${days}d`}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
};

interface ProjectTemplateModalProps {
  visible: boolean;
  templates: ProjectTemplateItem[];
  users: ProjectMetadataUser[];
  companyId?: number;
  onClose: () => void;
  onCreated: () => void;
}

export const ProjectTemplateModal: React.FC<ProjectTemplateModalProps> = ({
  visible,
  templates,
  users,
  companyId,
  onClose,
  onCreated,
}) => {
  const [selectedTpl, setSelectedTpl] = useState<ProjectTemplateItem | null>(null);
  const [projName, setProjName] = useState('');
  const [projCode, setProjCode] = useState('');
  const [budget, setBudget] = useState('50000');
  const [startDate, setStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState('');
  const [ownerId, setOwnerId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLaunch = async () => {
    if (!selectedTpl) {
      Alert.alert('Select Template', 'Please pick a project template.');
      return;
    }
    if (!projName.trim()) {
      Alert.alert('Project Name Required', 'Please enter a name for the project.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await createProjectFromTemplateApi(
        {
          template_id: selectedTpl.id,
          name: projName.trim(),
          code: projCode.trim() || undefined,
          estimated_budget: Number(budget) || 50000,
          start_date: startDate || null,
          end_date: endDate || null,
          owner_id: ownerId,
        },
        companyId
      );
      if (res.success) {
        Alert.alert(
          'Project Created',
          res.message || 'Project launched from template with starter phases, milestones & tasks.'
        );
        setSelectedTpl(null);
        setProjName('');
        setProjCode('');
        onClose();
        onCreated();
      } else {
        Alert.alert('Error', res.message || 'Failed to launch template.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to create from template.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.sheetWrap}>
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Launch Project from Blueprint</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={18} color="#475569" />
          </TouchableOpacity>
        </View>
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.fieldLabel}>1. Select Template *</Text>
          {templates.length === 0 ? (
            <View style={styles.emptyBox}>
              <Layers size={24} color="#94A3B8" />
              <Text style={styles.emptyWatchText}>
                No project blueprint templates configured yet.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {templates.map((tpl) => {
                const active = selectedTpl?.id === tpl.id;
                return (
                  <TouchableOpacity
                    key={tpl.id}
                    onPress={() => {
                      setSelectedTpl(tpl);
                      if (!projName) setProjName(`${tpl.name}`);
                    }}
                    style={[
                      styles.tplCard,
                      active && {
                        borderColor: '#2878C7',
                        backgroundColor: '#EFF6FF',
                      },
                    ]}
                  >
                    <Text style={styles.tplName}>{tpl.name}</Text>
                    {tpl.description ? (
                      <Text style={styles.tplDesc}>{tpl.description}</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {selectedTpl ? (
            <View style={{ gap: 10, marginTop: 6 }}>
              <Text style={styles.fieldLabel}>Project Name *</Text>
              <TextInput
                value={projName}
                onChangeText={setProjName}
                placeholder="e.g., Q4 Cloud Migration"
                style={styles.textInput}
              />

              <Text style={styles.fieldLabel}>Project Code (Optional)</Text>
              <TextInput
                value={projCode}
                onChangeText={setProjCode}
                placeholder="Auto-generated if blank"
                autoCapitalize="characters"
                style={styles.textInput}
              />

              <Text style={styles.fieldLabel}>Estimated Budget</Text>
              <TextInput
                value={budget}
                onChangeText={setBudget}
                keyboardType="numeric"
                style={styles.textInput}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <DateTimePickerField
                    label="Start Date"
                    mode="date"
                    value={startDate}
                    onChange={setStartDate}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <DateTimePickerField
                    label="Target End Date"
                    mode="date"
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="Select..."
                  />
                </View>
              </View>

              {users.length > 0 ? (
                <View>
                  <Text style={styles.fieldLabel}>Project Lead</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {users.slice(0, 20).map((u) => {
                      const sel = ownerId === u.id;
                      return (
                        <TouchableOpacity
                          key={u.id}
                          onPress={() => setOwnerId(sel ? null : u.id)}
                          style={[
                            styles.userChip,
                            sel && {
                              backgroundColor: '#17365D',
                              borderColor: '#17365D',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.userChipText,
                              sel && { color: '#FFFFFF' },
                            ]}
                          >
                            {u.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              <TouchableOpacity
                disabled={submitting}
                onPress={handleLaunch}
                style={styles.launchBtn}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.launchBtnText}>
                    Launch Project from Template
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
};

interface ProjectDeleteModalProps {
  visible: boolean;
  project: ProjectItem | null;
  companyId?: number;
  onClose: () => void;
  onDeleted: () => void;
}

export const ProjectDeleteModal: React.FC<ProjectDeleteModalProps> = ({
  visible,
  project,
  companyId,
  onClose,
  onDeleted,
}) => {
  const [deleting, setDeleting] = useState(false);

  const handleConfirm = async (archive: boolean) => {
    if (!project) return;
    setDeleting(true);
    try {
      const res = await deleteProjectApi(project.id, archive, companyId);
      if (res.success) {
        Alert.alert(
          archive ? 'Project Archived' : 'Project Deleted',
          res.message || 'Project removed from active portfolio.'
        );
        onClose();
        onDeleted();
      } else {
        Alert.alert('Error', res.message || 'Failed to delete project.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to remove project.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.deleteCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={styles.deleteIconBox}>
              <Trash2 size={18} color="#DC2626" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.deleteTitle}>Delete Project?</Text>
              <Text style={styles.deleteSub}>
                Removes {project?.name} ({project?.code}) from active portfolio
              </Text>
            </View>
          </View>

          <Text style={styles.deleteWarn}>
            You can archive the project (keeps records readable) or delete it from the active portfolio.
          </Text>

          <View style={styles.deleteActions}>
            <TouchableOpacity
              onPress={onClose}
              disabled={deleting}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleConfirm(true)}
              disabled={deleting}
              style={styles.archiveBtn}
            >
              <Text style={styles.archiveBtnText}>Archive</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleConfirm(false)}
              disabled={deleting}
              style={styles.confirmDeleteBtn}
            >
              <Text style={styles.confirmDeleteText}>
                {deleting ? '...' : 'Delete'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  wrap: {
    paddingTop: 4,
    paddingBottom: 4,
    gap: 10,
  },
  watchlistCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  watchlistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  watchlistTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#17212F',
  },
  watchlistSub: {
    fontSize: 10,
    color: '#64748B',
  },
  msTabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  msTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  msTabText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  emptyWatchText: {
    textAlign: 'center',
    fontSize: 11,
    color: '#64748B',
    paddingVertical: 8,
  },
  msItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 9,
  },
  msProjCode: {
    fontSize: 10,
    fontWeight: '800',
    color: '#17365D',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  msProjName: {
    fontSize: 10,
    color: '#64748B',
    flex: 1,
  },
  msItemTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  msDateText: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600',
  },
  msDaysChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  msDaysText: {
    fontSize: 10,
    fontWeight: '800',
  },
  sheetWrap: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#17212F',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  tplCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
  },
  tplName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#17212F',
  },
  tplDesc: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#17212F',
  },
  userChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  userChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  launchBtn: {
    backgroundColor: '#17365D',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 8,
  },
  launchBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  deleteCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  deleteIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#17212F',
  },
  deleteSub: {
    fontSize: 11,
    color: '#64748B',
  },
  deleteWarn: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  deleteActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#F1F5F9',
  },
  cancelBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  archiveBtn: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#FEF3C7',
  },
  archiveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  confirmDeleteBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#DC2626',
  },
  confirmDeleteText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
