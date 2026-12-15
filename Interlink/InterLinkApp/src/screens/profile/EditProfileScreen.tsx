import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { User, AtSign, Users, Mail, Smartphone, Shield, Check } from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { getMyProfileApi, updateUserProfileApi } from '../../api/authApi';

export const EditProfileScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, updateUserProfile } = useAuthStore();

  const [username] = useState(user?.username || '');
  const [managerName, setManagerName] = useState(user?.manager_name || 'Not Assigned');
  const [name, setName] = useState(user?.name || user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [mobNo, setMobNo] = useState(String(user?.mob_no || '').replace(/\D/g, '').slice(0, 10));
  const [mobileError, setMobileError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    getMyProfileApi()
      .then((res) => {
        const p = res.profile || (res.data as any)?.profile;
        if (res.success && p) {
          if (p.name) setName(p.name);
          if (p.email) setEmail(p.email);
          if (p.mob_no !== undefined) {
            setMobNo(String(p.mob_no || '').replace(/\D/g, '').slice(0, 10));
          }
          setManagerName(p.manager_name || 'Not Assigned');
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async () => {
    if (!name.trim()) {
      Alert.alert('Validation Error', 'Full Name is required.');
      return;
    }
    if (!email.trim()) {
      Alert.alert('Validation Error', 'Email Address is required.');
      return;
    }
    const cleanMobile = mobNo.trim();
    if (!/^\d{10}$/.test(cleanMobile)) {
      const msg = 'Mobile number must be exactly 10 digits';
      setMobileError(msg);
      Alert.alert('Validation Error', msg);
      return;
    }
    setMobileError('');

    try {
      setIsSubmitting(true);
      const res = await updateUserProfileApi({
        name: name.trim(),
        email: email.trim(),
        mob_no: cleanMobile,
      });

      if (res.success) {
        const updated = res.user || (res.data as any)?.user || {};
        await updateUserProfile({
          name: updated.name ?? name.trim(),
          email: updated.email ?? email.trim(),
          mob_no: updated.mob_no ?? cleanMobile,
        });

        Alert.alert('Success', 'Profile updated successfully!', [
          {
            text: 'OK',
            onPress: () => navigation.goBack(),
          },
        ]);
      } else {
        Alert.alert('Error', res.message || 'Failed to update profile.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update profile.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ScreenWrapper
      dark={false}
      edges={['right', 'bottom', 'left']}
      statusBarStyle="light-content"
    >
      {/* Reusable Curved AppHeader */}
      <AppHeader
        title="Edit Profile"
        showBack={true}
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
      />

      <ScrollView
        style={styles.screenScroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.formCard}>
          <Text style={styles.cardHeaderTitle}>Edit Personal Details</Text>
          <Text style={styles.cardHeaderSubtitle}>
            Update your account details and contact information.
          </Text>

          {/* Username & Reporting Manager (Read Only, matching web Profile.jsx) */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>Username</Text>
            <View style={[styles.inputWrapper, styles.readOnlyNeutral]}>
              <AtSign size={18} color="#64748B" style={styles.fieldIcon} />
              <TextInput
                style={[styles.textInput, { color: '#64748B' }]}
                value={username || '—'}
                editable={false}
              />
            </View>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>Reporting Manager</Text>
            <View style={[styles.inputWrapper, styles.readOnlyNeutral]}>
              <Users size={18} color="#64748B" style={styles.fieldIcon} />
              <TextInput
                style={[styles.textInput, { color: '#64748B' }]}
                value={managerName}
                editable={false}
              />
            </View>
          </View>

          {/* Full Name */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>
              Full Name <Text style={styles.requiredStar}>*</Text>
            </Text>
            <View style={styles.inputWrapper}>
              <User size={18} color="#64748B" style={styles.fieldIcon} />
              <TextInput
                style={styles.textInput}
                placeholder="Enter full name"
                placeholderTextColor="#94A3B8"
                value={name}
                onChangeText={setName}
              />
            </View>
          </View>

          {/* User Role (Read Only) */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>User Role</Text>
            <View style={[styles.inputWrapper, styles.readOnlyWrapper]}>
              <Shield size={18} color="#2878C7" style={styles.fieldIcon} />
              <TextInput
                style={[styles.textInput, styles.readOnlyText]}
                value={
                  user?.role === 'admin'
                    ? 'Administrator (Full Access)'
                    : user?.role
                    ? user.role.toUpperCase()
                    : 'MEMBER'
                }
                editable={false}
              />
            </View>
            <Text style={styles.fieldHint}>
              Role assignments are managed by organization administrators.
            </Text>
          </View>

          {/* Email Address */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>
              Email Address <Text style={styles.requiredStar}>*</Text>
            </Text>
            <View style={styles.inputWrapper}>
              <Mail size={18} color="#64748B" style={styles.fieldIcon} />
              <TextInput
                style={styles.textInput}
                placeholder="Enter email address"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
            </View>
          </View>

          {/* Mobile Number */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>
              Mobile Number <Text style={styles.requiredStar}>*</Text>
            </Text>
            <View style={[styles.inputWrapper, mobileError ? styles.inputWrapperError : null]}>
              <Smartphone size={18} color="#64748B" style={styles.fieldIcon} />
              <TextInput
                style={styles.textInput}
                placeholder="Enter 10-digit mobile number"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={10}
                value={mobNo}
                onChangeText={(txt) => {
                  const digitsOnly = txt.replace(/\D/g, '').slice(0, 10);
                  setMobNo(digitsOnly);
                  if (mobileError && /^\d{10}$/.test(digitsOnly)) {
                    setMobileError('');
                  }
                }}
              />
            </View>
            {mobileError ? (
              <Text style={styles.errorHint}>{mobileError}</Text>
            ) : (
              <Text style={styles.fieldHint}>Digits only, exactly 10 digits.</Text>
            )}
          </View>

          {/* Actions */}
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => navigation.goBack()}
              activeOpacity={0.7}
              disabled={isSubmitting}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.submitBtn}
              onPress={handleSubmit}
              activeOpacity={0.8}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Check size={18} color="#FFFFFF" strokeWidth={2.5} />
                  <Text style={styles.submitBtnText}>Save Changes</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  screenScroll: {
    flex: 1,
    backgroundColor: '#F3F6FD',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 18,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  cardHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17212F',
    marginBottom: 4,
  },
  cardHeaderSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 20,
    lineHeight: 17,
  },
  formGroup: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  requiredStar: {
    color: '#EF4444',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  readOnlyWrapper: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  readOnlyNeutral: {
    backgroundColor: '#F1F5F9',
    borderColor: '#E2E8F0',
  },
  inputWrapperError: {
    borderColor: '#F43F5E',
    backgroundColor: '#FFF1F2',
  },
  errorHint: {
    fontSize: 11,
    color: '#E11D48',
    fontWeight: '600',
    marginTop: 4,
  },
  fieldIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#17212F',
    paddingVertical: 0,
  },
  readOnlyText: {
    color: '#1E40AF',
    fontWeight: '600',
  },
  fieldHint: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  submitBtn: {
    flex: 1.8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#17365D',
    paddingVertical: 12,
    borderRadius: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  submitBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
