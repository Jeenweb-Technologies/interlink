import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Check, ChevronDown, Search, User, X } from 'lucide-react-native';

export interface AssigneeUserOption {
  id: number;
  name: string;
  username?: string;
  email?: string;
  role?: string;
  department_name?: string;
}

export interface AssigneeMultiSelectDropdownProps {
  users: AssigneeUserOption[];
  selectedUserIds: number[];
  onChange: (nextIds: number[]) => void;
  placeholder?: string;
  disabled?: boolean;
  emptyText?: string;
  hintText?: string;
}

export const AssigneeMultiSelectDropdown: React.FC<
  AssigneeMultiSelectDropdownProps
> = ({
  users,
  selectedUserIds,
  onChange,
  placeholder = 'Select assignees...',
  disabled = false,
  emptyText = 'No team members available.',
  hintText,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const selectedSet = useMemo(
    () => new Set((selectedUserIds || []).map((id) => Number(id))),
    [selectedUserIds]
  );

  const selectedUsers = useMemo(
    () => users.filter((u) => selectedSet.has(Number(u.id))),
    [users, selectedSet]
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const name = (u.name || '').toLowerCase();
      const username = (u.username || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      const dept = (u.department_name || '').toLowerCase();
      return (
        name.includes(q) ||
        username.includes(q) ||
        email.includes(q) ||
        dept.includes(q)
      );
    });
  }, [users, searchQuery]);

  const toggleUser = (userId: number) => {
    if (disabled) return;
    const uid = Number(userId);
    if (selectedSet.has(uid)) {
      onChange(selectedUserIds.filter((id) => Number(id) !== uid));
    } else {
      onChange([...selectedUserIds, uid]);
    }
  };

  const triggerLabel =
    selectedUsers.length === 0
      ? placeholder
      : selectedUsers.length === 1
        ? selectedUsers[0].name
        : `${selectedUsers.length} assignees selected`;

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={[styles.dropdownBtn, disabled && styles.dropdownBtnDisabled]}
        onPress={() => {
          if (!disabled) {
            setSearchQuery('');
            setModalOpen(true);
          }
        }}
        activeOpacity={disabled ? 1 : 0.75}
      >
        <View style={styles.dropdownLeft}>
          <User size={15} color="#2878C7" />
          <Text
            style={[
              styles.dropdownText,
              selectedUsers.length === 0 && styles.dropdownPlaceholder,
            ]}
            numberOfLines={1}
          >
            {triggerLabel}
          </Text>
        </View>
        <ChevronDown size={16} color="#64748B" />
      </TouchableOpacity>

      {selectedUsers.length > 0 && (
        <View style={styles.selectedChipsWrap}>
          {selectedUsers.map((u) => (
            <View key={u.id} style={styles.selectedChip}>
              <View style={styles.selectedAvatar}>
                <Text style={styles.selectedAvatarText}>
                  {(u.name || u.username || 'U')[0].toUpperCase()}
                </Text>
              </View>
              <Text style={styles.selectedChipName} numberOfLines={1}>
                {u.name || u.username}
              </Text>
              {!disabled && (
                <TouchableOpacity
                  onPress={() => toggleUser(u.id)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <X size={12} color="#475569" />
                </TouchableOpacity>
              )}
            </View>
          ))}
        </View>
      )}

      {Boolean(hintText) && <Text style={styles.hintText}>{hintText}</Text>}

      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setModalOpen(false)}
        >
          <View
            style={styles.modalCard}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Select Assignees</Text>
                <Text style={styles.modalSub}>
                  {selectedUsers.length} selected
                </Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setModalOpen(false)}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Search Input */}
            <View style={styles.searchBar}>
              <Search size={14} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by name, email, or department..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <X size={14} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>

            {selectedUsers.length > 0 && (
              <View style={styles.quickActionBar}>
                <TouchableOpacity onPress={() => onChange([])}>
                  <Text style={styles.clearAllText}>Clear All</Text>
                </TouchableOpacity>
              </View>
            )}

            <ScrollView
              style={styles.usersListScroll}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {filteredUsers.length === 0 ? (
                <Text style={styles.emptyListText}>
                  {users.length === 0 ? emptyText : 'No matching users found.'}
                </Text>
              ) : (
                filteredUsers.map((u) => {
                  const isSelected = selectedSet.has(Number(u.id));
                  return (
                    <TouchableOpacity
                      key={u.id}
                      style={[
                        styles.userRow,
                        isSelected && styles.userRowSelected,
                      ]}
                      activeOpacity={0.75}
                      onPress={() => toggleUser(u.id)}
                    >
                      <View
                        style={[
                          styles.rowAvatar,
                          isSelected && styles.rowAvatarSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.rowAvatarText,
                            isSelected && styles.rowAvatarTextSelected,
                          ]}
                        >
                          {(u.name || u.username || 'U')[0].toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.rowTextCol}>
                        <Text
                          style={[
                            styles.rowName,
                            isSelected && styles.rowNameSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {u.name || u.username}
                        </Text>
                        {Boolean(u.department_name || u.email || u.role) && (
                          <Text style={styles.rowMeta} numberOfLines={1}>
                            {u.department_name || u.email || u.role}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.checkboxBox,
                          isSelected && styles.checkboxBoxChecked,
                        ]}
                      >
                        {isSelected && (
                          <Check size={12} color="#FFFFFF" strokeWidth={3} />
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <TouchableOpacity
              style={styles.doneBtn}
              onPress={() => setModalOpen(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.doneBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  dropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  dropdownBtnDisabled: {
    opacity: 0.65,
  },
  dropdownLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  dropdownText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  dropdownPlaceholder: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  selectedChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  selectedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 999,
    paddingLeft: 4,
    paddingRight: 8,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  selectedAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#17365D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedAvatarText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  selectedChipName: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17365D',
    maxWidth: 150,
  },
  hintText: {
    fontSize: 11,
    color: '#64748B',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    maxHeight: '78%',
    gap: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.16,
        shadowRadius: 12,
      },
      android: { elevation: 10 },
    }),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  modalSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  modalCloseBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: Platform.OS === 'ios' ? 9 : 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    padding: 0,
  },
  quickActionBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  clearAllText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  usersListScroll: {
    maxHeight: 320,
  },
  emptyListText: {
    fontSize: 12.5,
    color: '#94A3B8',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 20,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  userRowSelected: {
    backgroundColor: '#EFF6FF',
  },
  rowAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowAvatarSelected: {
    backgroundColor: '#17365D',
  },
  rowAvatarText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#475569',
  },
  rowAvatarTextSelected: {
    color: '#FFFFFF',
  },
  rowTextCol: {
    flex: 1,
    minWidth: 0,
  },
  rowName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  rowNameSelected: {
    color: '#17365D',
  },
  rowMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: '#2878C7',
    borderColor: '#2878C7',
  },
  doneBtn: {
    backgroundColor: '#17365D',
    borderRadius: 11,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 2,
  },
  doneBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});

export default AssigneeMultiSelectDropdown;
