import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  FileText,
  Layers,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react-native';
import type { RootStackParamList } from '../../navigation/types';

export const WF_COLORS = {
  navy: '#17365D',
  sky: '#2878C7',
  bg: '#F6F8FB',
  surface: '#FFFFFF',
  text: '#17212F',
  muted: '#5B6573',
  border: '#E2E8F0',
  softBg: '#F8FAFC',
};

export interface ProcessTypeMeta {
  key: string;
  label: string;
  shortLabel: string;
  bg: string;
  text: string;
  border: string;
}

export const PROCESS_TYPE_META: Record<string, ProcessTypeMeta> = {
  EXPENSE_CLAIM: {
    key: 'EXPENSE_CLAIM',
    label: 'Expense Claim',
    shortLabel: 'Expense',
    bg: '#EFF6FF',
    text: '#1D4ED8',
    border: '#BFDBFE',
  },
  TIMESHEET: {
    key: 'TIMESHEET',
    label: 'Timesheet',
    shortLabel: 'Timesheet',
    bg: '#ECFDF5',
    text: '#047857',
    border: '#A7F3D0',
  },
  DOCUMENT_REVIEW: {
    key: 'DOCUMENT_REVIEW',
    label: 'Document Review',
    shortLabel: 'Document',
    bg: '#EEF2FF',
    text: '#4338CA',
    border: '#C7D2FE',
  },
  ACCESS_REQUEST: {
    key: 'ACCESS_REQUEST',
    label: 'Access Request',
    shortLabel: 'Access',
    bg: '#FFFBEB',
    text: '#B45309',
    border: '#FDE68A',
  },
  ADMIN_REQUEST: {
    key: 'ADMIN_REQUEST',
    label: 'Administrative Request',
    shortLabel: 'Admin',
    bg: '#F5F3FF',
    text: '#6D28D9',
    border: '#DDD6FE',
  },
};

export const STATUS_STYLE_MAP: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  DRAFT: { bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' },
  SUBMITTED: { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  IN_REVIEW: { bg: '#E0F2FE', text: '#0369A1', border: '#BAE6FD' },
  PENDING: { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  WAITING: { bg: '#F8FAFC', text: '#64748B', border: '#E2E8F0' },
  CHANGES_REQUESTED: { bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  APPROVED: { bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' },
  REJECTED: { bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
  ESCALATED: { bg: '#FFF7ED', text: '#C2410C', border: '#FED7AA' },
  CANCELLED: { bg: '#F1F5F9', text: '#64748B', border: '#CBD5E1' },
  SKIPPED: { bg: '#F8FAFC', text: '#94A3B8', border: '#E2E8F0' },
  EXPIRED: { bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
};

export const STATUS_LABEL_MAP: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  IN_REVIEW: 'In Review',
  PENDING: 'Pending Action',
  WAITING: 'Waiting',
  CHANGES_REQUESTED: 'Returned for Edit',
  APPROVED: 'Approved',
  REJECTED: 'Declined',
  ESCALATED: 'Escalated',
  CANCELLED: 'Cancelled',
  SKIPPED: 'Skipped',
  EXPIRED: 'Expired',
};

export const APPROVER_SOURCE_LABEL_MAP: Record<string, string> = {
  REPORTING_MANAGER: 'Reporting Manager',
  SKIP_LEVEL_MANAGER: 'Skip-Level Manager',
  DEPARTMENT_HEAD: 'Department Head',
  PROJECT_MANAGER: 'Project Manager',
  FINANCE_REVIEWER: 'Finance Reviewer',
  RESOURCE_OWNER: 'Resource / Document Owner',
  USER_TYPE: 'User Role / Type',
  ROLE: 'Role / User Type',
  SPECIFIC_USER: 'Specific User',
  ADMIN_USER: 'Company Administrator',
  ADMIN: 'Company Admin',
  REQUESTER_SELF: 'Requester',
  FALLBACK: 'Fallback Approver',
};

export const APPROVER_TYPE_OPTIONS = [
  { value: 'REPORTING_MANAGER', label: 'Reporting Manager' },
  { value: 'DEPARTMENT_HEAD', label: 'Department Head' },
  { value: 'PROJECT_MANAGER', label: 'Project Manager' },
  { value: 'FINANCE_REVIEWER', label: 'Finance Reviewer' },
  { value: 'RESOURCE_OWNER', label: 'Resource / Document Owner' },
  { value: 'USER_TYPE', label: 'User Role / Type' },
  { value: 'SPECIFIC_USER', label: 'Specific User' },
  { value: 'ADMIN_USER', label: 'Company Administrator' },
];

export const getProcessIcon = (type: string, color: string, size = 12) => {
  switch (type) {
    case 'EXPENSE_CLAIM':
      return <Receipt size={size} color={color} />;
    case 'TIMESHEET':
      return <Clock size={size} color={color} />;
    case 'DOCUMENT_REVIEW':
      return <FileText size={size} color={color} />;
    case 'ACCESS_REQUEST':
      return <ShieldCheck size={size} color={color} />;
    case 'ADMIN_REQUEST':
      return <Sparkles size={size} color={color} />;
    default:
      return <FileText size={size} color={color} />;
  }
};

export const ProcessBadge: React.FC<{ type: string; compact?: boolean }> = ({
  type,
  compact = false,
}) => {
  const meta = PROCESS_TYPE_META[type] || PROCESS_TYPE_META.ADMIN_REQUEST;
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: meta.bg,
          borderColor: meta.border,
          paddingHorizontal: compact ? 7 : 9,
          paddingVertical: compact ? 3 : 4,
        },
      ]}
    >
      {getProcessIcon(type, meta.text, compact ? 10 : 12)}
      <Text
        style={[
          styles.badgeText,
          { color: meta.text, fontSize: compact ? 10 : 11 },
        ]}
        numberOfLines={1}
      >
        {compact ? meta.shortLabel : meta.label}
      </Text>
    </View>
  );
};

export const WorkflowStatusBadge: React.FC<{ status?: string | null }> = ({
  status,
}) => {
  const key = status || 'PENDING';
  const styleCfg = STATUS_STYLE_MAP[key] || STATUS_STYLE_MAP.PENDING;
  const label = STATUS_LABEL_MAP[key] || key;
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: styleCfg.bg,
          borderColor: styleCfg.border,
          paddingHorizontal: 8,
          paddingVertical: 3,
        },
      ]}
    >
      <Text style={[styles.badgeText, { color: styleCfg.text, fontSize: 10 }]}>
        {label}
      </Text>
    </View>
  );
};

export const getSourceEntityMobileTarget = (
  sourceEntityType?: string | null
): { screen: keyof RootStackParamList; label: string } | null => {
  if (!sourceEntityType) return null;
  if (sourceEntityType === 'expense_claim') {
    return { screen: 'ExpensesScreen', label: 'View Expense' };
  }
  if (sourceEntityType === 'document') {
    return { screen: 'DocumentCenterScreen', label: 'View Document' };
  }
  if (sourceEntityType === 'timesheet') {
    return { screen: 'TimesheetsScreen', label: 'Open Timesheets' };
  }
  if (sourceEntityType === 'doc_access_request') {
    return { screen: 'DocumentCenterScreen', label: 'View Access Request' };
  }
  return null;
};

export const formatSlaCountdown = (
  slaDueAt?: string | null
): { text: string; overdue: boolean } | null => {
  if (!slaDueAt) return null;
  const diffMs = new Date(slaDueAt).getTime() - Date.now();
  if (Number.isNaN(diffMs)) return null;
  if (diffMs <= 0) {
    return { text: 'Overdue', overdue: true };
  }
  const hrs = Math.floor(diffMs / 3600000);
  const mins = Math.floor((diffMs % 3600000) / 60000);
  return {
    text: hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`,
    overdue: false,
  };
};

export const formatShortDate = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString();
};

export const formatDateTime = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleString();
};

export interface SelectOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface WorkflowSelectFieldProps {
  label?: string;
  value: string;
  options: SelectOption[];
  placeholder?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  searchable?: boolean;
}

export const WorkflowSelectField: React.FC<WorkflowSelectFieldProps> = ({
  label,
  value,
  options,
  placeholder = 'Select option...',
  onChange,
  disabled = false,
  searchable = true,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(
    () => options.find((o) => String(o.value) === String(value)),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(q))
    );
  }, [options, query]);

  return (
    <View style={{ marginBottom: 10 }}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TouchableOpacity
        disabled={disabled}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        style={[
          styles.selectTrigger,
          disabled && { opacity: 0.6, backgroundColor: '#F1F5F9' },
        ]}
        activeOpacity={0.75}
      >
        <Text
          style={[
            styles.selectTriggerText,
            !selected && { color: '#94A3B8' },
          ]}
          numberOfLines={1}
        >
          {selected ? selected.label : placeholder}
        </Text>
        <ChevronDown size={16} color={WF_COLORS.muted} />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            onPress={() => setOpen(false)}
          />
          <View style={styles.pickerSheet}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>
                {label || 'Choose Option'}
              </Text>
              <TouchableOpacity
                onPress={() => setOpen(false)}
                style={styles.closeIconBtn}
              >
                <X size={18} color={WF_COLORS.muted} />
              </TouchableOpacity>
            </View>
            {searchable && options.length > 6 ? (
              <View style={styles.pickerSearchWrap}>
                <Search size={14} color="#94A3B8" />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search..."
                  placeholderTextColor="#94A3B8"
                  style={styles.pickerSearchInput}
                />
              </View>
            ) : null}
            <ScrollView style={{ maxHeight: 340 }}>
              {filtered.length === 0 ? (
                <Text style={styles.emptyOptionText}>No matching options</Text>
              ) : (
                filtered.map((opt) => {
                  const isSelected = String(opt.value) === String(value);
                  return (
                    <TouchableOpacity
                      key={`${opt.value}_${opt.label}`}
                      onPress={() => {
                        onChange(String(opt.value));
                        setOpen(false);
                      }}
                      style={[
                        styles.optionRow,
                        isSelected && { backgroundColor: '#EFF6FF' },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.optionLabel,
                            isSelected && { color: WF_COLORS.navy, fontWeight: '700' },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {opt.subtitle ? (
                          <Text style={styles.optionSub}>{opt.subtitle}</Text>
                        ) : null}
                      </View>
                      {isSelected ? (
                        <Check size={16} color={WF_COLORS.sky} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

export interface WorkflowNavTabItem {
  key: 'inbox' | 'delegations' | 'templates' | 'designer' | 'reports';
  label: string;
  adminOnly?: boolean;
}

export const WORKFLOW_NAV_TABS: WorkflowNavTabItem[] = [
  { key: 'inbox', label: 'Approvals' },
  { key: 'delegations', label: 'Out-of-Office Backup' },
  { key: 'templates', label: 'Templates', adminOnly: true },
  { key: 'designer', label: 'Rule Builder', adminOnly: true },
  { key: 'reports', label: 'History & Reports', adminOnly: true },
];

export const renderNavTabIcon = (
  key: WorkflowNavTabItem['key'],
  color: string
) => {
  switch (key) {
    case 'inbox':
      return <AlertTriangle size={14} color={color} />;
    case 'delegations':
      return <UserCheck size={14} color={color} />;
    case 'templates':
      return <BookOpen size={14} color={color} />;
    case 'designer':
      return <Layers size={14} color={color} />;
    case 'reports':
      return <BarChart3 size={14} color={color} />;
  }
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.text,
    marginBottom: 5,
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  selectTriggerText: {
    fontSize: 13,
    fontWeight: '600',
    color: WF_COLORS.text,
    flex: 1,
    marginRight: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  pickerSheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: WF_COLORS.border,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  pickerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: WF_COLORS.text,
  },
  closeIconBtn: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  pickerSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: WF_COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 13,
    color: WF_COLORS.text,
    paddingVertical: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
    marginBottom: 2,
  },
  optionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: WF_COLORS.text,
  },
  optionSub: {
    fontSize: 11,
    color: WF_COLORS.muted,
    marginTop: 2,
  },
  emptyOptionText: {
    textAlign: 'center',
    color: WF_COLORS.muted,
    fontSize: 12,
    paddingVertical: 20,
  },
});
