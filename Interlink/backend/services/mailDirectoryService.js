const db = require("../config/db.js");
const { getConnectionRuntimeContext } = require("./mailProviders/providerFactory.js");
const { logMailActivity, safeJsonParse } = require("../models/mailModel.js");

/**
 * Sync Company Mail Directory from Interlink users, departments, shared mailboxes,
 * and connected providers that support directory APIs (Google Workspace, Microsoft 365, Zoho).
 */
async function syncCompanyMailDirectory({ organizationId = 1, companyId = 1, actorUserId = null }) {
    let syncedCount = 0;

    // 1. Sync active Employees in this org/company
    const [users] = await db.execute(
        `SELECT DISTINCT u.id, u.name, u.email, u.department_id, u.designation
         FROM users u
         LEFT JOIN user_companies uc ON uc.user_id = u.id
         WHERE u.organization_id = ?
           AND (u.company_id = ? OR uc.company_id = ?)
           AND u.active = 1
           AND u.email IS NOT NULL AND u.email <> ''`,
        [organizationId, companyId, companyId]
    );

    for (const u of users) {
        await db.execute(
            `INSERT INTO mail_directory_entries
             (organization_id, company_id, entry_type, source_type, display_name, email_address, department_id, linked_user_id, description, is_active, last_synced_at)
             VALUES (?, ?, 'EMPLOYEE', 'INTERNAL_SYNC', ?, ?, ?, ?, ?, 1, NOW())
             ON DUPLICATE KEY UPDATE
               display_name = VALUES(display_name),
               department_id = VALUES(department_id),
               linked_user_id = VALUES(linked_user_id),
               description = VALUES(description),
               is_active = 1,
               last_synced_at = NOW()`,
            [
                organizationId,
                companyId,
                u.name,
                String(u.email).trim().toLowerCase(),
                u.department_id || null,
                u.id,
                u.designation || null
            ]
        );
        syncedCount++;
    }

    // 2. Sync Shared Mailboxes connected in Interlink
    const [sharedBoxes] = await db.execute(
        `SELECT id, email_address, display_name FROM mail_connections
         WHERE organization_id = ? AND company_id = ? AND mailbox_type = 'SHARED' AND deleted_at IS NULL`,
        [organizationId, companyId]
    );
    for (const sb of sharedBoxes) {
        await db.execute(
            `INSERT INTO mail_directory_entries
             (organization_id, company_id, entry_type, source_type, display_name, email_address, linked_connection_id, is_active, last_synced_at)
             VALUES (?, ?, 'SHARED_MAILBOX', 'INTERNAL_SYNC', ?, ?, ?, 1, NOW())
             ON DUPLICATE KEY UPDATE
               display_name = VALUES(display_name),
               linked_connection_id = VALUES(linked_connection_id),
               is_active = 1,
               last_synced_at = NOW()`,
            [
                organizationId,
                companyId,
                sb.display_name || sb.email_address,
                String(sb.email_address).trim().toLowerCase(),
                sb.id
            ]
        );
        syncedCount++;
    }

    // 3. Sync External Provider Directories (Google Workspace / Microsoft Graph / Zoho)
    const [dirConns] = await db.execute(
        `SELECT * FROM mail_connections
         WHERE organization_id = ? AND company_id = ?
           AND provider_type IN ('google_oauth', 'microsoft_oauth', 'zoho_oauth')
           AND status = 'CONNECTED' AND deleted_at IS NULL`,
        [organizationId, companyId]
    );

    const providerSourceMap = {
        google_oauth: "GOOGLE_DIR",
        microsoft_oauth: "GRAPH_DIR",
        zoho_oauth: "ZOHO_DIR"
    };

    for (const conn of dirConns) {
        try {
            const ctx = await getConnectionRuntimeContext(conn);
            if (typeof ctx.adapter.syncDirectory !== "function") continue;
            const entries = await ctx.adapter.syncDirectory({ secrets: ctx.secrets, connection: conn });
            const src = providerSourceMap[conn.provider_type] || "MANUAL";
            for (const entry of entries) {
                if (!entry.emailAddress) continue;
                await db.execute(
                    `INSERT INTO mail_directory_entries
                     (organization_id, company_id, entry_type, source_type, external_id, display_name, email_address, description, is_active, last_synced_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NOW())
                     ON DUPLICATE KEY UPDATE
                       display_name = VALUES(display_name),
                       external_id = VALUES(external_id),
                       description = VALUES(description),
                       is_active = 1,
                       last_synced_at = NOW()`,
                    [
                        organizationId,
                        companyId,
                        entry.entryType || "EMPLOYEE",
                        src,
                        entry.externalId || null,
                        entry.displayName || entry.emailAddress,
                        String(entry.emailAddress).trim().toLowerCase(),
                        entry.description || null
                    ]
                );
                syncedCount++;
            }
        } catch (err) {
            // Non-fatal: directory scopes may not be consented for every user mailbox
        }
    }

    await logMailActivity({
        organizationId,
        companyId,
        actorUserId,
        eventCategory: "ADMIN",
        severity: "INFO",
        eventCode: "DIRECTORY_SYNCED",
        summary: `Synchronized ${syncedCount} company mail directory entries.`
    });

    return { syncedCount };
}

async function listDirectoryEntries({ organizationId = 1, companyId = 1, q = "", entryType = "" }) {
    let sql = `
        SELECT m.*, d.department_name
        FROM mail_directory_entries m
        LEFT JOIN departments d ON m.department_id = d.id
        WHERE m.organization_id = ? AND m.company_id = ? AND m.is_active = 1
    `;
    const params = [organizationId, companyId];

    if (entryType && entryType !== "ALL") {
        sql += " AND m.entry_type = ?";
        params.push(entryType);
    }
    if (q && q.trim()) {
        const term = `%${q.trim()}%`;
        sql += " AND (m.display_name LIKE ? OR m.email_address LIKE ? OR m.description LIKE ? OR d.department_name LIKE ?)";
        params.push(term, term, term, term);
    }
    sql += " ORDER BY FIELD(m.entry_type, 'SHARED_MAILBOX', 'DEPARTMENT', 'GROUP', 'DISTRIBUTION_LIST', 'ALIAS', 'EMPLOYEE'), m.display_name ASC LIMIT 250";

    const [rows] = await db.execute(sql, params);
    return rows.map((r) => ({
        ...r,
        members: safeJsonParse(r.members_json, [])
    }));
}

module.exports = {
    syncCompanyMailDirectory,
    listDirectoryEntries
};
