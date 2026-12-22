import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  User,
  AtSign,
  Mail,
  Smartphone,
  Shield,
  LogOut,
  Pencil,
  Building,
  Briefcase,
  Users,
  BadgeCheck,
  CalendarCheck,
  KeyRound,
  Eye,
  EyeOff,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Globe,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { useAuthStore } from '../../store/authStore';
import {
  getMyProfileApi,
  changePasswordApi,
  ProfileDetails,
} from '../../api/authApi';
import { theme } from '../../constants/theme';

const formatDateOnly = (val?: string | null): string => {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
};

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { user, logout, switchWorkspace, tenantSlug, activeCompany, updateUserProfile } = useAuthStore();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);

  const [profileData, setProfileData] = useState<Partial<ProfileDetails>>(() => ({
    id: user?.id,
    name: user?.name,
    username: user?.username,
    email: user?.email,
    mob_no: user?.mob_no,
    role: user?.role,
    designation: user?.designation,
    employee_code: user?.employee_code,
    date_of_join: user?.date_of_join,
    user_type_name: user?.user_type_name,
    department_name: user?.department_name,
    manager_name: user?.manager_name,
    organization_name: user?.organization_name,
    company_name: user?.company_name,
  }));
  const [userTypeName, setUserTypeName] = useState<string | null>(
    user?.user_type_name || null
  );
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Credentials & Password form state (matching frontend Profile.jsx)
  const [credentialsExpanded, setCredentialsExpanded] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const loadProfile = useCallback(async (silent = false) => {
    if (!silent) setLoadingProfile(true);
    try {
      const res = await getMyProfileApi();
      const loadedProfile = res.profile || (res.data as any)?.profile;
      const loadedPerms = res.permissions || (res.data as any)?.permissions;
      if (res.success && loadedProfile) {
        setProfileData(loadedProfile);
        if (loadedPerms?.userTypeName) {
          setUserTypeName(loadedPerms.userTypeName);
        } else if (loadedProfile.user_type_name) {
          setUserTypeName(loadedProfile.user_type_name);
        }
        await updateUserProfile({
          name: loadedProfile.name,
          email: loadedProfile.email,
          mob_no: loadedProfile.mob_no,
          designation: loadedProfile.designation,
          employee_code: loadedProfile.employee_code,
          date_of_join: loadedProfile.date_of_join,
          user_type_name: loadedProfile.user_type_name,
          department_name: loadedProfile.department_name,
          manager_name: loadedProfile.manager_name,
          organization_name: loadedProfile.organization_name,
          company_name: loadedProfile.company_name,
        }).catch(() => {});
      }
    } catch {
      // keep cached user profile data gracefully
    } finally {
      setLoadingProfile(false);
      setRefreshing(false);
    }
  }, [updateUserProfile]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useFocusEffect(
    useCallback(() => {
      loadProfile(true);
    }, [loadProfile])
  );

  const handleRefresh = () => {
    setRefreshing(true);
    loadProfile(true);
  };

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Validation Error', 'Please fill in all password fields.');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Validation Error', 'New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Validation Error', 'New password and confirmation do not match.');
      return;
    }
    if (currentPassword === newPassword) {
      Alert.alert(
        'Validation Error',
        'New password must be different from your current password.'
      );
      return;
    }

    setSavingPassword(true);
    try {
      const res = await changePasswordApi({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (res.success) {
        Alert.alert('Success', res.message || 'Password updated successfully');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        Alert.alert('Error', res.message || 'Failed to update password');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update password');
    } finally {
      setSavingPassword(false);
    }
  };

  const performLogout = async () => {
    try {
      setIsLoggingOut(true);
      await logout();
    } catch (err) {
      console.error('Logout failed:', err);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleSwitchWorkspace = () => {
    Alert.alert(
      'Switch Workspace',
      tenantSlug
        ? `Sign out of ${tenantSlug}.myinterlink.in and choose another workspace?`
        : 'Sign out and choose another workspace?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Switch Workspace',
          onPress: async () => {
            try {
              setIsLoggingOut(true);
              await switchWorkspace();
            } finally {
              setIsLoggingOut(false);
            }
          },
        },
      ],
      { cancelable: true }
    );
  };

  const handleLogout = () => {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to log out of Interlink?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: performLogout,
        },
      ],
      { cancelable: true }
    );
  };

  const getInitials = (name?: string) => {
    if (!name) return 'IL';
    return name
      .split(' ')
      .map((n) => n[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  };

  const effectiveUser = { ...user, ...profileData };

  const roleDisplay =
    effectiveUser?.role === 'admin'
      ? 'Administrator'
      : effectiveUser?.role === 'super_admin' ||
        effectiveUser?.role === 'super admin' ||
        effectiveUser?.role === 'developer'
      ? 'Platform Developer / Super Admin'
      : effectiveUser?.role
      ? effectiveUser.role.charAt(0).toUpperCase() + effectiveUser.role.slice(1)
      : 'Member';

  const isSuperAdmin = Boolean(
    effectiveUser?.role &&
      ['super_admin', 'super admin', 'developer'].includes(
        effectiveUser.role.toLowerCase().trim()
      )
  );

  const roleBadgeText =
    isSuperAdmin
      ? 'SUPER ADMIN'
      : effectiveUser?.role === 'admin'
      ? 'ADMINISTRATOR'
      : effectiveUser?.role
      ? effectiveUser.role.toUpperCase()
      : 'MEMBER';

  const resolvedUserType = userTypeName || effectiveUser?.user_type_name || null;
  const resolvedWorkspace =
    activeCompany?.name || effectiveUser?.company_name || 'Default Company';
  const subtitleParts = [
    effectiveUser?.username ? `@${effectiveUser.username}` : null,
    effectiveUser?.designation || null,
    effectiveUser?.department_name || null,
  ].filter(Boolean);

  const topPadding = Math.max(insets.top, 28) + 20;

  return (
    <ScreenWrapper
      dark={false}
      edges={['right', 'left']}
      statusBarStyle="light-content"
      style={styles.screenWrapper}
    >
      <StatusBar barStyle="light-content" />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      {/* Main Container wrapping Header, Body, and Floating Avatar */}
      <View style={styles.mainContainer}>
        {/* 1. TOP PART: THEME-COLORED HEADER BANNER */}
        <View
          style={[styles.headerBanner, { paddingTop: topPadding }]}
          onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        >
          <View style={styles.titleContainer}>
            <Text style={styles.titleText} numberOfLines={2}>
              {effectiveUser?.name || 'Your Profile'}
            </Text>
            {subtitleParts.length > 0 && (
              <Text style={styles.headerSubtitleText} numberOfLines={2}>
                {subtitleParts.join(' · ')}
              </Text>
            )}
            <View style={styles.headerBadgesRow}>
              <View style={styles.roleHeaderBadge}>
                <Text style={styles.roleHeaderBadgeText}>{roleBadgeText}</Text>
              </View>
              {resolvedUserType ? (
                <View style={styles.userTypeHeaderBadge}>
                  <Text style={styles.userTypeHeaderBadgeText}>{resolvedUserType}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* 2. BODY: WHITE SECTION WITH CURVED TOP-LEFT AND TOP-RIGHT CORNERS */}
        <ScrollView
          style={styles.whiteBodyScroll}
          contentContainerStyle={[
            styles.whiteBodyContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#17365D']}
              tintColor="#17365D"
            />
          }
        >
          <View style={styles.contentUpper}>
            {/* Overview Row: Left Status Pill (aligned with floating avatar on the right) */}
            <View style={styles.overviewRow}>
              <View style={styles.statusPillCard}>
                <View style={styles.statusPillIconWrap}>
                  <Shield size={20} color="#2563EB" strokeWidth={2.2} />
                </View>
                <View style={styles.statusPillTexts}>
                  <Text style={styles.statusPillSub}>Account Role</Text>
                  <Text style={styles.statusPillMain} numberOfLines={1}>
                    {roleDisplay}
                  </Text>
                </View>
              </View>
            </View>

            {/* Quick Identity Summary Chips matching frontend Profile.jsx */}
            {(effectiveUser?.organization_name ||
              effectiveUser?.employee_code ||
              effectiveUser?.date_of_join ||
              loadingProfile) && (
              <View style={styles.identityChipsRow}>
                {effectiveUser?.organization_name ? (
                  <View style={styles.identityChip}>
                    <Globe size={12} color="#64748B" />
                    <Text style={styles.identityChipText}>
                      {effectiveUser.organization_name}
                    </Text>
                  </View>
                ) : null}
                {effectiveUser?.employee_code ? (
                  <View style={styles.identityChip}>
                    <BadgeCheck size={12} color="#64748B" />
                    <Text style={[styles.identityChipText, styles.monoText]}>
                      {effectiveUser.employee_code}
                    </Text>
                  </View>
                ) : null}
                {effectiveUser?.date_of_join ? (
                  <View style={styles.identityChip}>
                    <CalendarCheck size={12} color="#64748B" />
                    <Text style={styles.identityChipText}>
                      Joined {formatDateOnly(effectiveUser.date_of_join)}
                    </Text>
                  </View>
                ) : null}
                {loadingProfile && (
                  <View style={styles.syncingRow}>
                    <ActivityIndicator size="small" color="#2563EB" />
                    <Text style={styles.syncingText}>Syncing profile...</Text>
                  </View>
                )}
              </View>
            )}

            {/* Platform Control Link for Super Admin */}
            {isSuperAdmin && (
              <TouchableOpacity
                style={styles.devConsolePillBtn}
                onPress={() => navigation.navigate('SuperAdminScreen')}
                activeOpacity={0.8}
              >
                <View style={styles.devConsolePillLeft}>
                  <View style={styles.devConsolePillIconWrap}>
                    <Shield size={18} color="#FFFFFF" />
                  </View>
                  <View style={styles.devConsolePillTextCol}>
                    <Text style={styles.devConsolePillTitle}>Developer Console</Text>
                    <Text style={styles.devConsolePillSub}>Platform tenant provisioning & governance</Text>
                  </View>
                </View>
                <ChevronRight size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}

            {/* Personal Information Header: Left Title, Right Edit */}
            <View style={styles.personalInfoHeader}>
              <Text style={styles.personalInfoTitle}>Personal Information</Text>
              <TouchableOpacity
                style={styles.editBtn}
                onPress={() => navigation.navigate('EditProfileScreen')}
                activeOpacity={0.7}
              >
                <Pencil size={13} color="#2878C7" strokeWidth={2.4} />
                <Text style={styles.editBtnText}>Edit</Text>
              </TouchableOpacity>
            </View>

            {/* Full Personal & Work Information Card matching Profile.jsx */}
            <View style={styles.infoCard}>
              {/* Full Name */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxNavy]}>
                  <User size={18} color="#2878C7" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Full Name</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.name || effectiveUser?.username || '—'}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Username */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxSlate]}>
                  <AtSign size={18} color="#475569" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Username</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.username ? `@${effectiveUser.username}` : '—'}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Email Address */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxBlue]}>
                  <Mail size={18} color="#2563EB" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Email Address</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.email || '—'}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Mobile Number */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxTeal]}>
                  <Smartphone size={18} color="#0D9488" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Mobile Number</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.mob_no || '—'}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Reporting Manager */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxIndigo]}>
                  <Users size={18} color="#4F46E5" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Reporting Manager</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.manager_name || 'Not Assigned'}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Designation & Department */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxPurple]}>
                  <Briefcase size={18} color="#7C3AED" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Designation &amp; Department</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.designation || '—'}
                    {effectiveUser?.department_name
                      ? ` · ${effectiveUser.department_name}`
                      : ''}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Employee Code & Date of Joining */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxGreen]}>
                  <BadgeCheck size={18} color="#10B981" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Employee Code &amp; Joined</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.employee_code || '—'} ·{' '}
                    {formatDateOnly(effectiveUser?.date_of_join)}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Role & User Type */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxGreen]}>
                  <Shield size={18} color="#10B981" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Role &amp; User Type</Text>
                  <Text style={styles.infoValue}>
                    {roleDisplay}
                    {resolvedUserType ? ` (${resolvedUserType})` : ''}
                  </Text>
                </View>
              </View>

              <View style={styles.rowDivider} />

              {/* Organization & Active Workspace */}
              <View style={styles.infoItemRow}>
                <View style={[styles.infoIconBox, styles.iconBoxAmber]}>
                  <Building size={18} color="#D97706" strokeWidth={2.2} />
                </View>
                <View style={styles.infoTextCol}>
                  <Text style={styles.infoLabel}>Organization &amp; Workspace</Text>
                  <Text style={styles.infoValue}>
                    {effectiveUser?.organization_name
                      ? `${effectiveUser.organization_name} · ${resolvedWorkspace}`
                      : resolvedWorkspace}
                  </Text>
                  {tenantSlug ? (
                    <Text style={styles.workspaceDomainMeta}>{tenantSlug}.myinterlink.in</Text>
                  ) : null}
                </View>
              </View>
            </View>

            {/* Credentials & Password Section matching frontend Profile.jsx (collapsible, closed by default) */}
            <View style={styles.credentialsCard}>
              <TouchableOpacity
                style={[
                  styles.credentialsHeader,
                  credentialsExpanded && { marginBottom: 14 },
                ]}
                onPress={() => setCredentialsExpanded((prev) => !prev)}
                activeOpacity={0.75}
                accessibilityLabel="Toggle Credentials and Password"
              >
                <View style={styles.credentialsIconBox}>
                  <KeyRound size={18} color="#D97706" strokeWidth={2.2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.personalInfoTitle}>Credentials &amp; Password</Text>
                  <Text style={styles.credentialsSub}>
                    Change your account password to keep your session secure.
                  </Text>
                </View>
                {credentialsExpanded ? (
                  <ChevronUp size={18} color="#64748B" strokeWidth={2.2} />
                ) : (
                  <ChevronDown size={18} color="#64748B" strokeWidth={2.2} />
                )}
              </TouchableOpacity>

              {credentialsExpanded && (
                <>
                  <Text style={styles.pwLabel}>Current Password</Text>
                  <View style={styles.pwInputWrap}>
                    <TextInput
                      style={styles.pwInput}
                      secureTextEntry={!showCurrentPw}
                      value={currentPassword}
                      onChangeText={setCurrentPassword}
                      placeholder="Enter current password"
                      placeholderTextColor="#94A3B8"
                    />
                    <TouchableOpacity
                      onPress={() => setShowCurrentPw((p) => !p)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      {showCurrentPw ? (
                        <EyeOff size={16} color="#64748B" />
                      ) : (
                        <Eye size={16} color="#64748B" />
                      )}
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.pwLabel}>New Password</Text>
                  <View style={styles.pwInputWrap}>
                    <TextInput
                      style={styles.pwInput}
                      secureTextEntry={!showNewPw}
                      value={newPassword}
                      onChangeText={setNewPassword}
                      placeholder="Minimum 6 characters"
                      placeholderTextColor="#94A3B8"
                    />
                    <TouchableOpacity
                      onPress={() => setShowNewPw((p) => !p)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      {showNewPw ? (
                        <EyeOff size={16} color="#64748B" />
                      ) : (
                        <Eye size={16} color="#64748B" />
                      )}
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.pwLabel}>Confirm New Password</Text>
                  <View style={styles.pwInputWrap}>
                    <TextInput
                      style={styles.pwInput}
                      secureTextEntry={!showConfirmPw}
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      placeholder="Re-enter new password"
                      placeholderTextColor="#94A3B8"
                    />
                    <TouchableOpacity
                      onPress={() => setShowConfirmPw((p) => !p)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      {showConfirmPw ? (
                        <EyeOff size={16} color="#64748B" />
                      ) : (
                        <Eye size={16} color="#64748B" />
                      )}
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    style={[styles.updatePwBtn, savingPassword && { opacity: 0.6 }]}
                    onPress={handleChangePassword}
                    disabled={savingPassword}
                    activeOpacity={0.8}
                  >
                    {savingPassword ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.updatePwBtnText}>Update Password</Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>

          <View style={styles.contentLower}>
            {/* Switch Workspace Button (Organization Subdomain) */}
            {tenantSlug && user?.scope !== 'platform' ? (
              <TouchableOpacity
                style={styles.switchWorkspaceBtn}
                onPress={handleSwitchWorkspace}
                activeOpacity={0.75}
                disabled={isLoggingOut}
              >
                <Globe size={17} color="#2878C7" strokeWidth={2.2} />
                <Text style={styles.switchWorkspaceBtnText}>Switch Workspace Domain</Text>
              </TouchableOpacity>
            ) : null}

            {/* 3. SIGN OUT BUTTON */}
            <TouchableOpacity
              style={styles.logoutBtn}
              onPress={handleLogout}
              activeOpacity={0.7}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? (
                <ActivityIndicator size="small" color="#EF4444" />
              ) : (
                <>
                  <LogOut size={18} color="#EF4444" strokeWidth={2.2} />
                  <Text style={styles.logoutBtnText}>Sign Out</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Version Text */}
            <View style={styles.versionContainer}>
              <Text style={styles.versionText}>Version: 01.22.12</Text>
            </View>
          </View>
        </ScrollView>

        {/* 3. FLOATING SQUIRCLE AVATAR */}
        {/* Harmoniously aligned with Overview pill baseline & overlapping header */}
        <TouchableOpacity
          style={[
            styles.floatingAvatarAbsolute,
            { top: (headerHeight > 0 ? headerHeight : topPadding + 110) - 42 },
          ]}
          onPress={() => navigation.navigate('EditProfileScreen')}
          activeOpacity={0.85}
        >
          <View style={styles.squircleAvatar}>
            <Text style={styles.squircleAvatarText}>
              {getInitials(effectiveUser?.name || effectiveUser?.username)}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  screenWrapper: {
    backgroundColor: '#FFFFFF',
  },
  mainContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: theme.colors.primary,
  },
  headerBanner: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 20,
    paddingBottom: 64,
    position: 'relative',
  },
  titleContainer: {
    paddingBottom: 4,
    paddingHorizontal: 4,
  },
  titleText: {
    fontSize: 28,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    lineHeight: 34,
    marginBottom: 8,
    textTransform: 'capitalize',
  },
  roleHeaderBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  roleHeaderBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.8,
  },
  floatingAvatarAbsolute: {
    position: 'absolute',
    right: 20,
    zIndex: 999,
    elevation: 15,
  },
  squircleAvatar: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3.5,
    borderColor: '#FFFFFF',
    ...Platform.select({
      ios: {
        shadowColor: '#0B1B36',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.24,
        shadowRadius: 10,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  squircleAvatarText: {
    fontSize: 26,
    fontWeight: '800',
    color: theme.colors.primary,
    letterSpacing: 0.8,
  },
  whiteBodyScroll: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    // marginTop: -28,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0B1B36',
        shadowOffset: { width: 0, height: -3 },
        shadowOpacity: 0.1,
        shadowRadius: 8,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  whiteBodyContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    flexGrow: 1,
    justifyContent: 'space-between',
  },
  contentUpper: {
    width: '100%',
  },
  contentLower: {
    width: '100%',
    marginTop: 16,
  },
  overviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    paddingRight: 84,
    minHeight: 52,
  },
  statusPillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  statusPillIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  statusPillTexts: {
    flex: 1,
  },
  statusPillSub: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '500',
  },
  statusPillMain: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 1,
  },
  personalInfoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // marginBottom: 12,
  },
  personalInfoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#17212F',
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: '#EFF6FF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  editBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2878C7',
  },
  infoCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 20,
  },
  infoItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  infoIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxNavy: {
    backgroundColor: '#EFF6FF',
  },
  iconBoxGreen: {
    backgroundColor: '#ECFDF5',
  },
  iconBoxBlue: {
    backgroundColor: '#EFF6FF',
  },
  iconBoxAmber: {
    backgroundColor: '#FFFBEB',
  },
  infoTextCol: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 2,
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 10,
  },
  devConsolePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F172A',
    borderRadius: 16,
    padding: 14,
    marginTop: 10,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  devConsolePillLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  devConsolePillIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  devConsolePillTextCol: {
    flex: 1,
  },
  devConsolePillTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  devConsolePillSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    borderRadius: 16,
    paddingVertical: 14,
    gap: 8,
  },
  switchWorkspaceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 16,
    paddingVertical: 13,
    gap: 8,
    marginBottom: 10,
  },
  switchWorkspaceBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2878C7',
  },
  workspaceDomainMeta: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2878C7',
    marginTop: 2,
  },
  logoutBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#EF4444',
  },
  versionContainer: {
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 4,
  },
  versionText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '500',
    letterSpacing: 0.3,
  },
  headerSubtitleText: {
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.8)',
    marginBottom: 8,
    fontWeight: '500',
  },
  headerBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  userTypeHeaderBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  userTypeHeaderBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  identityChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  identityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  identityChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  monoText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  syncingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncingText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  iconBoxSlate: { backgroundColor: '#F1F5F9' },
  iconBoxTeal: { backgroundColor: '#F0FDFA' },
  iconBoxIndigo: { backgroundColor: '#EEF2FF' },
  iconBoxPurple: { backgroundColor: '#F5F3FF' },
  credentialsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 8,
  },
  credentialsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  credentialsIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  credentialsSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
  pwLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 5,
    marginTop: 10,
  },
  pwInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    height: 44,
  },
  pwInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#0F172A',
    paddingVertical: 0,
  },
  updatePwBtn: {
    marginTop: 16,
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updatePwBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
