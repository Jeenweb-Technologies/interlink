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

const CURRENT_SCHEMA_VERSION = "2026.12.16.2";

const REQUIRED_CORE_TABLES = [
    "_migrations",
    "users",
    "organizations",
    "companies",
    "user_companies",
    "user_types",
    "user_type_permissions",
    "departments",
    "audit_logs",
    "user_devices",
    "projects",
    "tasks",
    "chat_conversations",
    "chat_messages",
    "notes",
    "meetings",
    "work_schedules",
    "timesheets",
    "calendars",
    "reminders",
    "announcements",
    "polls",
    "notifications",
    "kb_categories",
    "tickets",
    "expense_claims",
    "documents",
    "document_permissions",
    "doc_comments",
    "doc_audit_logs",
    "workflow_definitions",
    "workflow_instances",
    "perf_policies",
    "report_export_logs",
    "user_dashboard_preferences",
    "mail_connections"
];

async function verifyTenantSchemaIntegrity() {
    const [tableRows] = await db.execute(
        `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()`
    );
    const present = new Set(tableRows.map((r) => String(r.TABLE_NAME || "").toLowerCase()));
    const missingTables = REQUIRED_CORE_TABLES.filter((t) => !present.has(t));
    if (missingTables.length > 0) {
        throw new Error(`Schema verification failed. Missing core tables: ${missingTables.join(", ")}`);
    }

    const [taskCols] = await db.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tasks'
           AND COLUMN_NAME IN ('company_id', 'phase_id', 'milestone_id', 'baseline_start_date', 'baseline_due_date')`
    );
    if (taskCols.length < 5) {
        await db.execute("ALTER TABLE tasks ADD COLUMN IF NOT EXISTS company_id INT NOT NULL DEFAULT 1").catch(() => {});
        await db.execute("ALTER TABLE tasks ADD COLUMN IF NOT EXISTS phase_id INT NULL").catch(() => {});
        await db.execute("ALTER TABLE tasks ADD COLUMN IF NOT EXISTS milestone_id INT NULL").catch(() => {});
        await db.execute("ALTER TABLE tasks ADD COLUMN IF NOT EXISTS baseline_start_date DATE NULL").catch(() => {});
        await db.execute("ALTER TABLE tasks ADD COLUMN IF NOT EXISTS baseline_due_date DATE NULL").catch(() => {});
    }

    return {
        tableCount: present.size,
        verified: true
    };
}

async function initTenantSchema({ onProgress = null, parallel = false } = {}) {
    await db.execute("SET FOREIGN_KEY_CHECKS = 0");

    const coreSteps = [
        { label: "Users & Authentication", fn: initUserModel },
        { label: "Organizations & Companies", fn: initCompanyModel },
        { label: "User Types", fn: createUserTypesTable },
        { label: "Role Permissions", fn: createUserTypePermissionsTable },
        { label: "Departments", fn: createDepartmentTables }
    ];

    const parallelBatches = [
        [
            { label: "Audit Logs", fn: createAuditLogsTable },
            { label: "Device Auth", fn: createUserDevicesTable },
            { label: "Projects", fn: createProjectTables },
            { label: "Chat & Channels", fn: createChatTables },
            { label: "Notes", fn: createNoteTables }
        ],
        [
            { label: "Tasks", fn: createTaskTables },
            { label: "Meetings & Whiteboard", fn: createMeetingTables },
            { label: "Attendance", fn: initAttendanceTables },
            { label: "Timesheets", fn: initTimesheetTables },
            { label: "Calendar", fn: initCalendarTables }
        ],
        [
            { label: "Reminders", fn: initReminderTables },
            { label: "Announcements", fn: initAnnouncementTables },
            { label: "Polls & Surveys", fn: initPollTables },
            { label: "Notifications", fn: initNotificationTables },
            { label: "Knowledge Base", fn: initKnowledgeBaseTables }
        ],
        [
            { label: "Helpdesk Tickets", fn: initTicketTables },
            { label: "Expenses", fn: initExpenseTables },
            { label: "Documents Core", fn: initDocumentTables },
            { label: "Workflows", fn: initWorkflowTables },
            { label: "Performance & OKRs", fn: initPerformanceTables }
        ],
        [
            { label: "Document Governance", fn: initDocGovernanceTables },
            { label: "Document Lifecycle", fn: initDocLifecycleTables },
            { label: "Document Audit & DLP", fn: initDocAuditDlpTables },
            { label: "Analytics", fn: initAnalyticsTables },
            { label: "Dashboard Preferences", fn: initDashboardTables },
            { label: "Unified Mail", fn: initMailTables }
        ]
    ];

    const totalModules =
        coreSteps.length +
        parallelBatches.reduce((sum, b) => sum + b.length, 0) +
        1; // +1 for verification pass

    let completed = 0;
    const emitProgress = (label) => {
        completed += 1;
        if (typeof onProgress === "function") {
            const pct = Math.min(99, Math.round((completed / totalModules) * 100));
            onProgress({ completed, total: totalModules, percent: pct, label });
        }
    };

    try {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS _migrations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(150) NOT NULL UNIQUE,
                applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        // 1. Sequential foundation tables
        for (const step of coreSteps) {
            await step.fn();
            emitProgress(step.label);
        }

        // 2. Module batches (parallel when provisioning over remote TCP, sequential on shared boot)
        for (const batch of parallelBatches) {
            if (parallel) {
                await Promise.all(
                    batch.map(async (step) => {
                        await step.fn();
                        emitProgress(step.label);
                    })
                );
            } else {
                for (const step of batch) {
                    await step.fn();
                    emitProgress(step.label);
                }
            }
        }
        

        // 3. Cross-table consistency & verification pass
        await initCompanyModel();
        await createTaskTables();
        await initAnnouncementTables();
        const verification = await verifyTenantSchemaIntegrity();
        emitProgress(`Verified ${verification.tableCount} tables`);
        return verification;
    } finally {
        try {
            await db.execute("SET FOREIGN_KEY_CHECKS = 1");
        } catch (_) {}
    }
}

module.exports = {
    initTenantSchema,
    verifyTenantSchemaIntegrity,
    CURRENT_SCHEMA_VERSION
};
