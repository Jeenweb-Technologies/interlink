import React, { useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  BackHandler,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  FolderKanban,
  ListChecks,
  StickyNote,
  Video,
  Clock,
  Calendar,
  CalendarDays,
  Bell,
  Ticket,
  BookOpen,
  FolderOpen,
  Megaphone,
  BarChart3,
  Receipt,
  TrendingUp,
  CheckCheck,
  LayoutGrid,
} from 'lucide-react-native';
import { ScreenWrapper } from '../../components/common/ScreenWrapper';
import { AppHeader } from '../../components/common/AppHeader';
import { NoPermissionView } from '../../components/common/NoPermissionView';
import { theme } from '../../constants/theme';
import { usePermissionStore } from '../../store/permissionStore';

interface ModuleItem {
  id: string;
  title: string;
  subtitle: string;
  screenName: string;
  icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  iconColor: string;
  iconBg: string;
}

// Mirrors frontend/src/components/layout/navigationConfig.js (titles, subtitles, icons & accents)
const MODULE_ITEMS: ModuleItem[] = [
  {
    id: 'projects',
    title: 'Projects',
    subtitle: 'Initiatives, milestones & Gantt',
    screenName: 'ProjectsScreen',
    icon: FolderKanban,
    iconColor: '#4F46E5',
    iconBg: '#EEF2FF',
  },
  {
    id: 'tasks',
    title: 'Tasks',
    subtitle: 'Boards, list & timelines',
    screenName: 'TasksScreen',
    icon: ListChecks,
    iconColor: '#059669',
    iconBg: '#ECFDF5',
  },
  {
    id: 'meetings',
    title: 'Meetings',
    subtitle: 'Video & whiteboard',
    screenName: 'MeetingsScreen',
    icon: Video,
    iconColor: '#0D9488',
    iconBg: '#F0FDFA',
  },
  {
    id: 'notes',
    title: 'Notes',
    subtitle: 'Personal & shared notes',
    screenName: 'NotesScratchpadScreen',
    icon: StickyNote,
    iconColor: '#D97706',
    iconBg: '#FFFBEB',
  },
  {
    id: 'knowledge_base',
    title: 'Knowledge Base',
    subtitle: 'Articles & guides',
    screenName: 'KnowledgeBaseScreen',
    icon: BookOpen,
    iconColor: '#0284C7',
    iconBg: '#F0F9FF',
  },
  {
    id: 'calendar',
    title: 'Calendar',
    subtitle: 'Schedule & events',
    screenName: 'CalendarScreen',
    icon: CalendarDays,
    iconColor: '#4F46E5',
    iconBg: '#EEF2FF',
  },
  {
    id: 'reminders',
    title: 'Reminders',
    subtitle: 'Alerts & follow-ups',
    screenName: 'ReminderCenterScreen',
    icon: Bell,
    iconColor: '#E11D48',
    iconBg: '#FFF1F2',
  },
  {
    id: 'announcements',
    title: 'Announcements',
    subtitle: 'Company updates',
    screenName: 'AnnouncementsScreen',
    icon: Megaphone,
    iconColor: '#D97706',
    iconBg: '#FFFBEB',
  },
  // {
  //   id: 'tickets',
  //   title: 'Support Tickets',
  //   subtitle: 'Helpdesk queues & SLAs',
  //   screenName: 'SupportTicketsScreen',
  //   icon: Ticket,
  //   iconColor: '#0284C7',
  //   iconBg: '#F0F9FF',
  // },
  {
    id: 'expenses',
    title: 'Expenses',
    subtitle: 'Claims & allowances',
    screenName: 'ExpensesScreen',
    icon: Receipt,
    iconColor: '#059669',
    iconBg: '#ECFDF5',
  },
  // {
  //   id: 'documents',
  //   title: 'Documents',
  //   subtitle: 'Enterprise vault',
  //   screenName: 'DocumentCenterScreen',
  //   icon: FolderOpen,
  //   iconColor: '#2563EB',
  //   iconBg: '#EFF6FF',
  // },
  // {
  //   id: 'polls',
  //   title: 'Polls & Surveys',
  //   subtitle: 'Feedback & voting',
  //   screenName: 'PollsSurveysScreen',
  //   icon: BarChart3,
  //   iconColor: '#0D9488',
  //   iconBg: '#F0FDFA',
  // },
  // {
  //   id: 'attendance',
  //   title: 'Attendance',
  //   subtitle: 'Shifts & check-ins',
  //   screenName: 'AttendanceScreen',
  //   icon: Clock,
  //   iconColor: '#2563EB',
  //   iconBg: '#EFF6FF',
  // },
  // {
  //   id: 'timesheets',
  //   title: 'Timesheets',
  //   subtitle: 'Weekly time logs',
  //   screenName: 'TimesheetsScreen',
  //   icon: Calendar,
  //   iconColor: '#4F46E5',
  //   iconBg: '#EEF2FF',
  // },
  // {
  //   id: 'performance',
  //   title: 'Performance',
  //   subtitle: 'Goals, OKRs & reviews',
  //   screenName: 'PerformanceScreen',
  //   icon: TrendingUp,
  //   iconColor: '#0284C7',
  //   iconBg: '#F0F9FF',
  // },
  // {
  //   id: 'workflows',
  //   title: 'Approvals',
  //   subtitle: 'Workflow inbox',
  //   screenName: 'ApprovalsScreen',
  //   icon: CheckCheck,
  //   iconColor: '#2563EB',
  //   iconBg: '#EFF6FF',
  // },
];

export const AddMenuScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { hasPermission } = usePermissionStore();

  const handleBackToHome = () => {
    navigation.navigate('Main', { screen: 'HomeTab' });
  };

  useEffect(() => {
    const onBackPress = () => {
      navigation.navigate('Main', { screen: 'HomeTab' });
      return true;
    };

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      onBackPress
    );

    return () => subscription.remove();
  }, [navigation]);

  // Filter modules strictly by role, enabled tenant modules, and user permissions
  const allowedModuleItems = MODULE_ITEMS.filter((item) =>
    hasPermission(item.id, 'read')
  );

  // Pair into rows of max 2 boxes per line matching web AppsLauncherModal 2-column grid
  const moduleRows = useMemo(() => {
    const rows: ModuleItem[][] = [];
    for (let i = 0; i < allowedModuleItems.length; i += 2) {
      rows.push(allowedModuleItems.slice(i, i + 2));
    }
    return rows;
  }, [allowedModuleItems]);

  const handleNavigate = (item: ModuleItem) => {
    if (!hasPermission(item.id, 'read')) {
      return;
    }
    navigation.navigate(item.screenName);
  };

  if (allowedModuleItems.length === 0) {
    return (
      <NoPermissionView
        moduleName="Modules"
        headerTitle="Modules"
        onBackPress={handleBackToHome}
      />
    );
  }

  return (
    <ScreenWrapper
      dark={false}
      edges={['right', 'bottom', 'left']}
      statusBarStyle="light-content"
    >
      {/* Full Screen Header */}
      <AppHeader
        title="Modules"
        onBackPress={handleBackToHome}
        backgroundColor={theme.colors.primary}
        curveRadius={65}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
      >
    

        {/* 2-Column Horizontal Box Grid */}
        <View style={styles.gridContainer}>
          {moduleRows.map((row, rowIndex) => (
            <View key={`mod-row-${rowIndex}`} style={styles.gridRow}>
              {row.map((item) => {
                const IconComponent = item.icon;

                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.moduleBox,
                      {
                        backgroundColor: item.iconBg,
                        borderColor: `${item.iconColor}29`,
                      },
                    ]}
                    activeOpacity={0.75}
                    onPress={() => handleNavigate(item)}
                  >
                    {/* Centered White Icon Tile */}
                    <View style={styles.iconWrap}>
                      <IconComponent
                        size={23}
                        color={item.iconColor}
                        strokeWidth={2.2}
                      />
                    </View>

                    {/* Centered Title + Subtitle */}
                    <View style={styles.cardContent}>
                      <Text style={styles.cardTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.cardSubtitle} numberOfLines={2}>
                        {item.subtitle}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              {row.length === 1 ? <View style={styles.gridSpacer} /> : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </ScreenWrapper>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  contentContainer: {
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 40,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  gridContainer: {
    gap: 12,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  moduleBox: {
    flex: 1,
    minHeight: 138,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF6FF',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.05,
        shadowRadius: 7,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  gridSpacer: {
    flex: 1,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 11,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 4,
      },
      android: {
        elevation: 1.5,
      },
    }),
  },
  cardContent: {
    width: '100%',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: theme.typography.weights.bold,
    color: '#0F172A',
    textAlign: 'center',
  },
  cardSubtitle: {
    fontSize: 11.5,
    color: '#475569',
    lineHeight: 16,
    marginTop: 4,
    textAlign: 'center',
  },
});
