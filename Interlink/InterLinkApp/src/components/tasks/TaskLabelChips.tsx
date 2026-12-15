import React from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { TaskLabel } from '../../api/taskApi';

interface TaskLabelChipsProps {
  labels?: TaskLabel[] | null;
  maxVisible?: number;
  style?: ViewStyle;
}

export const TaskLabelChips: React.FC<TaskLabelChipsProps> = ({
  labels,
  maxVisible,
  style,
}) => {
  if (!Array.isArray(labels) || labels.length === 0) return null;

  const limit = maxVisible && maxVisible > 0 ? maxVisible : labels.length;
  const visible = labels.slice(0, limit);
  const overflow = labels.length - visible.length;

  return (
    <View style={[styles.container, style]}>
      {visible.map((lbl, idx) => {
        const color = lbl.color || '#2878C7';
        return (
          <View
            key={lbl.id ?? `${lbl.name}-${idx}`}
            style={[
              styles.chip,
              {
                backgroundColor: `${color}15`,
                borderColor: `${color}40`,
              },
            ]}
          >
            <Text style={[styles.chipText, { color }]} numberOfLines={1}>
              #{lbl.name}
            </Text>
          </View>
        );
      })}
      {overflow > 0 && <Text style={styles.overflowText}>+{overflow}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  chip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  overflowText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
  },
});
