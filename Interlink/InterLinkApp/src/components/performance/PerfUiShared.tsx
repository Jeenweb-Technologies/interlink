import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
  StyleSheet,
} from 'react-native';
import {
  ShieldCheck,
  EyeOff,
  Eye,
  ChevronDown,
  Search,
  X,
  Check,
  Minus,
  Plus,
} from 'lucide-react-native';

export const GOAL_TYPE_LABELS: Record<string, string> = {
  OBJECTIVE: 'Main Goal',
  KEY_RESULT: 'Sub-Goal',
  KPI_TARGET: 'Metric Target',
};

export const GOAL_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  ON_TRACK: 'On Track',
  AT_RISK: 'Needs Attention',
  BEHIND: 'Behind Schedule',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const REVIEW_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Not Started',
  SELF_IN_PROGRESS: 'Draft Saved',
  SELF_SUBMITTED: 'Waiting for Manager',
  MANAGER_IN_PROGRESS: 'Manager Reviewing',
  RELEASED: 'Published',
};

export const CYCLE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Open',
  RELEASED: 'Published',
  ARCHIVED: 'Archived',
};

export const KPI_DIRECTION_LABELS: Record<string, string> = {
  HIGHER_IS_BETTER: 'Higher is better',
  LOWER_IS_BETTER: 'Lower is better',
  TARGET_RANGE: 'Stay on target',
};

export const SKILL_LEVELS = [
  { level: 1, short: '1 · Beginner', label: 'Beginner' },
  { level: 2, short: '2 · Developing', label: 'Developing' },
  { level: 3, short: '3 · Independent', label: 'Independent' },
  { level: 4, short: '4 · Advanced', label: 'Advanced' },
  { level: 5, short: '5 · Expert', label: 'Expert' },
];

export const GOAL_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  DRAFT: { bg: '#F1F5F9', text: '#334155' },
  ON_TRACK: { bg: '#ECFDF5', text: '#047857' },
  AT_RISK: { bg: '#FFFBEB', text: '#B45309' },
  BEHIND: { bg: '#FFF1F2', text: '#BE123C' },
  COMPLETED: { bg: '#EFF6FF', text: '#2878C7' },
  CANCELLED: { bg: '#F1F5F9', text: '#94A3B8' },
};

export const formatPerfLabel = (
  map: Record<string, string>,
  key?: string | null,
  fallback = '—'
): string => {
  if (!key) return fallback;
  return map[key] || String(key).replace(/_/g, ' ');
};

export const GoalProgressBar: React.FC<{
  value?: number | string | null;
  label?: string;
  disabled?: boolean;
  onChange?: (pct: number) => void;
}> = ({ value = 0, label = 'Progress', disabled = false, onChange }) => {
  const pct = Math.max(0, Math.min(100, Math.round(Number(value || 0))));
  const barColor = pct >= 75 ? '#10B981' : pct >= 40 ? '#2878C7' : '#F59E0B';

  return (
    <View style={styles.progressWrap}>
      <View style={styles.progressHeader}>
        <Text style={styles.progressLbl} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.progressPct}>{pct}%</Text>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
      </View>
      {onChange && !disabled && (
        <View style={styles.progressStepperRow}>
          <TouchableOpacity
            style={styles.stepMiniBtn}
            onPress={() => onChange(Math.max(0, pct - 10))}
          >
            <Minus size={12} color="#17365D" />
          </TouchableOpacity>
          {[0, 25, 50, 75, 100].map((preset) => (
            <TouchableOpacity
              key={preset}
              style={[styles.presetPill, pct === preset && styles.presetPillActive]}
              onPress={() => onChange(preset)}
            >
              <Text
                style={[styles.presetPillText, pct === preset && styles.presetPillTextActive]}
              >
                {preset}%
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={styles.stepMiniBtn}
            onPress={() => onChange(Math.min(100, pct + 10))}
          >
            <Plus size={12} color="#17365D" />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

export const RatingScaleButtons: React.FC<{
  value?: number;
  disabled?: boolean;
  scale?: Array<{ score: number; label: string }>;
  onChange: (score: number) => void;
}> = ({ value = 0, disabled = false, scale = [], onChange }) => {
  const defaultScale = [
    { score: 1, label: 'Needs Improvement' },
    { score: 2, label: 'Developing' },
    { score: 3, label: 'Meets Expectations' },
    { score: 4, label: 'Exceeds Expectations' },
    { score: 5, label: 'Outstanding' },
  ];
  const items = Array.isArray(scale) && scale.length > 0 ? scale : defaultScale;

  return (
    <View style={styles.scaleWrap}>
      {items.map((item) => {
        const selected = Number(value) === Number(item.score);
        return (
          <TouchableOpacity
            key={item.score}
            disabled={disabled}
            onPress={() => onChange(Number(item.score))}
            style={[
              styles.scalePill,
              selected && styles.scalePillActive,
              disabled && styles.disabledBtn,
            ]}
          >
            <Text style={[styles.scaleScore, selected && { color: '#FFFFFF' }]}>
              {item.score}
            </Text>
            <Text style={[styles.scaleLbl, selected && { color: '#EFF6FF' }]}>
              · {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

export const SkillLevelButtons: React.FC<{
  label: string;
  value?: number | null;
  disabled?: boolean;
  allowUnset?: boolean;
  onChange: (val: any) => void;
}> = ({ label, value = 0, disabled = false, allowUnset = false, onChange }) => {
  const current = Number(value || 0);
  const foundLabel =
    current > 0
      ? SKILL_LEVELS.find((s) => s.level === current)?.label || `Level ${current}`
      : 'Not set';

  return (
    <View style={styles.skillLevelWrap}>
      <View style={styles.progressHeader}>
        <Text style={styles.skillLbl}>{label}</Text>
        <Text style={styles.skillCurrent}>{foundLabel}</Text>
      </View>
      <View style={styles.skillGrid}>
        {SKILL_LEVELS.map((item) => {
          const active = current === item.level;
          return (
            <TouchableOpacity
              key={item.level}
              disabled={disabled}
              onPress={() => {
                if (allowUnset && active) onChange('');
                else onChange(item.level);
              }}
              style={[
                styles.skillNumBtn,
                active && styles.skillNumBtnActive,
                disabled && styles.disabledBtn,
              ]}
            >
              <Text style={[styles.skillNumText, active && { color: '#FFFFFF' }]}>
                {item.level}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

export const AnonymityBadgePill: React.FC<{
  mode?: string | null;
  minThreshold?: number;
}> = ({ mode = 'ANONYMOUS_TO_SUBJECT', minThreshold = 3 }) => {
  if (mode === 'DOUBLE_BLIND_AGGREGATE') {
    return (
      <View style={[styles.anonPill, styles.anonDoubleBlind]}>
        <EyeOff size={11} color="#4338CA" />
        <Text style={[styles.anonText, { color: '#4338CA' }]}>
          Strictly Confidential (Hidden from colleague &amp; manager · Min {minThreshold} replies)
        </Text>
      </View>
    );
  }
  if (mode === 'NAMED') {
    return (
      <View style={[styles.anonPill, styles.anonNamed]}>
        <Eye size={11} color="#047857" />
        <Text style={[styles.anonText, { color: '#047857' }]}>
          Named (Your name is visible)
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.anonPill, styles.anonDefault]}>
      <ShieldCheck size={11} color="#2878C7" />
      <Text style={[styles.anonText, { color: '#17365D' }]}>
        Anonymous (Name hidden from colleague · Min {minThreshold} replies)
      </Text>
    </View>
  );
};

export interface PerfSelectOption {
  value: string;
  label: string;
  subLabel?: string;
}

export const PerfOptionSelect: React.FC<{
  value: string;
  options: PerfSelectOption[];
  placeholder?: string;
  title?: string;
  searchable?: boolean;
  disabled?: boolean;
  onChange: (val: string) => void;
}> = ({
  value,
  options,
  placeholder = 'Select...',
  title = 'Select Option',
  searchable = false,
  disabled = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selected = options.find((o) => String(o.value) === String(value));
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || (o.subLabel || '').toLowerCase().includes(q)
    );
  }, [options, search]);

  return (
    <>
      <TouchableOpacity
        disabled={disabled}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
        style={[styles.selectBox, disabled && styles.selectBoxDisabled]}
      >
        <Text style={[styles.selectBoxText, !selected && { color: '#94A3B8' }]} numberOfLines={1}>
          {selected ? selected.label : placeholder}
        </Text>
        <ChevronDown size={15} color="#5B6573" />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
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
                <X size={18} color="#5B6573" />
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
              style={{ maxHeight: 350 }}
              renderItem={({ item }) => {
                const active = String(item.value) === String(value);
                return (
                  <TouchableOpacity
                    style={[styles.pickerRow, active && styles.pickerRowActive]}
                    onPress={() => {
                      onChange(String(item.value));
                      setOpen(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.pickerRowText, active && styles.pickerRowTextActive]}>
                        {item.label}
                      </Text>
                      {item.subLabel ? (
                        <Text style={styles.pickerSubText}>{item.subLabel}</Text>
                      ) : null}
                    </View>
                    {active && <Check size={16} color="#17365D" />}
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.pickerEmpty}>No options available</Text>
              }
            />
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  disabledBtn: { opacity: 0.55 },
  progressWrap: { gap: 5 },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressLbl: { fontSize: 11.5, fontWeight: '600', color: '#17212F', flex: 1 },
  progressPct: { fontSize: 11.5, fontWeight: '800', color: '#2878C7' },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 999 },
  progressStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: 3,
  },
  stepMiniBtn: {
    width: 28,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetPill: {
    flex: 1,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F6F8FB',
    alignItems: 'center',
  },
  presetPillActive: { backgroundColor: '#2878C7', borderColor: '#2878C7' },
  presetPillText: { fontSize: 10, fontWeight: '700', color: '#17212F' },
  presetPillTextActive: { color: '#FFFFFF' },
  scaleWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  scalePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  scalePillActive: { backgroundColor: '#2878C7', borderColor: '#2878C7' },
  scaleScore: { fontSize: 12, fontWeight: '800', color: '#17212F', marginRight: 3 },
  scaleLbl: { fontSize: 11.5, fontWeight: '600', color: '#5B6573' },
  skillLevelWrap: { gap: 4 },
  skillLbl: { fontSize: 11, fontWeight: '600', color: '#5B6573' },
  skillCurrent: { fontSize: 11, fontWeight: '700', color: '#17365D' },
  skillGrid: { flexDirection: 'row', gap: 6 },
  skillNumBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F6F8FB',
    alignItems: 'center',
  },
  skillNumBtnActive: { backgroundColor: '#2878C7', borderColor: '#2878C7' },
  skillNumText: { fontSize: 11.5, fontWeight: '800', color: '#17212F' },
  anonPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  anonDoubleBlind: { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' },
  anonNamed: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  anonDefault: { backgroundColor: '#F0F9FF', borderColor: '#BAE6FD' },
  anonText: { fontSize: 10.5, fontWeight: '700', flexShrink: 1 },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  selectBoxDisabled: { backgroundColor: '#F1F5F9', opacity: 0.7 },
  selectBoxText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#17212F' },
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
    borderRadius: 16,
    maxHeight: '72%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  pickerTitle: { fontSize: 14, fontWeight: '800', color: '#17212F' },
  pickerSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickerSearchInput: { flex: 1, fontSize: 12.5, color: '#17212F', padding: 0 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  pickerRowActive: { backgroundColor: '#F0F9FF' },
  pickerRowText: { fontSize: 13, fontWeight: '600', color: '#17212F' },
  pickerRowTextActive: { color: '#17365D', fontWeight: '800' },
  pickerSubText: { fontSize: 11, color: '#5B6573', marginTop: 2 },
  pickerEmpty: { padding: 20, textAlign: 'center', fontSize: 12.5, color: '#94A3B8' },
});
