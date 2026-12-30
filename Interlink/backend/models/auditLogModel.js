const db = require('../config/db.js');

const safeParseAuditJson = (raw) => {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return { raw: String(raw) };
    }
};

/**
 * Map audit_logs.master_name values to canonical module keys aligned with TENANT_MODULES
 * (or "core_masters" for always-enabled system/admin masters).
 */
const resolveAuditModuleKey = (masterName) => {
    const m = String(masterName || '').trim().toLowerCase();
    if (!m) return 'core_masters';
    if (m === 'projects' || m === 'project report') return 'projects';
    if (m === 'tasks') return 'tasks';
    if (m === 'tickets' || m.startsWith('ticket ')) return 'tickets';
    if (m === 'chat' || m === 'chat settings master') return 'chat';
    if (m === 'meetings') return 'meetings';
    if (m === 'expenses' || m === 'allowance settings' || m.startsWith('expense ')) return 'expenses';
    if (m === 'notes') return 'notes';
    if (m === 'calendar') return 'calendar';
    if (m === 'documents' || m === 'document_policies' || m.startsWith('document')) return 'documents';
    if (m === 'knowledge base' || m === 'knowledge_base') return 'knowledge_base';
    if (m === 'analytics_export' || m === 'scheduled_reports' || m === 'analytics') return 'analytics';
    if (m === 'mail' || m.startsWith('mail')) return 'mail';
    if (m === 'attendance') return 'attendance';
    if (m === 'timesheets') return 'timesheets';
    if (m === 'performance' || m.startsWith('performance')) return 'performance';
    if (m === 'workflows') return 'workflows';
    if (m === 'reminders') return 'reminders';
    if (m === 'announcements') return 'announcements';
    if (m === 'polls') return 'polls';
    return 'core_masters';
};

const createAuditLogsTable = async () => {
    const query = `
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT DEFAULT 1,
            company_id INT DEFAULT NULL,
            user_id INT DEFAULT NULL,
            username VARCHAR(255) DEFAULT NULL,
            device_id VARCHAR(255) DEFAULT NULL,
            master_name VARCHAR(255) NOT NULL,
            change_type VARCHAR(50) NOT NULL,
            before_data TEXT,
            after_data TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            in_process_franchise_id INT DEFAULT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        )
    `;

    await db.execute(query);

    try {
        await db.execute(`
            ALTER TABLE audit_logs 
            ADD COLUMN in_process_franchise_id INT DEFAULT NULL
        `);
        console.log('Added in_process_franchise_id to audit_logs table');
    } catch (err) {
        // Suppress column already exists error
    }

    console.log('Audit logs table ready');
};

const createAuditLog = async (
    userId,
    username,
    deviceId,
    masterName,
    changeType,
    beforeData = null,
    afterData = null,
    inProcessFranchiseId = null,
    companyId = null,
    organizationId = 1
) => {
    const query = `
        INSERT INTO audit_logs
            (organization_id, user_id, username, device_id, master_name, change_type, before_data, after_data, in_process_franchise_id, company_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const [result] = await db.execute(query, [
        organizationId ?? 1,
        userId ?? null,
        username ?? null,
        deviceId ?? null,
        masterName ?? null,
        changeType ?? null,
        beforeData ? JSON.stringify(beforeData) : null,
        afterData ? JSON.stringify(afterData) : null,
        inProcessFranchiseId ?? null,
        companyId ?? null
    ]);

    return result;
};

/**
 * Non-blocking request-scoped audit log helper.
 * Extracts actor, device, company, and organization directly from req.
 */
const logRequestAudit = async (
    req,
    masterName,
    changeType,
    beforeData = null,
    afterData = null,
    overrides = {}
) => {
    try {
        const userId = overrides.userId !== undefined ? overrides.userId : (req?.user?.id ?? null);
        const username = overrides.username !== undefined
            ? overrides.username
            : (req?.user?.name || req?.user?.username || 'System');
        const deviceId = overrides.deviceId !== undefined
            ? overrides.deviceId
            : (req?.headers?.['x-device-id'] || req?.headers?.['device-id'] || 'Unknown');
        const companyId = overrides.companyId !== undefined ? overrides.companyId : (req?.user?.company_id ?? null);
        const organizationId = overrides.organizationId !== undefined
            ? overrides.organizationId
            : (req?.user?.organization_id ?? req?.user?.tenant_id ?? 1);

        await createAuditLog(
            userId,
            username,
            deviceId,
            masterName,
            changeType,
            beforeData,
            afterData,
            overrides.inProcessFranchiseId ?? null,
            companyId,
            organizationId
        );
    } catch (err) {
        console.warn(`[AuditLog] Non-fatal write error (${masterName}/${changeType}):`, err.message);
    }
};

const getAllAuditLogs = async (userId = null, companyId = null, organizationId = null, limit = 1500) => {
    let query = `
        SELECT id, organization_id, user_id, username, device_id, master_name, change_type, before_data, after_data, created_at, in_process_franchise_id, company_id
        FROM audit_logs
    `;
    let conditions = [];
    let params = [];
    if (organizationId) {
        conditions.push(`(organization_id = ? OR organization_id IS NULL)`);
        params.push(organizationId);
    }
    if (userId) {
        conditions.push(`user_id = ?`);
        params.push(userId);
    }
    if (companyId) {
        conditions.push(`(company_id = ? OR company_id IS NULL)`);
        params.push(companyId);
    }
    if (conditions.length > 0) {
        query += ` WHERE ${conditions.join(' AND ')}`;
    }
    const safeLimit = Math.max(100, Math.min(5000, parseInt(limit, 10) || 1500));
    query += ` ORDER BY created_at DESC, id DESC LIMIT ${safeLimit}`;

    const [rows] = await db.execute(query, params);

    return rows.map((row) => ({
        ...row,
        module_key: resolveAuditModuleKey(row.master_name),
        before_data: safeParseAuditJson(row.before_data),
        after_data: safeParseAuditJson(row.after_data),
    }));
};

const getAuditLogsByFranchiseId = async (franchiseId) => {
    const query = `
        SELECT id, user_id, username, device_id, master_name, change_type, before_data, after_data, created_at, in_process_franchise_id
        FROM audit_logs
        WHERE in_process_franchise_id = ?
           OR (master_name LIKE 'In Process Franchise%' AND (
               before_data LIKE ? OR after_data LIKE ? 
               OR before_data LIKE ? OR after_data LIKE ?
               OR (master_name = 'In Process Franchise' AND (before_data LIKE ? OR after_data LIKE ?))
           ))
           OR (master_name LIKE 'Franchise%' AND (
               before_data LIKE ? OR after_data LIKE ?
               OR before_data LIKE ? OR after_data LIKE ?
           ))
        ORDER BY created_at DESC
    `;
    
    const patternId1 = `%"inProcessFranchiseId":${franchiseId}%`;
    const patternId2 = `%"in_process_franchise_id":${franchiseId}%`;
    const patternId3 = `%"id":${franchiseId}%`;
    
    const [rows] = await db.execute(query, [
        franchiseId,
        patternId1, patternId1,
        patternId2, patternId2,
        patternId3, patternId3,
        patternId1, patternId1,
        patternId2, patternId2
    ]);

    return rows.map((row) => ({
        ...row,
        before_data: row.before_data ? JSON.parse(row.before_data) : null,
        after_data: row.after_data ? JSON.parse(row.after_data) : null,
    }));
};

module.exports = {
    createAuditLogsTable,
    createAuditLog,
    logRequestAudit,
    resolveAuditModuleKey,
    getAllAuditLogs,
    getAuditLogsByFranchiseId,
};
