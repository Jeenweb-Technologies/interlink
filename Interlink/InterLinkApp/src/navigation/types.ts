import { NavigatorScreenParams } from '@react-navigation/native';

export type AuthStackParamList = {
  Landing: undefined;
  Login: undefined;
  WorkspaceLogin: undefined;
  DeviceRegistration: {
    username: string;
    password: string;
  };
  PendingApproval: {
    type?: 'device' | 'organization';
    title?: string;
    message?: string;
  };
  RegisterOrg: undefined;
};

export type MasterStackParamList = {
  MasterHome: undefined;
  UserMaster: undefined;
  CompanyMaster: undefined;
  UserTypeMaster: undefined;
  DepartmentMaster: undefined;
  ChatSettingsMaster: undefined;
  ApprovalRulesMaster: undefined;
};

export type MainTabParamList = {
  HomeTab: undefined;
  ProjectsTab: undefined;
  AddActionTab?: undefined;
  ChatTab: undefined;
  ProfileTab: undefined;
};

export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
  ProjectsScreen?: { openCreate?: boolean };
  TasksScreen?: { openCreate?: boolean };
  NotesScratchpadScreen: undefined;
  TaskKanbanScreen: undefined;
  TaskCalendarScreen: undefined;
  TaskGanttScreen: undefined;
  TaskManagementListScreen: undefined;
  ProjectDurationLogScreen: undefined;
  TeamWorkloadScreen: undefined;
  ProjectDetailScreen: { projectId: number; projectName?: string; initialTab?: string };
  EditProfileScreen: undefined;
  AddMenuScreen: undefined;
  MeetingsScreen?: { joinRoomCode?: string; projectId?: number };
  AttendanceScreen: undefined;
  TimesheetsScreen: undefined;
  CalendarScreen?: { openCreateEvent?: boolean; initialDate?: string };
  ReminderCenterScreen?: { openCreate?: boolean };
  SupportTicketsScreen?: { openCreate?: boolean };
  KnowledgeBaseScreen?: { openCreate?: boolean };
  DocumentCenterScreen?: { openUpload?: boolean };
  AnnouncementsScreen?: { openCreate?: boolean };
  PollsSurveysScreen?: { openCreate?: boolean };
  ExpensesScreen?: { openCreate?: boolean };
  PerformanceScreen?: { initialTab?: string };
  ApprovalsScreen?: { initialTab?: string; initialRequestId?: number };
  SuperAdminScreen: undefined;
};
