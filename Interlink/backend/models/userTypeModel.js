const db = require('../config/db.js');

// ─── Masters list (must match frontend) ─────────────────────────────────────
const MASTERS = [
    // Organization & System Masters
    { key: 'organization_master', label: 'Organization Master' },
    { key: 'company_master', label: 'Company Master' },
    { key: 'department_master', label: 'Department Master' },
    { key: 'chat_settings_master', label: 'Chat Settings Master' },

    // User & Access Management
    { key: 'user_type', label: 'User Type Master' },
    { key: 'user_master', label: 'User Master' },
    { key: 'device_approval', label: 'Device Approval' },
    { key: 'activity_report', label: 'Activity Report' },

    // Workspace & Collaboration
    { key: 'projects', label: 'Projects & Portfolio' },
    { key: 'tasks', label: 'Task Management' },
    { key: 'tickets', label: 'Support Tickets' },
    { key: 'notes', label: 'Notes & Scratchpad' },
    { key: 'chat', label: 'Chat & Communication' },
    { key: 'meetings', label: 'Meetings & Whiteboard' },
    { key: 'mail', label: 'Business Email & Unified Mailbox' },
    { key: 'mail_connections', label: 'Mailbox Connections & Auto-Reply' },
    { key: 'mail_rules', label: 'Email CC/BCC & Automation Rules' },
    { key: 'mail_directory', label: 'Company Mail Directory' },
    { key: 'mail_audit', label: 'Mailbox Activity, Sync Health & Policy' },
    { key: 'knowledge_base', label: 'Knowledge Base Center' },
    { key: 'documents', label: 'Enterprise Documents' },
    { key: 'document_policies', label: 'Document Classification & Policies' },
    { key: 'document_approvals', label: 'Document Approvals' },
    { key: 'document_retention', label: 'Document Retention & Legal Hold' },
    { key: 'document_audit', label: 'Document Audit, DLP & Reports' },

    // Operations & HR
    { key: 'attendance', label: 'Attendance & Shifts' },
    { key: 'timesheets', label: 'Timesheets' },
    { key: 'performance', label: 'Performance & Goals' },
    { key: 'performance_reviews', label: 'Performance Manager Reviews' },
    { key: 'performance_admin', label: 'Performance Cycles, KPIs & Policies' },
    { key: 'performance_reports', label: 'Performance Reports' },

    // Finance & Expenses
    { key: 'expenses', label: 'Expenses & Claims' },
    { key: 'expense_approvals', label: 'Expense Approvals' },
    { key: 'expense_finance', label: 'Expense Finance & Payouts' },
    { key: 'expense_settings', label: 'Allowance & Expense Settings' },
    { key: 'expense_reports', label: 'Expense Reports' },

    // Engagement & Scheduling
    { key: 'calendar', label: 'Calendar & Schedule' },
    { key: 'reminders', label: 'Reminder Center' },
    { key: 'announcements', label: 'Announcements' },
    { key: 'polls', label: 'Polls & Surveys' },
    { key: 'workflows', label: 'Workflows & Approvals' },

    // Reporting & Analytics
    { key: 'analytics_reports', label: 'Reporting & Analytics Dashboards' },
    { key: 'scheduled_reports', label: 'Scheduled Reports & Delivery' },
];

// ─── Table creation ──────────────────────────────────────────────────────────
const createUserTypesTable = async () => {

    const query = `
        CREATE TABLE IF NOT EXISTS user_types (
            id INT AUTO_INCREMENT PRIMARY KEY,
            type_name VARCHAR(100) NOT NULL UNIQUE,
            added_by INT NOT NULL,
            device_id VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
    `;

    await db.execute(query);
    console.log("User types table ready");
};

const createUserTypePermissionsTable = async () => {
    const query = `
        CREATE TABLE IF NOT EXISTS user_type_permissions (
            id           INT AUTO_INCREMENT PRIMARY KEY,
            user_type_id INT NOT NULL,
            master_name  VARCHAR(100) NOT NULL,
            can_read     TINYINT(1) DEFAULT 0,
            can_write    TINYINT(1) DEFAULT 0,
            can_update   TINYINT(1) DEFAULT 0,
            can_delete   TINYINT(1) DEFAULT 0,
            UNIQUE KEY uq_ut_master (user_type_id, master_name),
            FOREIGN KEY (user_type_id) REFERENCES user_types(id) ON DELETE CASCADE
        )
    `;
    await db.execute(query);
    console.log("User type permissions table ready");

    // Migrate existing operator permissions to worker_employee safely
    try {
        await db.execute("UPDATE IGNORE user_type_permissions SET master_name = 'worker_employee' WHERE master_name = 'operator'");
        await db.execute("DELETE FROM user_type_permissions WHERE master_name = 'operator'");

        await db.execute("UPDATE IGNORE user_type_permissions SET master_name = 'worker_employee_type' WHERE master_name = 'operator_type'");
        await db.execute("DELETE FROM user_type_permissions WHERE master_name = 'operator_type'");
        
        console.log("✅ Permission keys migrated to worker_employee and worker_employee_type.");
    } catch (err) {
        console.error("Migration of user permissions failed:", err.message);
    }

    // Seed default workspace modules for existing user types if not set
    try {
        const [existingTypes] = await db.execute("SELECT id FROM user_types");
        const defaultWorkspaceMasters = [
            'projects', 'tasks', 'notes', 'chat', 'meetings', 'attendance', 'timesheets',
            'calendar', 'reminders', 'announcements', 'polls', 'workflows'
        ];
        for (const ut of existingTypes) {
            for (const mKey of defaultWorkspaceMasters) {
                await db.execute(
                    `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                     VALUES (?, ?, 1, 1, 1, 1)`,
                    [ut.id, mKey]
                );
            }
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'knowledge_base', 1, 1, 0, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'tickets', 1, 1, 0, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'expenses', 1, 1, 1, 1)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'documents', 1, 1, 1, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'performance', 1, 1, 1, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'analytics_reports', 1, 0, 0, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'mail', 1, 1, 1, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'mail_connections', 1, 1, 1, 0)`,
                [ut.id]
            );
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'mail_directory', 1, 0, 0, 0)`,
                [ut.id]
            );
        }
    } catch (seedErr) {
        // Table may be empty or newly created, ignore
    }
};

// ─── Permissions helpers ─────────────────────────────────────────────────────

/**
 * permissions = [{ masterName, canRead, canWrite, canUpdate, canDelete }, ...]
 */
const upsertPermissions = async (userTypeId, permissions) => {
    if (!permissions || permissions.length === 0) return;

    for (const p of permissions) {
        const query = `
            INSERT INTO user_type_permissions
                (user_type_id, master_name, can_read, can_write, can_update, can_delete)
            VALUES (?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                can_read   = VALUES(can_read),
                can_write  = VALUES(can_write),
                can_update = VALUES(can_update),
                can_delete = VALUES(can_delete)
        `;
        await db.execute(query, [
            userTypeId,
            p.masterName,
            p.canRead ? 1 : 0,
            p.canWrite ? 1 : 0,
            p.canUpdate ? 1 : 0,
            p.canDelete ? 1 : 0,
        ]);
    }
};

const getPermissionsByUserTypeId = async (userTypeId) => {
    const [rows] = await db.execute(
        `SELECT master_name, can_read, can_write, can_update, can_delete
         FROM user_type_permissions
         WHERE user_type_id = ?`,
        [userTypeId]
    );
    return rows;
};

// ─── User Type CRUD ──────────────────────────────────────────────────────────

const createUserType = async (typeName, addedBy, deviceId, permissions) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [result] = await conn.execute(
            `INSERT INTO user_types (type_name, added_by, device_id) VALUES (?, ?, ?)`,
            [typeName, addedBy, deviceId]
        );

        const newId = result.insertId;

        if (permissions && permissions.length > 0) {
            for (const p of permissions) {
                await conn.execute(
                    `INSERT INTO user_type_permissions
                        (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                     VALUES (?, ?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE
                        can_read   = VALUES(can_read),
                        can_write  = VALUES(can_write),
                        can_update = VALUES(can_update),
                        can_delete = VALUES(can_delete)`,
                    [newId, p.masterName, p.canRead ? 1 : 0, p.canWrite ? 1 : 0, p.canUpdate ? 1 : 0, p.canDelete ? 1 : 0]
                );
            }
        }

        await conn.commit();
        return result;
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

const getAllUserTypes = async () => {

    const query = `
        SELECT
            ut.id,
            ut.type_name,
            COALESCE(u.name, 'Unknown') AS added_by_name,
            ut.device_id,
            ut.created_at
        FROM user_types ut
        LEFT JOIN users u ON ut.added_by = u.id
        ORDER BY ut.created_at DESC
    `;

    const [results] = await db.execute(query);

    // Fetch permissions for each user type
    for (const row of results) {
        const perms = await getPermissionsByUserTypeId(row.id);
        row.permissions = perms.map(p => ({
            masterName: p.master_name,
            canRead: !!p.can_read,
            canWrite: !!p.can_write,
            canUpdate: !!p.can_update,
            canDelete: !!p.can_delete,
        }));
    }

    return results;
};

const updateUserType = async (id, typeName, permissions) => {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        await conn.execute(
            `UPDATE user_types SET type_name = ? WHERE id = ?`,
            [typeName, id]
        );

        if (permissions && permissions.length > 0) {
            for (const p of permissions) {
                await conn.execute(
                    `INSERT INTO user_type_permissions
                        (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                     VALUES (?, ?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE
                        can_read   = VALUES(can_read),
                        can_write  = VALUES(can_write),
                        can_update = VALUES(can_update),
                        can_delete = VALUES(can_delete)`,
                    [id, p.masterName, p.canRead ? 1 : 0, p.canWrite ? 1 : 0, p.canUpdate ? 1 : 0, p.canDelete ? 1 : 0]
                );
            }
        }

        await conn.commit();
        return { affectedRows: 1 };
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
};

const deleteUserType = async (id) => {
    const query = `DELETE FROM user_types WHERE id = ?`;
    const [result] = await db.execute(query, [id]);
    return result;
};

const getUserTypeById = async (id) => {
    const [rows] = await db.execute(
        `SELECT id, type_name, added_by, device_id, created_at, updated_at FROM user_types WHERE id = ?`,
        [id]
    );
    if (!rows[0]) return null;
    const permissions = await getPermissionsByUserTypeId(id);
    return {
        ...rows[0],
        permissions: permissions.map((p) => ({
            masterName: p.master_name,
            canRead: !!p.can_read,
            canWrite: !!p.can_write,
            canUpdate: !!p.can_update,
            canDelete: !!p.can_delete,
        })),
    };
};

module.exports = {
    MASTERS,
    createUserTypesTable,
    createUserTypePermissionsTable,
    upsertPermissions,
    getPermissionsByUserTypeId,
    createUserType,
    getAllUserTypes,
    updateUserType,
    deleteUserType,
    getUserTypeById
};
