import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import {
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  FileArchive,
  File,
  ShieldAlert,
} from 'lucide-react-native';

export const CLASSIFICATION_META: Record<
  string,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  public: {
    label: 'Public',
    bg: '#ECFDF5',
    text: '#15803D',
    border: '#BBF7D0',
    dot: '#10B981',
  },
  internal: {
    label: 'Internal',
    bg: '#EFF6FF',
    text: '#2878C7',
    border: '#BFDBFE',
    dot: '#2878C7',
  },
  confidential: {
    label: 'Confidential',
    bg: '#FFFBEB',
    text: '#92400E',
    border: '#FDE68A',
    dot: '#F59E0B',
  },
  highly_confidential: {
    label: 'Highly Confidential',
    bg: '#FFF7ED',
    text: '#9A3412',
    border: '#FED7AA',
    dot: '#F97316',
  },
  restricted: {
    label: 'Restricted',
    bg: '#FFF1F2',
    text: '#BE123C',
    border: '#FECDD3',
    dot: '#E11D48',
  },
};

export const PRIORITY_META: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  low: { label: 'Low', bg: '#F1F5F9', text: '#475569', border: '#E2E8F0' },
  medium: { label: 'Medium', bg: '#F0F9FF', text: '#0369A1', border: '#BAE6FD' },
  high: { label: 'High', bg: '#FFFBEB', text: '#B45309', border: '#FDE68A' },
  urgent: { label: 'Urgent', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
};

export const SCAN_META: Record<
  string,
  { label: string; bg: string; text: string; border: string }
> = {
  pending: { label: 'Scanning...', bg: '#F0F9FF', text: '#0369A1', border: '#BAE6FD' },
  clean: { label: 'Verified Clean', bg: '#ECFDF5', text: '#15803D', border: '#BBF7D0' },
  unsupported: { label: 'No Preview', bg: '#F1F5F9', text: '#334155', border: '#E2E8F0' },
  infected: { label: 'Quarantined', bg: '#FFF1F2', text: '#BE123C', border: '#FECDD3' },
};

export const formatBytes = (bytes: number = 0): string => {
  const val = Number(bytes) || 0;
  if (val === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(val) / Math.log(1024)), units.length - 1);
  const num = val / Math.pow(1024, idx);
  return `${num >= 10 || idx === 0 ? num.toFixed(0) : num.toFixed(1)} ${units[idx]}`;
};

export const getFileVisual = (extension = '', mimeType = '') => {
  const ext = String(extension || '').toLowerCase();
  const mime = String(mimeType || '').toLowerCase();
  if (ext === '.pdf' || mime === 'application/pdf') {
    return { Icon: FileText, color: '#E11D48', bg: '#FFF1F2' };
  }
  if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) {
    return { Icon: ImageIcon, color: '#7C3AED', bg: '#F5F3FF' };
  }
  if (['.xls', '.xlsx', '.csv'].includes(ext)) {
    return { Icon: FileSpreadsheet, color: '#059669', bg: '#ECFDF5' };
  }
  if (['.doc', '.docx', '.ppt', '.pptx', '.txt', '.md'].includes(ext)) {
    return { Icon: FileText, color: '#2878C7', bg: '#EFF6FF' };
  }
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) {
    return { Icon: FileArchive, color: '#D97706', bg: '#FFFBEB' };
  }
  return { Icon: File, color: '#5B6573', bg: '#F1F5F9' };
};

export const ClassificationBadge: React.FC<{ level?: string }> = ({ level = 'internal' }) => {
  const cfg = CLASSIFICATION_META[level] || CLASSIFICATION_META.internal;
  return (
    <View style={[badgeStyles.pill, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
      <View style={[badgeStyles.dot, { backgroundColor: cfg.dot }]} />
      <Text style={[badgeStyles.pillBoldText, { color: cfg.text }]}>{cfg.label}</Text>
    </View>
  );
};

export const PriorityBadge: React.FC<{ priority?: string }> = ({ priority = 'medium' }) => {
  const cfg = PRIORITY_META[priority] || PRIORITY_META.medium;
  return (
    <View style={[badgeStyles.pill, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
      <Text style={[badgeStyles.pillSemiText, { color: cfg.text }]}>{cfg.label}</Text>
    </View>
  );
};

export const ScanBadge: React.FC<{ scanStatus?: string }> = ({ scanStatus = 'clean' }) => {
  const cfg = SCAN_META[scanStatus] || SCAN_META.clean;
  return (
    <View style={[badgeStyles.pill, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
      {scanStatus === 'infected' && <ShieldAlert size={11} color={cfg.text} />}
      <Text style={[badgeStyles.pillSemiText, { color: cfg.text }]}>{cfg.label}</Text>
    </View>
  );
};

const badgeStyles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pillBoldText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  pillSemiText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
});
