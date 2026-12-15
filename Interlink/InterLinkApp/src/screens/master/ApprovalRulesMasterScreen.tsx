import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  BarChart3,
  BookOpen,
  Layers,
  UserCheck,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { theme } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { usePermissionStore } from '../../store/permissionStore';
import { getWorkflowMeta, WorkflowMeta } from '../../api/workflowApi';
import { WF_COLORS } from '../../components/workflows/WorkflowUiShared';
import { WorkflowRuleBuilderPanel } from '../../components/workflows/WorkflowRuleBuilderPanel';
import {
  WorkflowReportsPanel,
  WorkflowTemplatesPanel,
} from '../../components/workflows/WorkflowAdminPanels';
import { WorkflowDelegationsPanel } from '../../components/workflows/WorkflowDelegationsPanel';
import { WorkflowRequestDetailModal } from '../../components/workflows/WorkflowRequestDetailModal';

type ApprovalRuleTab = 'designer' | 'templates' | 'reports' | 'delegations';

const TABS: Array<{
  key: ApprovalRuleTab;
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { key: 'designer', label: 'Rule Builder', icon: Layers },
  { key: 'templates', label: 'Templates', icon: BookOpen },
  { key: 'reports', label: 'History & Reports', icon: BarChart3 },
  { key: 'delegations', label: 'Limits & Backup', icon: UserCheck },
];

export const ApprovalRulesMasterScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuthStore();
  const { isAdmin: isPermAdmin, hasModule } = usePermissionStore();

  const role = (user?.role || '').toLowerCase();
  const isAdmin = Boolean(
    hasModule('workflows') &&
      (isPermAdmin ||
        role === 'admin' ||
        role === 'super admin' ||
        role === 'super_admin' ||
        role === 'developer')
  );

  const [activeTab, setActiveTab] = useState<ApprovalRuleTab>('designer');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [meta, setMeta] = useState<WorkflowMeta>({
    allowedProcessTypes: [],
    users: [],
    departments: [],
    userTypes: [],
  });
  const [designerDefId, setDesignerDefId] = useState<number | null>(null);
  const [detailInstanceId, setDetailInstanceId] = useState<number | null>(null);

  const loadMeta = useCallback(async () => {
    try {
      const metaRes = await getWorkflowMeta();
      const payload = metaRes.data || metaRes;
      if (payload) {
        setMeta({
          allowedProcessTypes: payload.allowedProcessTypes || [],
          permissions: payload.permissions,
          users: payload.users || [],
          departments: payload.departments || [],
          userTypes: payload.userTypes || [],
        });
      }
    } catch {
      // silent
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadMeta();
    }
  }, [isAdmin, loadMeta]);

  if (!isAdmin) {
    return (
      <NoPermissionView
        moduleName="Approval Rules"
        headerTitle="Approval Rules"
        onBackPress={() => navigation.goBack()}
      />
    );
  }

  return (
    <ScreenWrapper
      dark={false}
      edges={['right', 'bottom', 'left']}
      statusBarStyle="light-content"
    >
      <AppHeader
        title="Approval Rules"
        onBackPress={() => navigation.goBack()}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
      />

      {/* Sub-Navigation Pills */}
      <View style={styles.navStripWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.navStrip}
        >
          {TABS.map((t) => {
            const active = activeTab === t.key;
            const Icon = t.icon;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setActiveTab(t.key)}
                style={[styles.navPill, active && styles.navPillActive]}
              >
                <Icon size={14} color={active ? '#FFFFFF' : WF_COLORS.muted} />
                <Text
                  style={[styles.navPillText, active && { color: '#FFFFFF' }]}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: WF_COLORS.bg }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setRefreshKey((k) => k + 1);
              loadMeta();
            }}
            tintColor={WF_COLORS.sky}
          />
        }
      >
        {activeTab === 'designer' ? (
          <WorkflowRuleBuilderPanel
            key={`designer_${refreshKey}`}
            users={meta.users}
            departments={meta.departments}
            userTypes={meta.userTypes}
            initialDefinitionId={designerDefId}
            onConsumeInitialId={() => setDesignerDefId(null)}
          />
        ) : null}

        {activeTab === 'templates' ? (
          <WorkflowTemplatesPanel
            key={`templates_${refreshKey}`}
            onClonedToDesigner={(defId) => {
              setDesignerDefId(defId);
              setActiveTab('designer');
            }}
          />
        ) : null}

        {activeTab === 'reports' ? (
          <WorkflowReportsPanel
            key={`reports_${refreshKey}`}
            onOpenDetail={(id) => setDetailInstanceId(id)}
          />
        ) : null}

        {activeTab === 'delegations' ? (
          <WorkflowDelegationsPanel
            key={`delegations_${refreshKey}`}
            isAdmin={isAdmin}
            users={meta.users}
            userTypes={meta.userTypes}
            currentUserId={user?.id ? Number(user.id) : undefined}
          />
        ) : null}
      </ScrollView>

      <WorkflowRequestDetailModal
        visible={detailInstanceId !== null}
        instanceId={detailInstanceId}
        users={meta.users}
        onClose={() => setDetailInstanceId(null)}
        onUpdated={() => setRefreshKey((k) => k + 1)}
      />
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  navStripWrap: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: WF_COLORS.border,
  },
  navStrip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  navPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
  },
  navPillActive: {
    backgroundColor: WF_COLORS.navy,
  },
  navPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: WF_COLORS.muted,
  },
  content: {
    padding: 14,
    paddingBottom: 36,
  },
});
