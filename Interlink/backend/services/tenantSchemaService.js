const db = require("../config/db.js");

const { initCompanyModel } = require("../models/companyModel.js");
const { createDepartmentTables } = require("../models/departmentModel.js");
const { initUserModel } = require("../models/userModel.js");
const { createUserTypesTable, createUserTypePermissionsTable } = require("../models/userTypeModel.js");
const { createAuditLogsTable } = require("../models/auditLogModel.js");
const { createUserDevicesTable } = require("../models/deviceModel.js");
const { createTaskTables } = require("../models/taskModel.js");
const { createProjectTables } = require("../models/projectModel.js");
const { createChatTables } = require("../models/chatModel.js");
const { createNoteTables } = require("../models/noteModel.js");
const { createMeetingTables } = require("../models/meetingModel.js");
const { initAttendanceTables } = require("../models/attendanceModel.js");
const { initTimesheetTables } = require("../models/timesheetModel.js");
const { initCalendarTables } = require("../models/calendarModel.js");
const { initReminderTables } = require("../models/reminderModel.js");
const { initAnnouncementTables } = require("../models/announcementModel.js");
const { initPollTables } = require("../models/pollModel.js");
const { initNotificationTables } = require("../models/notificationModel.js");
const { initKnowledgeBaseTables } = require("../models/knowledgeBaseModel.js");
const { initTicketTables } = require("../models/ticketModel.js");
const { initExpenseTables } = require("../models/expenseModel.js");
const { initDocumentTables } = require("../models/documentModel.js");
const { initDocGovernanceTables } = require("../models/docGovernanceModel.js");
const { initDocLifecycleTables } = require("../models/docLifecycleModel.js");
const { initDocAuditDlpTables } = require("../models/docAuditDlpModel.js");
const { initWorkflowTables } = require("../models/workflowModel.js");
const { initPerformanceTables } = require("../models/performanceModel.js");
const { initAnalyticsTables } = require("../models/analyticsModel.js");
const { initDashboardTables } = require("../models/dashboardModel.js");
const { initMailTables } = require("../models/mailModel.js");

const CURRENT_SCHEMA_VERSION = "2026.12.16.1";

async function initTenantSchema() {
    await db.execute("SET FOREIGN_KEY_CHECKS = 0");
    try {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS _migrations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(150) NOT NULL UNIQUE,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        // 1. Core Users table - MUST BE INITIALIZED FIRST so foreign keys resolve
        await initUserModel();

        // 2. Base Organization & Companies tables
        await initCompanyModel();

        // 3. User Types & Permissions
        await createUserTypesTable();
        await createUserTypePermissionsTable();

        // 4. Departments & User-Departments Junction
        await createDepartmentTables();

        // 5. System Devices & Audit Logging
        await createAuditLogsTable();
        await createUserDevicesTable();

        // 6. Collaboration & Workspaces
        await createProjectTables();
        await createTaskTables();
        await createChatTables();
        await createNoteTables();
        await createMeetingTables();

        // 7. Operations & HR
        await initAttendanceTables();
        await initTimesheetTables();
        await initCalendarTables();
        await initReminderTables();
        await initAnnouncementTables();
        await initPollTables();
        await initNotificationTables();
        await initKnowledgeBaseTables();
        await initTicketTables();
        await initExpenseTables();
        await initDocumentTables();
        await initDocGovernanceTables();
        await initDocLifecycleTables();
        await initDocAuditDlpTables();
        await initWorkflowTables();
        await initPerformanceTables();
        await initAnalyticsTables();
        await initDashboardTables();
        await initMailTables();

        // Second pass for models that add cross-table columns (e.g. companyModel -> projects/tasks/audit_logs, projectModel -> tasks)
        await initCompanyModel();
        await createProjectTables();
        await createTaskTables();
        await initAnnouncementTables();
    } finally {
        try {
            await db.execute("SET FOREIGN_KEY_CHECKS = 1");
        } catch (_) {}
    }
}

module.exports = {
    initTenantSchema,
    CURRENT_SCHEMA_VERSION
};
