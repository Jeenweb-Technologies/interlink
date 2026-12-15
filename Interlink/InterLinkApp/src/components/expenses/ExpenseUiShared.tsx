import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
  StyleSheet,
  Share,
} from 'react-native';
import {
  FileText,
  Send,
  Hourglass,
  HelpCircle,
  Scale,
  CheckCircle2,
  ArrowLeftRight,
  BadgeCheck,
  XCircle,
  Ban,
  Tag,
  ChevronDown,
  Search,
  X,
  Check,
} from 'lucide-react-native';

export const CLAIM_STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; border: string; Icon: any }
> = {
  DRAFT: {
    label: 'Draft',
    bg: '#F1F5F9',
    text: '#334155',
    border: '#E2E8F0',
    Icon: FileText,
  },
  SUBMITTED: {
    label: 'Submitted',
    bg: '#EFF6FF',
    text: '#1D4ED8',
    border: '#BFDBFE',
    Icon: Send,
  },
  IN_REVIEW: {
    label: 'In Review',
    bg: '#EEF2FF',
    text: '#4338CA',
    border: '#C7D2FE',
    Icon: Hourglass,
  },
  CLARIFICATION_REQUESTED: {
    label: 'Clarification Needed',
    bg: '#FFFBEB',
    text: '#92400E',
    border: '#FDE68A',
    Icon: HelpCircle,
  },
  FINANCE_REVIEW: {
    label: 'Finance Review',
    bg: '#F5F3FF',
    text: '#6D28D9',
    border: '#DDD6FE',
    Icon: Scale,
  },
  APPROVED: {
    label: 'Approved',
    bg: '#ECFDF5',
    text: '#047857',
    border: '#A7F3D0',
    Icon: CheckCircle2,
  },
  REIMBURSEMENT_PROCESSING: {
    label: 'Processing Payout',
    bg: '#ECFEFF',
    text: '#0E7490',
    border: '#A5F3FC',
    Icon: ArrowLeftRight,
  },
  PAID: {
    label: 'Paid',
    bg: '#F0FDFA',
    text: '#115E59',
    border: '#99F6E4',
    Icon: BadgeCheck,
  },
  REJECTED: {
    label: 'Rejected',
    bg: '#FFF1F2',
    text: '#BE123C',
    border: '#FECDD3',
    Icon: XCircle,
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: '#F1F5F9',
    text: '#64748B',
    border: '#E2E8F0',
    Icon: Ban,
  },
};

export const REIMBURSEMENT_STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  UNPAID: { label: 'Unpaid', bg: '#F1F5F9', text: '#475569', border: '#E2E8F0' },
  SCHEDULED: { label: 'Scheduled', bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  PROCESSING: { label: 'Processing', bg: '#ECFEFF', text: '#0E7490', border: '#A5F3FC' },
  PAID: { label: 'Paid', bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' },
  FAILED: { label: 'Failed', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
};

export const ClaimStatusBadge: React.FC<{ status?: string | null }> = ({ status }) => {
  const key = status || 'DRAFT';
  const meta = CLAIM_STATUS_META[key] || {
    label: key,
    bg: '#F1F5F9',
    text: '#475569',
    border: '#E2E8F0',
    Icon: Tag,
  };
  const IconComp = meta.Icon;
  return (
    <View
      style={[
        styles.badgePill,
        { backgroundColor: meta.bg, borderColor: meta.border },
      ]}
    >
      <IconComp size={10} color={meta.text} />
      <Text style={[styles.badgeText, { color: meta.text }]}>{meta.label}</Text>
    </View>
  );
};

export const ReimbursementStatusBadge: React.FC<{ status?: string | null }> = ({ status }) => {
  const key = status || 'UNPAID';
  const meta = REIMBURSEMENT_STATUS_META[key] || REIMBURSEMENT_STATUS_META.UNPAID;
  return (
    <View
      style={[
        styles.badgePill,
        { backgroundColor: meta.bg, borderColor: meta.border },
      ]}
    >
      <Text style={[styles.badgeText, { color: meta.text }]}>{meta.label}</Text>
    </View>
  );
};

export interface SelectOptionItem {
  value: string;
  label: string;
  subLabel?: string;
  disabled?: boolean;
}

interface OptionSelectFieldProps {
  value: string;
  options: SelectOptionItem[];
  placeholder?: string;
  title?: string;
  disabled?: boolean;
  searchable?: boolean;
  onChange: (val: string) => void;
}

export const OptionSelectField: React.FC<OptionSelectFieldProps> = ({
  value,
  options,
  placeholder = 'Select...',
  title = 'Select Option',
  disabled = false,
  searchable = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedOpt = options.find((o) => String(o.value) === String(value));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subLabel || '').toLowerCase().includes(q)
    );
  }, [options, search]);

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.75}
        disabled={disabled}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
        style={[styles.selectTrigger, disabled && styles.selectTriggerDisabled]}
      >
        <Text
          style={[
            styles.selectTriggerText,
            !selectedOpt && styles.selectPlaceholderText,
          ]}
          numberOfLines={1}
        >
          {selectedOpt ? selectedOpt.label : placeholder}
        </Text>
        <ChevronDown size={15} color="#64748B" />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.pickerOverlay}>
          <TouchableOpacity
            style={styles.pickerBackdrop}
            activeOpacity={1}
            onPress={() => setOpen(false)}
          />
          <View style={styles.pickerSheet}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>{title}</Text>
              <TouchableOpacity onPress={() => setOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {(searchable || options.length > 7) && (
              <View style={styles.pickerSearchWrap}>
                <Search size={14} color="#94A3B8" />
                <TextInput
                  style={styles.pickerSearchInput}
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search..."
                  placeholderTextColor="#94A3B8"
                />
              </View>
            )}

            <FlatList
              data={filtered}
              keyExtractor={(item, idx) => `${item.value}-${idx}`}
              style={styles.pickerList}
              renderItem={({ item }) => {
                const isSelected = String(item.value) === String(value);
                return (
                  <TouchableOpacity
                    disabled={item.disabled}
                    style={[
                      styles.pickerRow,
                      isSelected && styles.pickerRowActive,
                      item.disabled && styles.pickerRowDisabled,
                    ]}
                    onPress={() => {
                      onChange(String(item.value));
                      setOpen(false);
                    }}
                  >
                    <View style={styles.flex1}>
                      <Text
                        style={[
                          styles.pickerRowText,
                          isSelected && styles.pickerRowTextActive,
                          item.disabled && styles.pickerRowTextDisabled,
                        ]}
                      >
                        {item.label}
                      </Text>
                      {item.subLabel ? (
                        <Text style={styles.pickerSubText}>{item.subLabel}</Text>
                      ) : null}
                    </View>
                    {isSelected && <Check size={16} color="#0056CF" />}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.pickerEmptyText}>No matching options</Text>
              }
            />
          </View>
        </View>
      </Modal>
    </>
  );
};

export const shareExportRows = async (rows: any[], title: string) => {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: any) => {
    const s = v === null || v === undefined ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csvLines = [
    headers.map(esc).join(','),
    ...rows.map((r) => headers.map((h) => esc(r[h])).join(',')),
  ];
  await Share.share({
    title,
    message: csvLines.join('\n'),
  });
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectTriggerDisabled: {
    backgroundColor: '#F1F5F9',
    opacity: 0.75,
  },
  selectTriggerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  selectPlaceholderText: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  pickerOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  pickerBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  pickerSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    maxHeight: '72%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  pickerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  pickerSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#0F172A',
    padding: 0,
  },
  pickerList: {
    maxHeight: 360,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  pickerRowActive: {
    backgroundColor: '#EFF6FF',
  },
  pickerRowDisabled: {
    opacity: 0.45,
    backgroundColor: '#F8FAFC',
  },
  pickerRowText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  pickerRowTextActive: {
    color: '#0056CF',
    fontWeight: '700',
  },
  pickerRowTextDisabled: {
    color: '#94A3B8',
  },
  pickerSubText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  pickerEmptyText: {
    padding: 20,
    textAlign: 'center',
    fontSize: 12.5,
    color: '#94A3B8',
  },
});
