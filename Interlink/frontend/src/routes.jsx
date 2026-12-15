import { Routes, Route, Navigate } from "react-router-dom";

import Login from "./pages/Login";
import DeviceRegistration from "./pages/DeviceRegistration";
import PendingApproval from "./pages/PendingApproval";
import DeveloperPanel from "./pages/admin/DeveloperPanel";

import UserHome from "./pages/user/UserHome";
import AdminDashboard from "./pages/admin/AdminDashboard";
import UserGroupMaster from "./pages/admin/user/UserGroupMaster";
import CreateUser from "./pages/admin/user/CreateUser";
import CreateUserType from "./pages/admin/user/CreateUserType";
import ActivityReport from "./pages/admin/ActivityReport";
import Profile from "./pages/Profile";
import CompanyMaster from "./pages/admin/CompanyMaster";
import OrganizationMaster from "./pages/admin/OrganizationMaster";
import DepartmentMaster from "./pages/admin/DepartmentMaster";
import ChatSettingsMaster from "./pages/admin/ChatSettingsMaster";
import ChatPage from "./pages/chat/ChatPage";
import UnifiedMailboxPage from "./pages/mail/UnifiedMailboxPage";
import ComposeEmailPage from "./pages/mail/ComposeEmailPage";
import MessageDetailPage from "./pages/mail/MessageDetailPage";
import MailboxConnectionsPage from "./pages/mail/MailboxConnectionsPage";
import MailAutomationRulesPage from "./pages/mail/MailAutomationRulesPage";
import AutoReplySettingsPage from "./pages/mail/AutoReplySettingsPage";
import CompanyMailDirectoryPage from "./pages/mail/CompanyMailDirectoryPage";
import MailboxActivityHealthPage from "./pages/mail/MailboxActivityHealthPage";
import TasksPage from "./pages/tasks/TasksPage";
import ProjectsPortfolioPage from "./pages/projects/ProjectsPortfolioPage";
import ProjectWorkspacePage from "./pages/projects/ProjectWorkspacePage";
import NotesPage from "./pages/notes/NotesPage";
import MeetingsPage from "./pages/meetings/MeetingsPage";
import PreJoinRoom from "./pages/meetings/PreJoinRoom";
import MeetingRoomRoute from "./pages/meetings/MeetingRoomRoute";
import MeetingSummaryPage from "./pages/meetings/MeetingSummaryPage";
import AttendancePage from "./pages/attendance/AttendancePage";
import TimesheetsPage from "./pages/timesheets/TimesheetsPage";
import CalendarPage from "./pages/calendar/CalendarPage";
import ReminderCenterPage from "./pages/reminders/ReminderCenterPage";
import AnnouncementsPage from "./pages/announcements/AnnouncementsPage";
import PollsSurveysPage from "./pages/polls/PollsSurveysPage";
import CreatePollPage from "./pages/polls/CreatePollPage";
import KnowledgeHomePage from "./pages/knowledge/KnowledgeHomePage";
import KnowledgeBrowserPage from "./pages/knowledge/KnowledgeBrowserPage";
import ArticleViewPage from "./pages/knowledge/ArticleViewPage";
import ArticleEditorPage from "./pages/knowledge/ArticleEditorPage";
import ReviewQueuePage from "./pages/knowledge/ReviewQueuePage";
import TicketsInboxPage from "./pages/tickets/TicketsInboxPage";
import CreateTicketPage from "./pages/tickets/CreateTicketPage";
import TicketDetailPage from "./pages/tickets/TicketDetailPage";
import TicketSettingsPage from "./pages/tickets/TicketSettingsPage";
import TicketReportsPage from "./pages/tickets/TicketReportsPage";
import MyExpensesPage from "./pages/expenses/MyExpensesPage";
import ExpenseClaimFormPage from "./pages/expenses/ExpenseClaimFormPage";
import ExpenseDetailPage from "./pages/expenses/ExpenseDetailPage";
import AllowanceSettingsPage from "./pages/expenses/AllowanceSettingsPage";
import ApprovalQueuePage from "./pages/expenses/ApprovalQueuePage";
import FinanceReviewPage from "./pages/expenses/FinanceReviewPage";
import ReimbursementStatusPage from "./pages/expenses/ReimbursementStatusPage";
import ExpenseReportsPage from "./pages/expenses/ExpenseReportsPage";
import DocumentCenterPage from "./pages/documents/DocumentCenterPage";
import DocumentDetailPage from "./pages/documents/DocumentDetailPage";
import ClassificationPoliciesPage from "./pages/documents/ClassificationPoliciesPage";
import AccessRequestsPage from "./pages/documents/AccessRequestsPage";
import SharedDocumentPage from "./pages/documents/SharedDocumentPage";
import SecureViewerPage from "./pages/documents/SecureViewerPage";
import WatermarkSettingsPage from "./pages/documents/WatermarkSettingsPage";
import DocumentApprovalsPage from "./pages/documents/DocumentApprovalsPage";
import RetentionGovernancePage from "./pages/documents/RetentionGovernancePage";
import DocumentAuditCenterPage from "./pages/documents/DocumentAuditCenterPage";
import DlpSecurityAlertsPage from "./pages/documents/DlpSecurityAlertsPage";
import DocumentReportsPage from "./pages/documents/DocumentReportsPage";
import WorkflowInboxPage from "./pages/workflows/WorkflowInboxPage";
import WorkflowDesignerPage from "./pages/workflows/WorkflowDesignerPage";
import WorkflowRequestDetailPage from "./pages/workflows/WorkflowRequestDetailPage";
import WorkflowTemplatesPage from "./pages/workflows/WorkflowTemplatesPage";
import WorkflowDelegationsPage from "./pages/workflows/WorkflowDelegationsPage";
import WorkflowReportsPage from "./pages/workflows/WorkflowReportsPage";
import PerformanceDashboardPage from "./pages/performance/PerformanceDashboardPage";
import GoalsOkrsPage from "./pages/performance/GoalsOkrsPage";
import KpiLibraryPage from "./pages/performance/KpiLibraryPage";
import ReviewCycleSetupPage from "./pages/performance/ReviewCycleSetupPage";
import SelfAssessmentPage from "./pages/performance/SelfAssessmentPage";
import ManagerReviewPage from "./pages/performance/ManagerReviewPage";
import PeerFeedbackPage from "./pages/performance/PeerFeedbackPage";
import SkillsProfilePage from "./pages/performance/SkillsProfilePage";
import DevelopmentPlanPage from "./pages/performance/DevelopmentPlanPage";
import PerformanceReportsPage from "./pages/performance/PerformanceReportsPage";
import AnalyticsDashboardPage from "./pages/analytics/AnalyticsDashboardPage";
import ScheduledReportsPage from "./pages/analytics/ScheduledReportsPage";
import ProtectedRoute from "./components/ProtectedRoute";
import { DashboardLayout } from "./components/Sidebar";
import NotFound from "./pages/NotFound";

export default function AppRoutes() {
    return (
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
    );
}
