import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Alert, Image } from 'react-native';
import { Smartphone, ArrowLeft, Send } from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { requestDeviceRegistration } from '../../api/authApi';
import { getDeviceId } from '../../utils/device';
import { AuthStackParamList } from '../../navigation/types';

import { useAuthStore } from '../../store/authStore';

type Props = NativeStackScreenProps<AuthStackParamList, 'DeviceRegistration'>;

export const DeviceRegistrationScreen: React.FC<Props> = ({ route, navigation }) => {
  const { username, password } = route.params;
  const { tenant, tenantSlug } = useAuthStore();
  const [deviceId, setDeviceId] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getDeviceId().then(setDeviceId);
  }, []);

  const handleRequestAuthorization = async () => {
    if (!deviceId) return;

    setLoading(true);
    try {
      const response = await requestDeviceRegistration({
        username,
        password,
        deviceId,
      });

      if (response.success || response.status === 'PENDING_APPROVAL') {
        navigation.navigate('PendingApproval', {
          type: 'device',
          title: 'Device Authorization Submitted',
          message:
            'Your device registration request has been submitted to the administrator. Once approved, you will be able to log in from this device.',
        });
      } else {
        Alert.alert('Request Failed', response.message || 'Unable to submit device registration.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Network error while requesting device approval.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenWrapper
      scrollable
      dark={false}
      showAmbientGlows={false}
      statusBarStyle="dark-content"
      style={styles.screenWrapper}
      contentContainerStyle={styles.container}
    >
      <View style={styles.logo}>
        <View style={styles.logoWrap}>
          <Image
            source={require('../../Images/logo.png')}
            style={styles.logoImage}
            resizeMode="contain"
          />
        </View>
        <Text style={styles.logoSubtitle}>DEVICE GOVERNANCE</Text>
      </View>

      <Card variant="light" dark={false} style={styles.card}>
        <View style={styles.iconContainer}>
          <View style={styles.iconCircle}>
            <Smartphone size={32} color={theme.colors.blue} />
          </View>
          <StatusBadge
            label="New Device Detected"
            status="warning"
            style={styles.badge}
            textStyle={styles.badgeText}
          />
        </View>

        <Text style={styles.title}>Device Authorization Required</Text>
        <Text style={styles.description}>
          Under the Interlink zero-trust policy, all devices must be verified and authorized by an
          administrator before accessing company workspaces.
        </Text>

        <View style={styles.infoBox}>
          {tenant?.name || tenantSlug ? (
            <>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Workspace</Text>
                <Text style={styles.infoValue}>
                  {tenant?.name || tenantSlug}
                </Text>
              </View>
              <View style={styles.divider} />
            </>
          ) : null}
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Account</Text>
            <Text style={styles.infoValue}>{username}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Device Fingerprint</Text>
            <Text style={[styles.infoValue, styles.fingerprint]} numberOfLines={1}>
              {deviceId || 'Resolving...'}
            </Text>
          </View>
        </View>

        <Button
          title="Request Device Authorization"
          onPress={handleRequestAuthorization}
          loading={loading}
          variant="primary"
          size="md"
          rightIcon={<Send size={16} color={theme.colors.textWhite} />}
          style={styles.actionBtn}
        />

        <Button
          title="Back to Sign In"
          onPress={() => navigation.navigate(tenantSlug ? 'WorkspaceLogin' : 'Login')}
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft size={16} color={theme.colors.blue} />}
          style={styles.backBtn}
        />
      </Card>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  screenWrapper: {
    backgroundColor: theme.colors.canvas,
  },
  container: {
    padding: theme.spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    backgroundColor: theme.colors.canvas,
  },
  logo: {
    marginBottom: theme.spacing.xl,
    alignItems: 'center',
  },
  logoWrap: {
    width: 190,
    height: 54,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: {
    width: 190,
    height: 190,
  },
  logoSubtitle: {
    fontSize: 10,
    fontWeight: theme.typography.weights.bold,
    color: theme.colors.blue,
    letterSpacing: 1.5,
    marginTop: 2,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    alignItems: 'center',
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
  iconContainer: {
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  badge: {
    marginTop: 10,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  badgeText: {
    color: '#B45309',
  },
  title: {
    fontSize: theme.typography.sizes.xl,
    fontWeight: theme.typography.weights.heavy,
    color: theme.colors.textPrimary,
    textAlign: 'center',
    marginTop: theme.spacing.xs,
  },
  description: {
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: theme.spacing.sm,
  },
  infoBox: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: theme.spacing.md,
    marginTop: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  infoLabel: {
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.textSecondary,
    fontWeight: theme.typography.weights.medium,
  },
  infoValue: {
    fontSize: theme.typography.sizes.xs,
    color: theme.colors.textPrimary,
    fontWeight: theme.typography.weights.semibold,
  },
  fingerprint: {
    color: theme.colors.blue,
    maxWidth: '55%',
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 10,
  },
  actionBtn: {
    width: '100%',
  },
  backBtn: {
    marginTop: theme.spacing.sm,
  },
});
