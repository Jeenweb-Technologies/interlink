import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Image,
} from 'react-native';
import {
  User,
  Lock,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  AlertTriangle,
  Globe,
} from 'lucide-react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { Input, TextInputMethods } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { useAuthStore } from '../../store/authStore';
import { ROOT_DOMAIN, resolveTenantMediaUrl } from '../../api/apiClient';
import { AuthStackParamList } from '../../navigation/types';

type WorkspaceLoginNavigationProp = NativeStackNavigationProp<
  AuthStackParamList,
  'WorkspaceLogin'
>;

interface WorkspaceLoginScreenProps {
  navigation: WorkspaceLoginNavigationProp;
}

const isValidHex = (val?: string | null): boolean =>
  typeof val === 'string' && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(val.trim());

export const WorkspaceLoginScreen: React.FC<WorkspaceLoginScreenProps> = ({
  navigation,
}) => {
  const {
    login,
    switchWorkspace,
    tenantSlug,
    tenantOrigin,
    tenant,
    isLoading,
    error,
    workspaceErrorBanner,
    clearError,
    clearWorkspaceErrorBanner,
  } = useAuthStore();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    username?: string;
    password?: string;
  }>({});
  const [orgLogoError, setOrgLogoError] = useState(false);
  const passwordInputRef = useRef<TextInputMethods>(null);

  const isTenantInactive = Boolean(
    tenant?.status && tenant.status !== 'approved'
  );

  // Resolve org branding logo & accent color matching web login view
  const rawOrgLogoPath = tenant?.login_logo_url || tenant?.logo_url || null;
  const orgLogoUrl = rawOrgLogoPath
    ? resolveTenantMediaUrl(rawOrgLogoPath, tenantOrigin)
    : '';
  const themeAccent = tenant?.theme_config?.sidebar?.accent;
  const orgAccent = isValidHex(themeAccent) ? themeAccent : '#2563EB';
  const orgName = tenant?.name || tenantSlug || 'Interlink';

  useEffect(() => {
    setOrgLogoError(false);
  }, [tenantSlug, orgLogoUrl]);

  const validateCredentials = () => {
    const errors: { username?: string; password?: string } = {};
    if (!username.trim()) {
      errors.username = 'Email or username is required';
    }
    if (!password) {
      errors.password = 'Password is required';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleChangeCompanyUrl = async () => {
    clearError();
    clearWorkspaceErrorBanner();
    setFieldErrors({});
    await switchWorkspace();
    navigation.reset({
      index: 0,
      routes: [{ name: 'Login' }],
    });
  };

  const handleLogin = async () => {
    clearError();
    clearWorkspaceErrorBanner();
    if (!validateCredentials()) return;

    const result = await login(username.trim(), password);

    if (result.success) {
      return;
    }

    if (result.status === 'DEVICE_REGISTRATION_REQUIRED') {
      navigation.navigate('DeviceRegistration', {
        username: username.trim(),
        password,
      });
      return;
    }

    if (result.status === 'PENDING_APPROVAL') {
      navigation.navigate('PendingApproval', {
        type: 'device',
        title: 'Device Approval Pending',
        message:
          'Your device registration request has been submitted and is awaiting administrator approval.',
      });
      return;
    }

    if (result.status === 'ORG_PENDING_APPROVAL') {
      navigation.navigate('PendingApproval', {
        type: 'organization',
        title: 'Organization Pending Approval',
        message:
          result.message ||
          'Your organization is awaiting developer approval. You will be able to log in once approved.',
      });
      return;
    }

    if (result.status === 'ORG_SUSPENDED' || result.status === 'ORG_REJECTED') {
      Alert.alert(
        result.status === 'ORG_SUSPENDED' ? 'Workspace Suspended' : 'Workspace Declined',
        result.message || 'This organization workspace is currently inactive.'
      );
      return;
    }

    if (result.status === 'DEVICE_MISMATCH') {
      Alert.alert(
        'Device Not Authorized',
        'This device is not linked to your account. Please request device authorization from your administrator.'
      );
    }
  };

  const activeBanner = workspaceErrorBanner || error;

  return (
    <ScreenWrapper
      scrollable
      dark={false}
      showAmbientGlows={false}
      statusBarStyle="dark-content"
      style={styles.screenWrapper}
      contentContainerStyle={styles.scrollContainer}
    >
      {/* Brand Hero Header matching web tenant login */}
      <View style={styles.heroHeader}>
       

        <Text style={styles.heroOrgTitle}>{orgName}</Text>
        <View style={styles.topDomainPill}>
          <Globe size={13} color={orgAccent} />
          <Text style={styles.topDomainText}>
            {tenantSlug ? `${tenantSlug}.${ROOT_DOMAIN}` : ROOT_DOMAIN}
          </Text>
        </View>
        <Text style={styles.heroPoweredSubtitle}>POWERED BY MYINTERLINK</Text>
      </View>

      {/* Main Sign In Card matching web tenant card */}
      <Card variant="light" dark={false} style={styles.formCard}>
        {isTenantInactive ? (
          <View style={styles.inactiveContainer}>
            <View style={styles.inactiveIconBox}>
              <AlertTriangle size={26} color="#D97706" />
            </View>
            <Text style={styles.inactiveTitle}>
              {tenant?.status === 'suspended'
                ? 'Workspace Suspended'
                : tenant?.status === 'rejected'
                  ? 'Workspace Declined'
                  : 'Awaiting Approval'}
            </Text>
            <Text style={styles.inactiveMessage}>
              {tenant?.status === 'suspended'
                ? `Access to "${orgName}" is currently suspended by the platform administrator.`
                : tenant?.status === 'rejected'
                  ? `The workspace "${orgName}" is not active.`
                  : `"${orgName}" is awaiting developer approval before users can sign in.`}
            </Text>
            <TouchableOpacity
              style={styles.returnLinkBtn}
              onPress={handleChangeCompanyUrl}
              activeOpacity={0.75}
            >
              <ArrowLeft size={14} color={theme.colors.blue} />
              <Text style={styles.returnLinkText}>Change Company URL</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            {/* Card Logo / Monogram Badge + Subtitle */}
            <View style={styles.orgHeaderArea}>
              {orgLogoUrl && !orgLogoError ? (
                <Image
                  source={{ uri: orgLogoUrl }}
                  style={styles.orgLogoImg}
                  resizeMode="contain"
                  onError={() => setOrgLogoError(true)}
                />
              ) : (
                <View
                  style={[
                    styles.orgMonogramBadge,
                    { backgroundColor: orgAccent, shadowColor: orgAccent },
                  ]}
                >
                  <Text style={styles.orgMonogramText}>
                    {orgName[0].toUpperCase()}
                  </Text>
                </View>
              )}
              
              <Text style={styles.orgSubtitle}>
                Sign in to your {orgName} dashboard
              </Text>
            </View>

            {activeBanner ? (
              <View style={styles.errorBanner}>
                <AlertCircle size={16} color={theme.colors.danger} />
                <Text style={styles.errorBannerText}>{activeBanner}</Text>
              </View>
            ) : null}

            {/* Email / Username Field */}
            <Input
              label="Username or Email"
              placeholder="Enter your username"
              value={username}
              onChangeText={(text) => {
                setUsername(text);
                if (fieldErrors.username) {
                  setFieldErrors({ ...fieldErrors, username: undefined });
                }
              }}
              leftIcon={<User size={18} color="#94A3B8" />}
              error={fieldErrors.username}
              dark={false}
              autoCapitalize="none"
              keyboardType="email-address"
              returnKeyType="next"
              onSubmitEditing={() => passwordInputRef.current?.focus()}
            />

            {/* Password Field */}
            <Input
              ref={passwordInputRef}
              label="Password"
              placeholder="Enter your password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (fieldErrors.password) {
                  setFieldErrors({ ...fieldErrors, password: undefined });
                }
              }}
              leftIcon={<Lock size={18} color="#94A3B8" />}
              isPassword
              error={fieldErrors.password}
              dark={false}
              returnKeyType="go"
              onSubmitEditing={handleLogin}
            />

            {/* Sign In Button */}
            <Button
              title={isLoading ? 'Signing in...' : 'Sign In'}
              onPress={handleLogin}
              loading={isLoading}
              variant="primary"
              size="md"
              rightIcon={<ArrowRight size={18} color={theme.colors.textWhite} />}
              style={{
                ...styles.submitBtn,
                backgroundColor: orgAccent,
                shadowColor: orgAccent,
              }}
            />

            {/* Back to Company URL Link */}
            <TouchableOpacity
              style={styles.changeUrlBtn}
              onPress={handleChangeCompanyUrl}
              activeOpacity={0.75}
            >
              <ArrowLeft size={14} color={theme.colors.blue} />
              <Text style={styles.changeUrlText}>Change Company URL</Text>
            </TouchableOpacity>
          </View>
        )}
      </Card>

      {/* Footer Area */}
      <View style={styles.footerContainer}>
        <View style={styles.poweredRow}>
          <Text style={styles.footerText}>Powered by </Text>
          <View style={styles.jeenwebBadge}>
            <Text style={styles.jeenwebText}>JEENWEB</Text>
          </View>
        </View>
      </View>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  screenWrapper: {
    backgroundColor: '#FFFFFF',
    flex: 1,
  },
  scrollContainer: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.xl,
    paddingBottom: theme.spacing.xxxl,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
  },
  heroHeader: {
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  topDomainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    // paddingHorizontal: 12,
    // paddingVertical: 6,
    // borderRadius: 999,
    // backgroundColor: '#F8FAFC',
     borderBottomWidth: 0.4,
    borderBottomColor: '#1f78ecff',
    // marginBottom: 14,
  },
  topDomainText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  heroOrgTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#0F172A',
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  heroPoweredSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 2.2,
    marginTop: 4,
    textAlign: 'center',
  },
  formCard: {
    width: '100%',
    maxWidth: 420,
    padding: 24,
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: 26,
    shadowColor: '#0F2D5F',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 4,
  },
  orgHeaderArea: {
    alignItems: 'center',
    marginBottom: 22,
  },
  orgLogoImg: {
    width: 210,
    height: 68,
    marginBottom: 10,
  },
  orgMonogramBadge: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 4,
  },
  orgMonogramText: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
  },
  orgSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: theme.radii.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    fontSize: theme.typography.sizes.xs,
    color: '#DC2626',
    lineHeight: 16,
  },
  submitBtn: {
    marginTop: 6,
    width: '100%',
    borderRadius: 14,
  },
  changeUrlBtn: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  changeUrlText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.blue,
  },
  inactiveContainer: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  inactiveIconBox: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  inactiveTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 6,
    textAlign: 'center',
  },
  inactiveMessage: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 18,
  },
  returnLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  returnLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.blue,
  },
  footerContainer: {
    marginTop: theme.spacing.xxl,
    alignItems: 'center',
    gap: 6,
  },
  poweredRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerText: {
    fontSize: theme.typography.sizes.xxs,
    color: '#94A3B8',
  },
  jeenwebBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.radii.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  jeenwebText: {
    fontSize: theme.typography.sizes.xxs,
    fontWeight: theme.typography.weights.heavy,
    color: theme.colors.primary,
    letterSpacing: 1,
  },
  helpdeskText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  versionText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
    marginTop: 2,
    letterSpacing: 0.3,
  },
});
