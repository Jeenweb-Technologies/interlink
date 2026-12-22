import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { Clock, ArrowLeft } from 'lucide-react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { theme } from '../../constants/theme';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuthStore } from '../../store/authStore';
import { AuthStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<AuthStackParamList, 'PendingApproval'>;

export const PendingApprovalScreen: React.FC<Props> = ({ route, navigation }) => {
  const { tenantSlug } = useAuthStore();
  const params = route.params || {};
  const title = params.title || 'Pending Approval';
  const message =
    params.message ||
    'Your request has been registered and is waiting for administrator approval. You will receive access once approved.';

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
        <Text style={styles.logoSubtitle}>WORKSPACE PORTAL</Text>
      </View>

      <Card variant="light" dark={false} style={styles.card}>
        <View style={styles.iconCircle}>
          <Clock size={34} color="#D97706" />
        </View>

        <StatusBadge
          label="Awaiting Approval"
          status="warning"
          style={styles.badge}
          textStyle={styles.badgeText}
        />

        <Text style={styles.title}>{title}</Text>
        <Text style={styles.description}>{message}</Text>

        <View style={styles.tipBox}>
          <Text style={styles.tipTitle}>What happens next?</Text>
          <Text style={styles.tipText}>
            • Platform or Organization administrators review pending registrations.{'\n'}
            • Once verified, your status will switch to Active.{'\n'}
            • You can then return here to sign in with your credentials.
          </Text>
        </View>

        <Button
          title="Return to Sign In"
          onPress={() => navigation.navigate(tenantSlug ? 'WorkspaceLogin' : 'Login')}
          variant="primary"
          size="md"
          leftIcon={<ArrowLeft size={16} color={theme.colors.textWhite} />}
          style={styles.btn}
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
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FFFBEB',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  badge: {
    marginTop: 12,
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
    marginTop: theme.spacing.sm,
  },
  description: {
    fontSize: theme.typography.sizes.sm,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: theme.spacing.sm,
  },
  tipBox: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: theme.spacing.md,
    marginTop: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  tipTitle: {
    fontSize: theme.typography.sizes.xs,
    fontWeight: theme.typography.weights.bold,
    color: theme.colors.primary,
    marginBottom: 6,
  },
  tipText: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    lineHeight: 19,
  },
  btn: {
    width: '100%',
  },
});
