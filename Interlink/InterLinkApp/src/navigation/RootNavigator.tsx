import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, StatusBar, Image } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuthStore } from '../store/authStore';
import { AuthNavigator } from './AuthNavigator';
import { MainTabNavigator } from './MainTabNavigator';
import { ProjectsScreen } from '../screens/main/ProjectsScreen';
import { TasksScreen } from '../screens/main/TasksScreen';
import { NotesScratchpadScreen } from '../screens/main/NotesScratchpadScreen';
import { TaskKanbanScreen } from '../screens/tasks/TaskKanbanScreen';
import { TaskCalendarScreen } from '../screens/tasks/TaskCalendarScreen';
import { TaskGanttScreen } from '../screens/tasks/TaskGanttScreen';
import { TaskManagementListScreen } from '../screens/tasks/TaskManagementListScreen';
import { ProjectDurationLogScreen } from '../screens/tasks/ProjectDurationLogScreen';
import { TeamWorkloadScreen } from '../screens/tasks/TeamWorkloadScreen';
import { ProjectDetailScreen } from '../screens/projects/ProjectDetailScreen';
import { EditProfileScreen } from '../screens/profile/EditProfileScreen';
import { AddMenuScreen } from '../screens/main/AddMenuScreen';
import { MeetingsScreen } from '../screens/meetings/MeetingsScreen';
import { AttendanceScreen } from '../screens/attendance/AttendanceScreen';
import { TimesheetsScreen } from '../screens/timesheets/TimesheetsScreen';
import { CalendarScreen } from '../screens/calendar/CalendarScreen';
import { ReminderCenterScreen } from '../screens/reminders/ReminderCenterScreen';
import { SupportTicketsScreen } from '../screens/tickets/SupportTicketsScreen';
import { KnowledgeBaseScreen } from '../screens/knowledge/KnowledgeBaseScreen';
import { DocumentCenterScreen } from '../screens/documents/DocumentCenterScreen';
import { AnnouncementsScreen } from '../screens/announcements/AnnouncementsScreen';
import { PollsSurveysScreen } from '../screens/polls/PollsSurveysScreen';
import { ExpensesScreen } from '../screens/expenses/ExpensesScreen';
import { PerformanceScreen } from '../screens/performance/PerformanceScreen';
import { ApprovalsScreen } from '../screens/workflows/ApprovalsScreen';
import { SuperAdminScreen } from '../screens/superadmin/SuperAdminScreen';
import { RootStackParamList } from './types';
import { theme } from '../constants/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

const isSuperAdminRole = (role?: string): boolean => {
  if (!role) return false;
  const r = role.toLowerCase().trim();
  return r === 'super_admin' || r === 'super admin' || r === 'developer';
};

export const RootNavigator: React.FC = () => {
  const { isAuthenticated, user, isInitializing } = useAuthStore();
  const [splashVisible, setSplashVisible] = useState(true);

  const isSuperAdmin = isSuperAdminRole(user?.role);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashVisible(false);
    }, 1800);
    return () => clearTimeout(timer);
  }, []);

  if (isInitializing || splashVisible) {
    return (
      <View style={styles.splashContainer}>
        <StatusBar barStyle="dark-content" />
        <Image
          source={require('../Images/logo.png')}
          style={styles.splashLogo}
          resizeMode="contain"
        />
        <Text style={styles.splashSubtitle}>WORKSPACE PORTAL</Text>
        <ActivityIndicator
          size="large"
          color={theme.colors.primary}
          style={styles.splashSpinner}
        />
        <Text style={styles.splashVersion}>Interlink Mobile v1.0.0</Text>
      </View>
    );
  }

  const renderCommonScreens = () => (
    <>
      <Stack.Screen
        name="ProjectsScreen"
        component={ProjectsScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TasksScreen"
        component={TasksScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="NotesScratchpadScreen"
        component={NotesScratchpadScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TaskKanbanScreen"
        component={TaskKanbanScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TaskCalendarScreen"
        component={TaskCalendarScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TaskGanttScreen"
        component={TaskGanttScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TaskManagementListScreen"
        component={TaskManagementListScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ProjectDurationLogScreen"
        component={ProjectDurationLogScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TeamWorkloadScreen"
        component={TeamWorkloadScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ProjectDetailScreen"
        component={ProjectDetailScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="EditProfileScreen"
        component={EditProfileScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="MeetingsScreen"
        component={MeetingsScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="AttendanceScreen"
        component={AttendanceScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="TimesheetsScreen"
        component={TimesheetsScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="CalendarScreen"
        component={CalendarScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ReminderCenterScreen"
        component={ReminderCenterScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="SupportTicketsScreen"
        component={SupportTicketsScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="KnowledgeBaseScreen"
        component={KnowledgeBaseScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="DocumentCenterScreen"
        component={DocumentCenterScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="AnnouncementsScreen"
        component={AnnouncementsScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="PollsSurveysScreen"
        component={PollsSurveysScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ExpensesScreen"
        component={ExpensesScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="PerformanceScreen"
        component={PerformanceScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="ApprovalsScreen"
        component={ApprovalsScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="AddMenuScreen"
        component={AddMenuScreen}
        options={{
          animation: 'slide_from_bottom',
        }}
      />
    </>
  );

  return (
    <Stack.Navigator
      key={!isAuthenticated ? 'auth-stack' : isSuperAdmin ? 'superadmin-stack' : 'user-stack'}
      initialRouteName={!isAuthenticated ? 'Auth' : isSuperAdmin ? 'SuperAdminScreen' : 'Main'}
      screenOptions={{
        headerShown: false,
        animation: 'fade',
      }}
    >
      {!isAuthenticated ? (
        <Stack.Screen name="Auth" component={AuthNavigator} />
      ) : isSuperAdmin ? (
        <>
          <Stack.Screen name="SuperAdminScreen" component={SuperAdminScreen} />
          <Stack.Screen name="Main" component={MainTabNavigator} />
          {renderCommonScreens()}
        </>
      ) : (
        <>
          <Stack.Screen name="Main" component={MainTabNavigator} />
          {renderCommonScreens()}
        </>
      )}
    </Stack.Navigator>
  );
};

const styles = StyleSheet.create({
  splashContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  splashLogo: {
    width: 260,
    height: 150,
  },
  splashSubtitle: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2.2,
    color: '#64748B',
  },
  splashSpinner: {
    marginTop: theme.spacing.xl,
  },
  splashVersion: {
    position: 'absolute',
    bottom: 36,
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '500',
    letterSpacing: 0.5,
  },
});
