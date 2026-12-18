import { lazy, Suspense } from "react";
import { Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login";
import DeviceRegistration from "./pages/DeviceRegistration";
import PendingApproval from "./pages/PendingApproval";
const DeveloperPanel = lazy(() => import("./pages/admin/DeveloperPanel"));

const UserHome = lazy(() => import("./pages/user/UserHome"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard"));
const UserGroupMaster = lazy(() => import("./pages/admin/user/UserGroupMaster"));
const CreateUser = lazy(() => import("./pages/admin/user/CreateUser"));
const CreateUserType = lazy(() => import("./pages/admin/user/CreateUserType"));
const ActivityReport = lazy(() => import("./pages/admin/ActivityReport"));
const Profile = lazy(() => import("./pages/Profile"));
const CompanyMaster = lazy(() => import("./pages/admin/CompanyMaster"));
const OrganizationMaster = lazy(() => import("./pages/admin/OrganizationMaster"));
const DepartmentMaster = lazy(() => import("./pages/admin/DepartmentMaster"));
const ChatSettingsMaster = lazy(() => import("./pages/admin/ChatSettingsMaster"));
const ChatPage = lazy(() => import("./pages/chat/ChatPage"));
const UnifiedMailboxPage = lazy(() => import("./pages/mail/UnifiedMailboxPage"));
const ComposeEmailPage = lazy(() => import("./pages/mail/ComposeEmailPage"));
const MessageDetailPage = lazy(() => import("./pages/mail/MessageDetailPage"));
const MailboxConnectionsPage = lazy(() => import("./pages/mail/MailboxConnectionsPage"));
const MailAutomationRulesPage = lazy(() => import("./pages/mail/MailAutomationRulesPage"));
const AutoReplySettingsPage = lazy(() => import("./pages/mail/AutoReplySettingsPage"));
const CompanyMailDirectoryPage = lazy(() => import("./pages/mail/CompanyMailDirectoryPage"));
const MailboxActivityHealthPage = lazy(() => import("./pages/mail/MailboxActivityHealthPage"));
const TasksPage = lazy(() => import("./pages/tasks/TasksPage"));
const ProjectsPortfolioPage = lazy(() => import("./pages/projects/ProjectsPortfolioPage"));
const ProjectWorkspacePage = lazy(() => import("./pages/projects/ProjectWorkspacePage"));
const NotesPage = lazy(() => import("./pages/notes/NotesPage"));
const MeetingsPage = lazy(() => import("./pages/meetings/MeetingsPage"));
const PreJoinRoom = lazy(() => import("./pages/meetings/PreJoinRoom"));
const MeetingRoomRoute = lazy(() => import("./pages/meetings/MeetingRoomRoute"));
const MeetingSummaryPage = lazy(() => import("./pages/meetings/MeetingSummaryPage"));
const AttendancePage = lazy(() => import("./pages/attendance/AttendancePage"));
const TimesheetsPage = lazy(() => import("./pages/timesheets/TimesheetsPage"));
const CalendarPage = lazy(() => import("./pages/calendar/CalendarPage"));
const ReminderCenterPage = lazy(() => import("./pages/reminders/ReminderCenterPage"));
const AnnouncementsPage = lazy(() => import("./pages/announcements/AnnouncementsPage"));
const PollsSurveysPage = lazy(() => import("./pages/polls/PollsSurveysPage"));
const CreatePollPage = lazy(() => import("./pages/polls/CreatePollPage"));
const KnowledgeHomePage = lazy(() => import("./pages/knowledge/KnowledgeHomePage"));
const KnowledgeBrowserPage = lazy(() => import("./pages/knowledge/KnowledgeBrowserPage"));
const ArticleViewPage = lazy(() => import("./pages/knowledge/ArticleViewPage"));
const ArticleEditorPage = lazy(() => import("./pages/knowledge/ArticleEditorPage"));
const ReviewQueuePage = lazy(() => import("./pages/knowledge/ReviewQueuePage"));
const TicketsInboxPage = lazy(() => import("./pages/tickets/TicketsInboxPage"));
const CreateTicketPage = lazy(() => import("./pages/tickets/CreateTicketPage"));
const TicketDetailPage = lazy(() => import("./pages/tickets/TicketDetailPage"));
const TicketSettingsPage = lazy(() => import("./pages/tickets/TicketSettingsPage"));
const TicketReportsPage = lazy(() => import("./pages/tickets/TicketReportsPage"));
const MyExpensesPage = lazy(() => import("./pages/expenses/MyExpensesPage"));
const ExpenseClaimFormPage = lazy(() => import("./pages/expenses/ExpenseClaimFormPage"));
const ExpenseDetailPage = lazy(() => import("./pages/expenses/ExpenseDetailPage"));
const AllowanceSettingsPage = lazy(() => import("./pages/expenses/AllowanceSettingsPage"));
const ApprovalQueuePage = lazy(() => import("./pages/expenses/ApprovalQueuePage"));
const FinanceReviewPage = lazy(() => import("./pages/expenses/FinanceReviewPage"));
const ReimbursementStatusPage = lazy(() => import("./pages/expenses/ReimbursementStatusPage"));
const ExpenseReportsPage = lazy(() => import("./pages/expenses/ExpenseReportsPage"));
const DocumentCenterPage = lazy(() => import("./pages/documents/DocumentCenterPage"));
const DocumentDetailPage = lazy(() => import("./pages/documents/DocumentDetailPage"));
const ClassificationPoliciesPage = lazy(() => import("./pages/documents/ClassificationPoliciesPage"));
const AccessRequestsPage = lazy(() => import("./pages/documents/AccessRequestsPage"));
const SharedDocumentPage = lazy(() => import("./pages/documents/SharedDocumentPage"));
const SecureViewerPage = lazy(() => import("./pages/documents/SecureViewerPage"));
const WatermarkSettingsPage = lazy(() => import("./pages/documents/WatermarkSettingsPage"));
const DocumentApprovalsPage = lazy(() => import("./pages/documents/DocumentApprovalsPage"));
const RetentionGovernancePage = lazy(() => import("./pages/documents/RetentionGovernancePage"));
const DocumentAuditCenterPage = lazy(() => import("./pages/documents/DocumentAuditCenterPage"));
const DlpSecurityAlertsPage = lazy(() => import("./pages/documents/DlpSecurityAlertsPage"));
const DocumentReportsPage = lazy(() => import("./pages/documents/DocumentReportsPage"));
const WorkflowInboxPage = lazy(() => import("./pages/workflows/WorkflowInboxPage"));
const WorkflowDesignerPage = lazy(() => import("./pages/workflows/WorkflowDesignerPage"));
const WorkflowRequestDetailPage = lazy(() => import("./pages/workflows/WorkflowRequestDetailPage"));
const WorkflowTemplatesPage = lazy(() => import("./pages/workflows/WorkflowTemplatesPage"));
const WorkflowDelegationsPage = lazy(() => import("./pages/workflows/WorkflowDelegationsPage"));
const WorkflowReportsPage = lazy(() => import("./pages/workflows/WorkflowReportsPage"));
const PerformanceDashboardPage = lazy(() => import("./pages/performance/PerformanceDashboardPage"));
const GoalsOkrsPage = lazy(() => import("./pages/performance/GoalsOkrsPage"));
const KpiLibraryPage = lazy(() => import("./pages/performance/KpiLibraryPage"));
const ReviewCycleSetupPage = lazy(() => import("./pages/performance/ReviewCycleSetupPage"));
const SelfAssessmentPage = lazy(() => import("./pages/performance/SelfAssessmentPage"));
const ManagerReviewPage = lazy(() => import("./pages/performance/ManagerReviewPage"));
const PeerFeedbackPage = lazy(() => import("./pages/performance/PeerFeedbackPage"));
const SkillsProfilePage = lazy(() => import("./pages/performance/SkillsProfilePage"));
const DevelopmentPlanPage = lazy(() => import("./pages/performance/DevelopmentPlanPage"));
const PerformanceReportsPage = lazy(() => import("./pages/performance/PerformanceReportsPage"));
const AnalyticsDashboardPage = lazy(() => import("./pages/analytics/AnalyticsDashboardPage"));
const ScheduledReportsPage = lazy(() => import("./pages/analytics/ScheduledReportsPage"));
import ProtectedRoute from "./components/ProtectedRoute";
import { DashboardLayout } from "./components/Sidebar";
import NotFound from "./pages/NotFound";

const RouteLoadingFallback = () => (
    <div className="min-h-[50vh] w-full flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
    </div>
);

export default function AppRoutes() {
    return (
        <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
            <Route
                path="/"
                element={<Login />}
            />

            <Route
                path="/register"
                element={<Navigate to="/" replace />}
            />

            <Route
                path="/register-org"
                element={<Navigate to="/" replace />}
            />

            <Route
                path="/device-registration"
                element={<DeviceRegistration />}
            />

            <Route
                path="/pending-approval"
                element={<PendingApproval />}
            />

            <Route
                path="/org-pending"
                element={<Navigate to="/" replace />}
            />

            {/* Standalone Guest & Fullscreen Meeting Routes */}
            <Route
                path="/meetings/join/:roomCode"
                element={<PreJoinRoom />}
            />
            <Route
                path="/meetings/room/:roomCode"
                element={<MeetingRoomRoute />}
            />

            {/* Authenticated routes wrapped with ProtectedRoute and DashboardLayout */}
            <Route element={<ProtectedRoute />}>
                <Route element={<DashboardLayout />}>
                    <Route element={<ProtectedRoute disallowDeveloper />}>
                        <Route
                            path="/user/home"
                            element={<UserHome />}
                        />
                    
                    <Route element={<ProtectedRoute allowedModule="meetings" requiredMaster="meetings" requiredAction="read" />}>
                        <Route
                            path="/meetings"
                            element={<MeetingsPage />}
                        />
                        <Route
                            path="/meetings/history/:id"
                            element={<MeetingSummaryPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="tasks" requiredMaster="tasks" requiredAction="read" />}>
                        <Route
                            path="/tasks"
                            element={<TasksPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="tickets" requiredMaster="tickets" requiredAction="read" />}>
                        <Route path="/tickets" element={<TicketsInboxPage />} />
                        <Route path="/tickets/new" element={<CreateTicketPage />} />
                        <Route path="/tickets/settings" element={<TicketSettingsPage />} />
                        <Route path="/tickets/reports" element={<TicketReportsPage />} />
                        <Route path="/tickets/:id" element={<TicketDetailPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="chat" requiredMaster="chat" requiredAction="read" />}>
                        <Route
                            path="/chat"
                            element={<ChatPage />}
                        />
                    </Route>

                    {/* Business Email Management & Integrations (MAIL-01..MAIL-08) */}
                    <Route element={<ProtectedRoute allowedModule="mail" requiredMaster="mail" requiredAction="read" />}>
                        <Route path="/mail" element={<UnifiedMailboxPage />} />
                        <Route path="/mail/messages/:connectionId/:messageId" element={<MessageDetailPage />} />
                        <Route path="/mail/rules" element={<MailAutomationRulesPage />} />
                        <Route path="/mail/activity" element={<MailboxActivityHealthPage />} />
                    </Route>
                    <Route element={<ProtectedRoute allowedModule="mail" requiredMaster="mail" requiredAction="write" />}>
                        <Route path="/mail/compose" element={<ComposeEmailPage />} />
                    </Route>
                    <Route element={<ProtectedRoute allowedModule="mail" requiredMaster="mail_connections" requiredAction="read" />}>
                        <Route path="/mail/connections" element={<MailboxConnectionsPage />} />
                        <Route path="/mail/auto-reply" element={<AutoReplySettingsPage />} />
                    </Route>
                    <Route element={<ProtectedRoute allowedModule="mail" requiredMaster="mail_directory" requiredAction="read" />}>
                        <Route path="/mail/directory" element={<CompanyMailDirectoryPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="projects" requiredMaster="projects" requiredAction="read" />}>
                        <Route
                            path="/projects"
                            element={<ProjectsPortfolioPage />}
                        />
                        <Route
                            path="/projects/:id"
                            element={<ProjectWorkspacePage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="notes" requiredMaster="notes" requiredAction="read" />}>
                        <Route
                            path="/notes"
                            element={<NotesPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="knowledge_base" requiredMaster="knowledge_base" requiredAction="read" />}>
                        <Route path="/knowledge" element={<KnowledgeHomePage />} />
                        <Route path="/knowledge/browse" element={<KnowledgeBrowserPage />} />
                        <Route path="/knowledge/categories/:slug" element={<KnowledgeBrowserPage />} />
                        <Route path="/knowledge/articles/:id" element={<ArticleViewPage />} />
                        <Route path="/knowledge/editor" element={<ArticleEditorPage />} />
                        <Route path="/knowledge/editor/:id" element={<ArticleEditorPage />} />
                        <Route path="/knowledge/reviews" element={<ReviewQueuePage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="documents" requiredMaster="documents" requiredAction="read" />}>
                        <Route path="/documents" element={<DocumentCenterPage />} />
                        <Route path="/documents/access-requests" element={<AccessRequestsPage />} />
                        <Route path="/documents/approvals" element={<DocumentApprovalsPage />} />
                        <Route path="/documents/governance/retention" element={<RetentionGovernancePage />} />
                        <Route path="/documents/settings/classifications" element={<ClassificationPoliciesPage />} />
                        <Route path="/documents/settings/watermark" element={<WatermarkSettingsPage />} />
                        <Route path="/documents/shared/:token" element={<SharedDocumentPage />} />
                        <Route path="/documents/:id/view" element={<SecureViewerPage />} />
                        <Route path="/documents/:id" element={<DocumentDetailPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="documents" requiredMaster="document_audit" requiredAction="read" />}>
                        <Route path="/documents/audit" element={<DocumentAuditCenterPage />} />
                        <Route path="/documents/security/dlp" element={<DlpSecurityAlertsPage />} />
                        <Route path="/documents/reports" element={<DocumentReportsPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="attendance" requiredMaster="attendance" requiredAction="read" />}>
                        <Route
                            path="/attendance"
                            element={<AttendancePage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="timesheets" requiredMaster="timesheets" requiredAction="read" />}>
                        <Route
                            path="/timesheets"
                            element={<TimesheetsPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="expenses" requiredMaster="expenses" requiredAction="read" />}>
                        <Route path="/expenses" element={<MyExpensesPage />} />
                        <Route path="/expenses/reimbursements" element={<ReimbursementStatusPage />} />
                        <Route path="/expenses/:id" element={<ExpenseDetailPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="expenses" requiredMaster="expenses" requiredAction="write" />}>
                        <Route path="/expenses/new" element={<ExpenseClaimFormPage />} />
                        <Route path="/expenses/:id/edit" element={<ExpenseClaimFormPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="expenses" requiredMaster="expense_approvals" requiredAction="read" />}>
                        <Route path="/expenses/approvals" element={<ApprovalQueuePage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="expenses" requiredMaster="expense_finance" requiredAction="read" />}>
                        <Route path="/expenses/finance" element={<FinanceReviewPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="expenses" requiredMaster="expense_settings" requiredAction="read" />}>
                        <Route path="/expenses/settings" element={<AllowanceSettingsPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="expenses" requiredMasters={["expense_reports", "expense_finance"]} requiredAction="read" />}>
                        <Route path="/expenses/reports" element={<ExpenseReportsPage />} />
                    </Route>

                    {/* Employee Performance Management (PERF-01 to PERF-10) */}
                    <Route element={<ProtectedRoute allowedModule="performance" requiredMaster="performance" requiredAction="read" />}>
                        <Route path="/performance" element={<PerformanceDashboardPage />} />
                        <Route path="/performance/goals" element={<GoalsOkrsPage />} />
                        <Route path="/performance/kpis" element={<KpiLibraryPage />} />
                        <Route path="/performance/self-assessment" element={<SelfAssessmentPage />} />
                        <Route path="/performance/self-assessment/:reviewId" element={<SelfAssessmentPage />} />
                        <Route path="/performance/feedback" element={<PeerFeedbackPage />} />
                        <Route path="/performance/skills" element={<SkillsProfilePage />} />
                        <Route path="/performance/skills/:userId" element={<SkillsProfilePage />} />
                        <Route path="/performance/development-plan" element={<DevelopmentPlanPage />} />
                        <Route path="/performance/development-plan/:userId" element={<DevelopmentPlanPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="performance" requiredMaster="performance_reviews" requiredAction="read" />}>
                        <Route path="/performance/manager-review" element={<ManagerReviewPage />} />
                        <Route path="/performance/manager-review/:reviewId" element={<ManagerReviewPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="performance" requiredMaster="performance_admin" requiredAction="read" />}>
                        <Route path="/performance/cycles" element={<ReviewCycleSetupPage />} />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="performance" requiredMaster="performance_reports" requiredAction="read" />}>
                        <Route path="/performance/reports" element={<PerformanceReportsPage />} />
                    </Route>

                    {/* Reporting & Analytics (Dedicated Screen Per Report) */}
                    <Route element={<ProtectedRoute allowedModule="analytics" requiredMaster="analytics_reports" requiredAction="read" />}>
                        <Route path="/analytics" element={<AnalyticsDashboardPage key="work-alias" dashboardKey="work" />} />
                        <Route path="/reports/work" element={<AnalyticsDashboardPage key="work" dashboardKey="work" />} />

                        <Route element={<ProtectedRoute allowedModule="projects" requiredMaster="projects" requiredAction="read" />}>
                            <Route path="/reports/projects" element={<AnalyticsDashboardPage key="projects" dashboardKey="projects" />} />
                        </Route>
                        <Route element={<ProtectedRoute allowedModule="tasks" requiredMaster="tasks" requiredAction="read" />}>
                            <Route path="/reports/tasks" element={<AnalyticsDashboardPage key="tasks" dashboardKey="tasks" />} />
                        </Route>
                        <Route element={<ProtectedRoute allowedModule="tickets" requiredMaster="tickets" requiredAction="read" />}>
                            <Route path="/reports/tickets" element={<AnalyticsDashboardPage key="tickets" dashboardKey="tickets" />} />
                        </Route>
                        <Route element={<ProtectedRoute allowedModule="documents" requiredMasters={["documents", "document_audit"]} requiredAction="read" />}>
                            <Route path="/reports/documents" element={<AnalyticsDashboardPage key="documents" dashboardKey="documents" />} />
                        </Route>
                        <Route element={<ProtectedRoute requiredMasters={["attendance", "timesheets"]} requiredAction="read" />}>
                            <Route path="/reports/time" element={<AnalyticsDashboardPage key="time" dashboardKey="time" />} />
                        </Route>
                        <Route element={<ProtectedRoute allowedModule="expenses" requiredMasters={["expenses", "expense_reports", "expense_finance", "expense_approvals"]} requiredAction="read" />}>
                            <Route path="/reports/expenses" element={<AnalyticsDashboardPage key="expenses" dashboardKey="expenses" />} />
                        </Route>
                        <Route element={<ProtectedRoute allowedModule="performance" requiredMasters={["performance", "performance_reports", "performance_reviews", "performance_admin"]} requiredAction="read" />}>
                            <Route path="/reports/performance" element={<AnalyticsDashboardPage key="performance" dashboardKey="performance" />} />
                        </Route>
                    </Route>
                    <Route element={<ProtectedRoute allowedModule="analytics" requiredMaster="scheduled_reports" requiredAction="read" />}>
                        <Route path="/reports/schedules" element={<ScheduledReportsPage />} />
                        <Route path="/analytics/schedules" element={<ScheduledReportsPage />} />
                    </Route>

                    {/* Workflow & Approval Management (WF-01 to WF-06) */}
                    <Route element={<ProtectedRoute allowedModule="workflows" requiredMaster="workflows" requiredAction="read" />}>
                        <Route path="/workflows/inbox" element={<WorkflowInboxPage />} />
                        <Route path="/workflows/requests/:id" element={<WorkflowRequestDetailPage />} />
                        <Route path="/workflows/delegations" element={<WorkflowDelegationsPage />} />

                        <Route element={<ProtectedRoute allowedRole="admin" />}>
                            <Route path="/workflows/templates" element={<WorkflowTemplatesPage />} />
                            <Route path="/workflows/designer" element={<WorkflowDesignerPage />} />
                            <Route path="/workflows/designer/:id" element={<WorkflowDesignerPage />} />
                            <Route path="/workflows/reports" element={<WorkflowReportsPage />} />
                        </Route>
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="calendar" requiredMaster="calendar" requiredAction="read" />}>
                        <Route
                            path="/calendar"
                            element={<CalendarPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="reminders" requiredMaster="reminders" requiredAction="read" />}>
                        <Route
                            path="/reminders"
                            element={<ReminderCenterPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="announcements" requiredMaster="announcements" requiredAction="read" />}>
                        <Route
                            path="/announcements"
                            element={<AnnouncementsPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedModule="polls" requiredMaster="polls" requiredAction="read" />}>
                        <Route
                            path="/polls"
                            element={<PollsSurveysPage />}
                        />

                        <Route
                            path="/polls/create"
                            element={<CreatePollPage />}
                        />

                        <Route
                            path="/polls/edit/:id"
                            element={<CreatePollPage />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMasters={["user_master", "device_approval"]} requiredAction="read" />}>
                        <Route
                            path="/admin/dashboard"
                            element={<AdminDashboard />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="organization_master" requiredAction="read" />}>
                        <Route
                            path="/admin/organization"
                            element={<OrganizationMaster />}
                        />
                    </Route>
                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="company_master" requiredAction="read" />}>
                        <Route
                            path="/admin/companies"
                            element={<CompanyMaster />}
                        />
                    </Route>
                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="department_master" requiredAction="read" />}>
                        <Route
                            path="/admin/departments"
                            element={<DepartmentMaster />}
                        />
                    </Route>
                    <Route element={<ProtectedRoute allowedRole="admin" allowedModule="chat" requiredMaster="chat_settings_master" requiredAction="read" />}>
                        <Route
                            path="/admin/chat-settings"
                            element={<ChatSettingsMaster />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="activity_report" requiredAction="read" />}>
                        <Route
                            path="/admin/report"
                            element={<ActivityReport />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="user_master" requiredAction="write" />}>
                        <Route
                            path="/admin/users/create"
                            element={<CreateUser />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="user_master" requiredAction="update" />}>
                        <Route
                            path="/admin/users/:id/edit"
                            element={<CreateUser />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="user_type" requiredAction="read" />}>
                        <Route
                            path="/admin/user-types"
                            element={<UserGroupMaster />}
                        />
                    </Route>

                    <Route element={<ProtectedRoute allowedRole="admin" requiredMaster="user_type" requiredAction="write" />}>
                        <Route
                            path="/admin/user-types/create"
                            element={<CreateUserType />}
                        />
                    </Route>
                    </Route>

                    <Route
                        path="/profile"
                        element={<Profile />}
                    />

                    {/* Developer / Super Admin Console */}
                    <Route element={<ProtectedRoute allowedRole={["super_admin", "super admin", "developer"]} />}>
                        <Route
                            path="/developer"
                            element={<DeveloperPanel />}
                        />
                        <Route
                            path="/admin/developer"
                            element={<DeveloperPanel />}
                        />
                    </Route>
                </Route>
            </Route>

            {/* Fallback 404 Route */}
            <Route
                path="*"
                element={<NotFound />}
            />
        </Routes>
        </Suspense>
    );
}
