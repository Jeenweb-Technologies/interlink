import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  Image,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import {
  ArrowRight,
  AlertCircle,
  Globe,
} from 'lucide-react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { useAuthStore } from '../../store/authStore';
import { findWorkspace } from '../../api/authApi';
import {
  ROOT_DOMAIN,
  normalizeTenantSlug,
} from '../../api/apiClient';
import { AuthStackParamList } from '../../navigation/types';

type LoginScreenNavigationProp = NativeStackNavigationProp<AuthStackParamList, 'Login'>;

interface LoginScreenProps {
  navigation: LoginScreenNavigationProp;
}

/**
 * Parses organization name OR full Company URL inputs such as:
 * - "vaishnavi" (with default .myinterlink.in suffix shown in input)
 * - "jeenweb.myinterlink.in"
 * - "https://jeenweb.myinterlink.in/"
 */
const parseCompanyUrlInput = (
  raw: string
): { valid: boolean; slug?: string; targetOrigin?: string; error?: string } => {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed) {
    return { valid: false, error: 'Please enter your organization name.' };
  }

  const explicitProto = trimmed.startsWith('http://')
    ? 'http'
    : trimmed.startsWith('https://')
      ? 'https'
      : 'https';

  const withoutProto = trimmed.replace(/^https?:\/\//i, '');
  const hostAndPort = withoutProto.split(/[/?#]/)[0];
  const host = hostAndPort.split(':')[0].replace(/^www\./, '');

  if (!host) {
    return { valid: false, error: 'Please enter a valid organization name.' };
  }

  if (host === ROOT_DOMAIN) {
    return {
      valid: false,
      error: `Please enter your organization name before .${ROOT_DOMAIN}.`,
    };
  }

  const rootSuffix = `.${ROOT_DOMAIN}`;
  if (host.endsWith(rootSuffix)) {
    const slugPart = host.slice(0, -rootSuffix.length);
    const cleanSlug = normalizeTenantSlug(slugPart);
    if (!cleanSlug) {
      return {
        valid: false,
        error: `Please enter a valid organization name (e.g. vaishnavi).`,
      };
    }
    return {
      valid: true,
      slug: cleanSlug,
      targetOrigin: `${explicitProto}://${cleanSlug}.${ROOT_DOMAIN}`,
    };
  }

  // Standard case: user only types organization name (e.g. "vaishnavi", "jeenweb")
  if (!host.includes('.')) {
    const cleanSlug = normalizeTenantSlug(host);
    if (!cleanSlug) {
      return { valid: false, error: 'Please enter a valid organization name.' };
    }
    return {
      valid: true,
      slug: cleanSlug,
      targetOrigin: `https://${cleanSlug}.${ROOT_DOMAIN}`,
    };
  }

  // Custom verified domain support (e.g. "portal.company.com")
  return { valid: true, targetOrigin: `${explicitProto}://${host}` };
};

export const LoginScreen: React.FC<LoginScreenProps> = ({ navigation }) => {
  const {
    selectWorkspace,
    selectWorkspaceByOrigin,
    workspaceErrorBanner,
    error,
    clearError,
    clearWorkspaceErrorBanner,
  } = useAuthStore();

  const [companyNameInput, setCompanyNameInput] = useState('');
  const [findingWorkspace, setFindingWorkspace] = useState(false);
  const [workspaceLookupError, setWorkspaceLookupError] = useState<string | null>(null);

  const showWorkspaceStatusNotice = (status?: string, name?: string) => {
    if (!name) return;
    if (status === 'pending') {
      Alert.alert(
        'Awaiting Approval',
        `"${name}" is awaiting developer approval before users can sign in.`
      );
    } else if (status === 'suspended' || status === 'rejected') {
      Alert.alert(
        status === 'suspended' ? 'Workspace Suspended' : 'Workspace Declined',
        `"${name}" is currently ${status}.`
      );
    }
  };

  const handleSubmitCompanyUrl = async () => {
    if (findingWorkspace) return;
    clearError();
    clearWorkspaceErrorBanner();
    setWorkspaceLookupError(null);

    const parsed = parseCompanyUrlInput(companyNameInput);
    if (!parsed.valid) {
      setWorkspaceLookupError(parsed.error || 'Please enter your organization name.');
      return;
    }

    setFindingWorkspace(true);
    try {
      // Custom domain (non-myinterlink.in)
      if (parsed.targetOrigin && !parsed.slug) {
        const directRes = await selectWorkspaceByOrigin(parsed.targetOrigin);
        if (directRes.success && directRes.tenant) {
          showWorkspaceStatusNotice(directRes.tenant.status, directRes.tenant.name);
          navigation.navigate('WorkspaceLogin');
          return;
        }
        setWorkspaceLookupError(
          directRes.message || `No workspace found for "${companyNameInput.trim()}".`
        );
        return;
      }

      const cleanSlug = parsed.slug || '';

      // 1. Check root workspace registry (`https://myinterlink.in/api/auth/find-workspace?slug=...`)
      const res = await findWorkspace(cleanSlug);
      if (res.success && res.workspace) {
        const ws = res.workspace;
        showWorkspaceStatusNotice(ws.status, ws.name);

        const selection = await selectWorkspace(ws.slug, ws);
        if (!selection.success) {
          setWorkspaceLookupError(
            selection.message || `Workspace "${cleanSlug}" could not be loaded.`
          );
          return;
        }

        navigation.navigate('WorkspaceLogin');
        return;
      }

      // 2. Direct fallback via subdomain (`https://<slug>.myinterlink.in/api/auth/tenant-info`)
      //    or root with `x-tenant-slug` header (matching frontend & backend tenantMiddleware)
      const directRes = await selectWorkspaceByOrigin(
        parsed.targetOrigin || `https://${cleanSlug}.${ROOT_DOMAIN}`,
        cleanSlug
      );
      if (directRes.success && directRes.tenant) {
        showWorkspaceStatusNotice(directRes.tenant.status, directRes.tenant.name);
        navigation.navigate('WorkspaceLogin');
        return;
      }

      const isNetworkIssue =
        res.status === 'NETWORK_ERROR' ||
        res.status === 'TIMEOUT' ||
        directRes.status === 'NETWORK_ERROR' ||
        directRes.status === 'TIMEOUT';

      if (isNetworkIssue && res.httpStatus !== 404 && directRes.status !== 'TENANT_NOT_FOUND') {
        setWorkspaceLookupError(
          'Cannot connect to server. Please check your internet connection.'
        );
        return;
      }

      setWorkspaceLookupError(
        res.message || directRes.message || `No workspace found for "${cleanSlug}".`
      );
    } catch (err: any) {
      setWorkspaceLookupError(
        err?.message || `No workspace found for "${companyNameInput.trim()}".`
      );
    } finally {
      setFindingWorkspace(false);
    }
  };

  const activeBanner = workspaceErrorBanner || workspaceLookupError || error;

  /*
   * Legacy single-screen Find Workspace / Platform Admin switcher & inline login form
   * replaced by dedicated Company URL (.myinterlink.in) -> WorkspaceLogin (Email & Password) flow.
   */

  return (
    <ScreenWrapper
      scrollable
      dark={false}
      showAmbientGlows={false}
      statusBarStyle="dark-content"
      style={styles.screenWrapper}
      contentContainerStyle={styles.scrollContainer}
    >
      {/* Top Brand Area */}
      <View style={styles.headerArea}>
        <View style={styles.logoWrap}>
          <Image
            source={require('../../Images/logo.png')}
            style={styles.logoImage}
            resizeMode="contain"
          />
        </View>
        <Text style={styles.logoSubtitle}>WORKSPACE PORTAL</Text>
      </View>

      {/* Company URL Card */}
      <Card variant="light" dark={false} style={styles.formCard}>
        <Text style={styles.title}>Organization &amp; Workspace</Text>
        <Text style={styles.subtitle}>
          Enter your organization name to continue to sign in
        </Text>

        {activeBanner ? (
          <View style={styles.errorBanner}>
            <AlertCircle size={16} color={theme.colors.danger} />
            <Text style={styles.errorBannerText}>{activeBanner}</Text>
          </View>
        ) : null}

        <View style={styles.urlFieldGroup}>
          <Text style={styles.fieldLabel}>
            COMPANY URL <Text style={styles.requiredMark}>*</Text>
          </Text>
          <View
            style={[
              styles.urlInputWrap,
              workspaceLookupError ? styles.urlInputWrapError : null,
            ]}
          >
            <Globe size={16} color="#64748B" style={styles.urlIcon} />
            <TextInput
              style={styles.urlInput}
              placeholder=""
              placeholderTextColor="#94A3B8"
              selectionColor={theme.colors.blue}
              underlineColorAndroid="transparent"
              autoCapitalize="none"
              autoCorrect={false}
              value={companyNameInput}
              onChangeText={(text) => {
                setCompanyNameInput(text);
                if (workspaceLookupError) setWorkspaceLookupError(null);
              }}
              returnKeyType="go"
              onSubmitEditing={handleSubmitCompanyUrl}
            />
            <View style={styles.urlSuffixBox}>
              <Text style={styles.urlSuffixText}>.{ROOT_DOMAIN}</Text>
            </View>
          </View>
          <Text style={styles.helperHint}>
            Type only your organization name.
          </Text>
        </View>

        <Button
          title={findingWorkspace ? 'Verifying URL...' : 'Continue'}
          onPress={handleSubmitCompanyUrl}
          loading={findingWorkspace}
          variant="primary"
          size="md"
          rightIcon={
            findingWorkspace ? (
              <ActivityIndicator size="small" color={theme.colors.textWhite} />
            ) : (
              <ArrowRight size={18} color={theme.colors.textWhite} />
            )
          }
          style={styles.submitBtn}
        />

        <View style={styles.registerContainer}>
          <Text style={styles.registerPrompt}>
            Need a workspace? Contact your{' '}
            <Text style={styles.developerHintBold}>platform developer</Text> to
            provision your organization.
          </Text>
        </View>
      </Card>

      {/* Footer Area */}
      <View style={styles.footerContainer}>
        <View style={styles.poweredRow}>
          <Text style={styles.footerText}>Powered by </Text>
          <View style={styles.jeenwebBadge}>
            <Text style={styles.jeenwebText}>JEENWEB</Text>
          </View>
        </View>
        <Text style={styles.versionText}>Version: 01.25.12</Text>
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
    paddingTop: theme.spacing.xxl,
    paddingBottom: theme.spacing.xxxl,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
  },
  headerArea: {
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  logoWrap: {
    width: 220,
    height: 62,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: {
    width: 220,
    height: 220,
  },
  logoSubtitle: {
    fontSize: 11,
    fontWeight: theme.typography.weights.bold,
    color: theme.colors.blue,
    letterSpacing: 1.2,
    marginTop: 2,
  },
  formCard: {
    width: '100%',
    maxWidth: 440,
    padding: theme.spacing.xl,
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: theme.radii.xl,
    shadowColor: '#17365D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  title: {
    fontSize: 22,
    fontWeight: theme.typography.weights.heavy,
    color: theme.colors.textPrimary,
    letterSpacing: -0.4,
    textAlign: 'left',
  },
  subtitle: {
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.textSecondary,
    textAlign: 'left',
    marginTop: 4,
    marginBottom: theme.spacing.lg,
    lineHeight: 18,
  },
  urlFieldGroup: {
    marginBottom: theme.spacing.md,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: '#475569',
    marginBottom: 6,
  },
  requiredMark: {
    color: theme.colors.danger,
  },
  urlInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: theme.radii.md,
    height: 48,
    overflow: 'hidden',
  },
  urlInputWrapError: {
    borderColor: theme.colors.danger,
  },
  urlIcon: {
    marginLeft: 12,
    marginRight: 8,
  },
  urlInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    paddingVertical: 10,
    paddingRight: 8,
  },
  urlSuffixBox: {
    height: '100%',
    justifyContent: 'center',
    paddingHorizontal: 12,
    backgroundColor: '#F1F5F9',
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
  },
  urlSuffixText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  helperHint: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 6,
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
    marginTop: theme.spacing.sm,
    width: '100%',
  },
  registerContainer: {
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    alignItems: 'center',
  },
  registerPrompt: {
    fontSize: theme.typography.sizes.xs,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  developerHintBold: {
    fontWeight: '700',
    color: '#334155',
  },
  footerContainer: {
    marginTop: theme.spacing.xxl,
    alignItems: 'center',
    gap: 8,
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
  versionText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
    marginTop: 4,
    letterSpacing: 0.3,
  },
});
