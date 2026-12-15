import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Calendar,
  Plus,
  Shield,
  Trash2,
  UserCheck,
} from 'lucide-react-native';
import {
  createWorkflowDelegation,
  deleteWorkflowDelegation,
  listWorkflowApprovalLimits,
  listWorkflowDelegations,
  upsertWorkflowApprovalLimit,
  WorkflowApprovalLimit,
  WorkflowDelegation,
  WorkflowUser,
  WorkflowUserType,
} from '../../api/workflowApi';
import {
  formatShortDate,
  PROCESS_TYPE_META,
  WF_COLORS,
  WorkflowSelectField,
} from './WorkflowUiShared';
import { DateTimePickerField } from '../common/DateTimePickerField';

interface WorkflowDelegationsPanelProps {
  isAdmin: boolean;
  users: WorkflowUser[];
  userTypes: WorkflowUserType[];
  currentUserId?: number;
}

export const WorkflowDelegationsPanel: React.FC<
  WorkflowDelegationsPanelProps
> = ({ isAdmin, users, userTypes, currentUserId }) => {
  const [subTab, setSubTab] = useState<'delegations' | 'limits'>('delegations');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [delegations, setDelegations] = useState<WorkflowDelegation[]>([]);
  const [limits, setLimits] = useState<WorkflowApprovalLimit[]>([]);

  // Out-of-Office Backup form
  const [delegateeId, setDelegateeId] = useState('');
  const [startDate, setStartDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [endDate, setEndDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState('');

  // Admin Approval Limit form
  const [scopeType, setScopeType] = useState<'USER_TYPE' | 'USER'>('USER_TYPE');
  const [scopeId, setScopeId] = useState('');
  const [processType, setProcessType] = useState('EXPENSE_CLAIM');
  const [maxAmount, setMaxAmount] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [currency, setCurrency] = useState('INR');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const delRes = await listWorkflowDelegations({ scope: 'all' });
      setDelegations(delRes.delegations || delRes.data?.delegations || []);
      if (isAdmin) {
        const limRes = await listWorkflowApprovalLimits();
        setLimits(limRes.limits || limRes.data?.limits || []);
      }
    } catch (err: any) {
      Alert.alert(
        'Error',
        err?.message || 'Failed to load backup & limit settings.'
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveBackup = async () => {
    if (!delegateeId || !startDate || !endDate) {
      Alert.alert(
        'Missing Information',
        'Please select a backup person, start date, and end date.'
      );
      return;
    }
    setSaving(true);
    try {
      const res = await createWorkflowDelegation({
        delegatee_id: Number(delegateeId),
        start_at: `${startDate}T00:00:00`,
        end_at: `${endDate}T23:59:59`,
        reason: reason.trim() || null,
      });
      if (res.success === false) {
        Alert.alert('Save Failed', res.message || 'Could not save backup.');
      } else {
        setDelegateeId('');
        setReason('');
        Alert.alert('Saved', 'Out-of-office backup schedule saved.');
        await loadData();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save backup.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDelegation = (item: WorkflowDelegation) => {
    Alert.alert(
      'Remove Backup Schedule',
      `Remove backup to ${item.delegatee_name || 'this user'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deleteWorkflowDelegation(item.id);
              if (res.success === false) {
                Alert.alert('Error', res.message || 'Could not delete.');
              } else {
                await loadData();
              }
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Delete failed.');
            }
          },
        },
      ]
    );
  };

  const handleSaveLimit = async () => {
    if (!scopeId) {
      Alert.alert('Select Target', 'Please choose a role or user.');
      return;
    }
    setSaving(true);
    try {
      const res = await upsertWorkflowApprovalLimit({
        scope_type: scopeType,
        scope_id: Number(scopeId),
        process_type: processType,
        max_amount: maxAmount !== '' ? Number(maxAmount) : null,
        max_hours: maxHours !== '' ? Number(maxHours) : null,
        currency: currency.trim() || 'INR',
      });
      if (res.success === false) {
        Alert.alert('Save Failed', res.message || 'Could not save limit.');
      } else {
        setMaxAmount('');
        setMaxHours('');
        Alert.alert('Saved', 'Approval spending/hours limit saved.');
        await loadData();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save limit.');
    } finally {
      setSaving(false);
    }
  };

  const backupUserOptions = users
    .filter((u) => !currentUserId || u.id !== currentUserId)
    .map((u) => ({
      value: String(u.id),
      label: u.name,
      subtitle: u.designation || u.email,
    }));

  const scopeTargetOptions =
    scopeType === 'USER_TYPE'
      ? userTypes.map((ut) => ({
          value: String(ut.id),
          label: ut.type_name || ut.user_type || `Role #${ut.id}`,
        }))
      : users.map((u) => ({
          value: String(u.id),
          label: u.name,
          subtitle: u.designation,
        }));

  const processOptions = [
    { value: 'EXPENSE_CLAIM', label: 'Expense Claim' },
    { value: 'TIMESHEET', label: 'Timesheet' },
    { value: 'ALL', label: 'All Request Types' },
  ];

  return (
    <View style={{ gap: 12 }}>
      {isAdmin ? (
        <View style={styles.segmentRow}>
          <TouchableOpacity
            onPress={() => setSubTab('delegations')}
            style={[
              styles.segmentBtn,
              subTab === 'delegations' && styles.segmentBtnActive,
            ]}
          >
            <UserCheck
              size={14}
              color={subTab === 'delegations' ? '#FFFFFF' : WF_COLORS.muted}
            />
            <Text
              style={[
                styles.segmentText,
                subTab === 'delegations' && { color: '#FFFFFF' },
              ]}
            >
              Out-of-Office Backup
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('limits')}
            style={[
              styles.segmentBtn,
              subTab === 'limits' && styles.segmentBtnActive,
            ]}
          >
            <Shield
              size={14}
              color={subTab === 'limits' ? '#FFFFFF' : WF_COLORS.muted}
            />
            <Text
              style={[
                styles.segmentText,
                subTab === 'limits' && { color: '#FFFFFF' },
              ]}
            >
              Approval Limits
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="small" color={WF_COLORS.sky} />
          <Text style={styles.loaderText}>Loading settings...</Text>
        </View>
      ) : subTab === 'delegations' ? (
        <>
          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerText}>
              Going on leave or travel? Set a teammate as your temporary backup
              so approvals never get stuck waiting on you.
            </Text>
          </View>

          {/* Backup Form */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Schedule Out-of-Office Backup</Text>
            <WorkflowSelectField
              label="Backup Approver *"
              value={delegateeId}
              options={backupUserOptions}
              placeholder="Choose teammate..."
              onChange={setDelegateeId}
            />

            <View style={styles.dateRow}>
              <View style={{ flex: 1 }}>
                <DateTimePickerField
                  label="Start Date *"
                  mode="date"
                  value={startDate}
                  onChange={setStartDate}
                />
              </View>
              <View style={{ flex: 1 }}>
                <DateTimePickerField
                  label="End Date *"
                  mode="date"
                  value={endDate}
                  onChange={setEndDate}
                />
              </View>
            </View>

            <Text style={styles.fieldLabel}>Reason (Optional)</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="e.g., Annual leave, Business travel"
              placeholderTextColor="#94A3B8"
              style={styles.textInput}
            />

            <TouchableOpacity
              disabled={saving}
              onPress={handleSaveBackup}
              style={styles.primaryBtn}
            >
              <Plus size={15} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>
                {saving ? 'Saving...' : 'Save Backup'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Existing Delegations */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Backup Schedules ({delegations.length})
            </Text>
            {delegations.length === 0 ? (
              <Text style={styles.emptyText}>
                No backup approvers scheduled.
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {delegations.map((del) => (
                  <View key={del.id} style={styles.listRowCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowMainText}>
                        {del.delegator_name || 'User'} →{' '}
                        {del.delegatee_name || 'Backup'}
                      </Text>
                      <View style={styles.rowSubRow}>
                        <Calendar size={11} color={WF_COLORS.muted} />
                        <Text style={styles.rowSubText}>
                          {formatShortDate(del.start_at)} to{' '}
                          {formatShortDate(del.end_at)}
                        </Text>
                      </View>
                      {del.reason ? (
                        <Text style={styles.rowReason}>{del.reason}</Text>
                      ) : null}
                    </View>
                    <TouchableOpacity
                      onPress={() => handleDeleteDelegation(del)}
                      style={styles.deleteBtn}
                    >
                      <Trash2 size={15} color="#E11D48" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </View>
        </>
      ) : (
        <>
          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerText}>
              Set maximum financial amount or hours a role or user can approve
              before higher escalation is required.
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Configure Approval Limit</Text>

            <WorkflowSelectField
              label="Applies To"
              value={scopeType}
              options={[
                { value: 'USER_TYPE', label: 'Role / User Type' },
                { value: 'USER', label: 'Specific User' },
              ]}
              onChange={(v) => {
                setScopeType(v as 'USER_TYPE' | 'USER');
                setScopeId('');
              }}
              searchable={false}
            />

            <WorkflowSelectField
              label={scopeType === 'USER_TYPE' ? 'Select Role *' : 'Select User *'}
              value={scopeId}
              options={scopeTargetOptions}
              placeholder="Choose..."
              onChange={setScopeId}
            />

            <WorkflowSelectField
              label="Request Type"
              value={processType}
              options={processOptions}
              onChange={setProcessType}
              searchable={false}
            />

            <View style={styles.dateRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Max Amount</Text>
                <TextInput
                  value={maxAmount}
                  onChangeText={setMaxAmount}
                  keyboardType="numeric"
                  placeholder="e.g., 50000"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Max Hours</Text>
                <TextInput
                  value={maxHours}
                  onChangeText={setMaxHours}
                  keyboardType="numeric"
                  placeholder="e.g., 45"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
              <View style={{ width: 76 }}>
                <Text style={styles.fieldLabel}>Currency</Text>
                <TextInput
                  value={currency}
                  onChangeText={setCurrency}
                  placeholder="INR"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            <TouchableOpacity
              disabled={saving}
              onPress={handleSaveLimit}
              style={styles.primaryBtn}
            >
              <Plus size={15} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>
                {saving ? 'Saving...' : 'Save Approval Limit'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Configured Limits ({limits.length})
            </Text>
            {limits.length === 0 ? (
              <Text style={styles.emptyText}>
                No custom approval limits configured.
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {limits.map((lim) => (
                  <View key={lim.id} style={styles.listRowCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowMainText}>
                        {lim.scope_label || `${lim.scope_type} #${lim.scope_id}`}
                      </Text>
                      <Text style={styles.rowSubText}>
                        {PROCESS_TYPE_META[lim.process_type]?.label ||
                          lim.process_type}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      {lim.max_amount != null ? (
                        <Text style={styles.limitVal}>
                          {lim.currency || 'INR'}{' '}
                          {Number(lim.max_amount).toLocaleString()}
                        </Text>
                      ) : null}
                      {lim.max_hours != null ? (
                        <Text style={styles.rowSubText}>
                          {lim.max_hours} hrs max
                        </Text>
                      ) : null}
                    </View>
                  </View>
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
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
  },
  segmentBtnActive: {
    backgroundColor: WF_COLORS.navy,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  loaderBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  loaderText: {
    fontSize: 12,
    color: WF_COLORS.muted,
  },
  infoBanner: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    padding: 12,
  },
  infoBannerText: {
    fontSize: 12,
    color: WF_COLORS.navy,
    lineHeight: 17,
    fontWeight: '600',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    padding: 14,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: WF_COLORS.text,
    marginBottom: 10,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
    marginBottom: 5,
  },
  textInput: {
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: WF_COLORS.text,
    backgroundColor: '#FFFFFF',
    marginBottom: 10,
  },
  primaryBtn: {
    backgroundColor: WF_COLORS.sky,
    borderRadius: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 12,
    color: WF_COLORS.muted,
    paddingVertical: 14,
  },
  listRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 11,
  },
  rowMainText: {
    fontSize: 13,
    fontWeight: '700',
    color: WF_COLORS.text,
  },
  rowSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 3,
  },
  rowSubText: {
    fontSize: 11,
    color: WF_COLORS.muted,
  },
  rowReason: {
    fontSize: 11,
    color: WF_COLORS.navy,
    marginTop: 3,
    fontStyle: 'italic',
  },
  deleteBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#FFF1F2',
  },
  limitVal: {
    fontSize: 13,
    fontWeight: '800',
    color: WF_COLORS.navy,
  },
});
