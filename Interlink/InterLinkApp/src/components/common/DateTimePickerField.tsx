import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Modal,
  ViewStyle,
  TextStyle,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Calendar, Clock, ChevronDown } from 'lucide-react-native';

export interface DateTimePickerFieldProps {
  label?: string;
  mode: 'date' | 'time';
  value: string; // 'YYYY-MM-DD' for date, 'HH:mm' for time
  onChange: (formattedValue: string) => void;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  is24Hour?: boolean;
  disabled?: boolean;
  containerStyle?: ViewStyle;
  inputStyle?: ViewStyle;
  labelStyle?: TextStyle;
}

export const DateTimePickerField: React.FC<DateTimePickerFieldProps> = ({
  label,
  mode,
  value,
  onChange,
  placeholder,
  minimumDate,
  maximumDate,
  is24Hour = true,
  disabled = false,
  containerStyle,
  inputStyle,
  labelStyle,
}) => {
  const [showIosModal, setShowIosModal] = useState(false);
  const [tempDate, setTempDate] = useState<Date>(new Date());

  // Parse string value into Date object
  const currentDate = useMemo(() => {
    if (!value) return new Date();

    if (mode === 'date') {
      const parts = value.split('-');
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const d = parseInt(parts[2], 10);
        const date = new Date(y, m, d);
        if (!isNaN(date.getTime())) return date;
      }
    } else if (mode === 'time') {
      const parts = value.split(':');
      if (parts.length >= 2) {
        const d = new Date();
        d.setHours(parseInt(parts[0], 10) || 0);
        d.setMinutes(parseInt(parts[1], 10) || 0);
        d.setSeconds(0);
        if (!isNaN(d.getTime())) return d;
      }
    }

    const fallback = new Date(value);
    return isNaN(fallback.getTime()) ? new Date() : fallback;
  }, [value, mode]);

  // Format Date to string
  const formatOutput = (selectedDate: Date): string => {
    if (mode === 'date') {
      const y = selectedDate.getFullYear();
      const m = String(selectedDate.getMonth() + 1).padStart(2, '0');
      const d = String(selectedDate.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    } else {
      const hh = String(selectedDate.getHours()).padStart(2, '0');
      const mm = String(selectedDate.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  };

  // Android Picker Handler
  const handleAndroidChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (event.type === 'set' && selectedDate) {
      onChange(formatOutput(selectedDate));
    }
  };

  // Open Picker based on OS
  const handlePress = () => {
    if (disabled) return;

    if (Platform.OS === 'android') {
      try {
        if (DateTimePickerAndroid && typeof DateTimePickerAndroid.open === 'function') {
          DateTimePickerAndroid.open({
            value: currentDate,
            onChange: handleAndroidChange,
            mode: mode,
            is24Hour: is24Hour,
            minimumDate: minimumDate,
            maximumDate: maximumDate,
          });
          return;
        }
      } catch (e) {
        console.warn('DateTimePickerAndroid open failed, using modal fallback:', e);
      }
      setTempDate(currentDate);
      setShowIosModal(true);
    } else {
      // iOS
      setTempDate(currentDate);
      setShowIosModal(true);
    }
  };

  // iOS confirm
  const handleIosConfirm = () => {
    onChange(formatOutput(tempDate));
    setShowIosModal(false);
  };

  const displayPlaceholder =
    placeholder || (mode === 'date' ? 'Select Date (YYYY-MM-DD)' : 'Select Time (HH:mm)');

  return (
    <View style={[styles.container, containerStyle]}>
      {Boolean(label) && <Text style={[styles.label, labelStyle]}>{label}</Text>}

      <TouchableOpacity
        style={[
          styles.fieldBox,
          disabled && styles.fieldBoxDisabled,
          inputStyle,
        ]}
        onPress={handlePress}
        activeOpacity={0.7}
      >
        <View style={styles.fieldLeft}>
          {mode === 'date' ? (
            <Calendar size={16} color="#64748B" style={styles.icon} />
          ) : (
            <Clock size={16} color="#64748B" style={styles.icon} />
          )}

          <Text
            style={[
              styles.fieldText,
              !value && styles.fieldPlaceholder,
            ]}
            numberOfLines={1}
          >
            {value || displayPlaceholder}
          </Text>
        </View>

        <ChevronDown size={14} color="#94A3B8" />
      </TouchableOpacity>

      {/* iOS Modal Picker / Android Fallback */}
      {showIosModal && (
        <Modal
          transparent
          animationType="fade"
          visible={showIosModal}
          onRequestClose={() => setShowIosModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <TouchableOpacity
                  onPress={() => setShowIosModal(false)}
                  style={styles.modalHeaderBtn}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>

                <Text style={styles.modalTitle}>
                  {mode === 'date' ? 'Select Date' : 'Select Time'}
                </Text>

                <TouchableOpacity
                  onPress={handleIosConfirm}
                  style={styles.modalHeaderBtn}
                >
                  <Text style={styles.confirmText}>Done</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.pickerWrap}>
                <DateTimePicker
                  value={tempDate}
                  mode={mode}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  is24Hour={is24Hour}
                  minimumDate={minimumDate}
                  maximumDate={maximumDate}
                  onChange={(_event: DateTimePickerEvent, d?: Date) => {
                    if (d) setTempDate(d);
                  }}
                  textColor="#0F172A"
                  style={styles.nativePicker}
                />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  fieldBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  fieldBoxDisabled: {
    backgroundColor: '#F1F5F9',
    opacity: 0.65,
  },
  fieldLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  icon: {
    marginRight: 8,
  },
  fieldText: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '500',
  },
  fieldPlaceholder: {
    color: '#94A3B8',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalHeaderBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  cancelText: {
    fontSize: 14,
    color: '#64748B',
    fontWeight: '500',
  },
  confirmText: {
    fontSize: 14,
    color: '#2563EB',
    fontWeight: '700',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  pickerWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  nativePicker: {
    width: '100%',
    height: 200,
  },
});
