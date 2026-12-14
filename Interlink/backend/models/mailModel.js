const db = require("../config/db.js");

const ensureColumn = async (tableName, columnName, columnDef) => {
    try {
        const [rows] = await db.execute(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = ?
               AND COLUMN_NAME = ?`,
            [tableName, columnName]
        );
        if (rows.length === 0) {
            await db.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDef}`);
        }
    } catch (err) {
        if (!err.message.includes("Duplicate column name")) {
            console.warn(`[MailModel] ensureColumn ${tableName}.${columnName}:`, err.message);
        }
    }
};

const safeJsonParse = (val, fallback = null) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== "string") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

const DEFAULT_MONITORING_NOTICE =
    "Mailbox connectivity, sync health, rule executions, sending/delivery metadata, and error logs are recorded for operational reliability and security compliance. Message bodies are only cached when explicitly permitted by tenant policy and user opt-in.";

const initMailTables = async () => {
    // 1. Tenant / Company Email Governance & Privacy Policy
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_tenant_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            allowed_providers_json JSON NULL,
            indexing_mode ENUM('METADATA_ONLY', 'OPT_IN_PER_MAILBOX', 'POLICY_ENABLED') NOT NULL DEFAULT 'OPT_IN_PER_MAILBOX',
            body_cache_retention_days INT NOT NULL DEFAULT 30,
            sync_window_days INT NOT NULL DEFAULT 30,
            default_sync_frequency_minutes INT NOT NULL DEFAULT 5,
            allow_imap_fallback TINYINT(1) NOT NULL DEFAULT 1,
            allow_auto_reply_fallback TINYINT(1) NOT NULL DEFAULT 1,
            allow_admin_metadata_audit TINYINT(1) NOT NULL DEFAULT 1,
            require_rule_approval TINYINT(1) NOT NULL DEFAULT 1,
            monitoring_notice_text TEXT NULL,
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mail_policy_org_comp (organization_id, company_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Connected Mailboxes (Personal & Shared) — zero plaintext passwords
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_connections (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            owner_user_id INT NULL,
            mailbox_type ENUM('PERSONAL', 'SHARED') NOT NULL DEFAULT 'PERSONAL',
            provider_type ENUM('google_oauth', 'microsoft_oauth', 'zoho_oauth', 'cpanel_imap', 'generic_imap') NOT NULL,
            email_address VARCHAR(255) NOT NULL,
            display_name VARCHAR(255) NULL,
            auth_method ENUM('OAUTH2', 'CREDENTIALS') NOT NULL DEFAULT 'OAUTH2',
            encrypted_secrets_json LONGTEXT NULL,
            secret_key_version INT NOT NULL DEFAULT 1,
            token_expires_at DATETIME NULL,
            granted_scopes_json JSON NULL,
            capabilities_json JSON NULL,
            imap_smtp_config_json JSON NULL,
            status ENUM('CONNECTED', 'SYNCING', 'TOKEN_EXPIRED', 'TOKEN_REVOKED', 'RATE_LIMITED', 'ERROR', 'DISCONNECTED') NOT NULL DEFAULT 'CONNECTED',
            indexing_opt_in TINYINT(1) NOT NULL DEFAULT 0,
            sync_frequency_minutes INT NOT NULL DEFAULT 5,
            last_sync_at DATETIME NULL,
            next_sync_at DATETIME NULL,
            backoff_until DATETIME NULL,
            sync_cursor VARCHAR(512) NULL,
            webhook_subscription_id VARCHAR(255) NULL,
            webhook_expires_at DATETIME NULL,
            last_error_code VARCHAR(80) NULL,
            last_error_message TEXT NULL,
            consent_acknowledged_at DATETIME NULL,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            deleted_at TIMESTAMP NULL,
            INDEX idx_mc_org_comp (organization_id, company_id),
            INDEX idx_mc_owner (owner_user_id),
            INDEX idx_mc_status_next (status, next_sync_at),
            INDEX idx_mc_email (email_address)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Shared Mailbox & Delegated Access Members
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_connection_members (
            id INT AUTO_INCREMENT PRIMARY KEY,
            connection_id INT NOT NULL,
            user_id INT NOT NULL,
            access_role ENUM('OWNER', 'DELEGATE_SEND', 'READ_ONLY') NOT NULL DEFAULT 'READ_ONLY',
            granted_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mcm_conn_user (connection_id, user_id),
            FOREIGN KEY (connection_id) REFERENCES mail_connections(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Folders & Labels per Mailbox
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_folders (
            id INT AUTO_INCREMENT PRIMARY KEY,
            connection_id INT NOT NULL,
            external_id VARCHAR(255) NOT NULL,
            name VARCHAR(255) NOT NULL,
            system_role ENUM('INBOX', 'SENT', 'DRAFTS', 'ARCHIVE', 'SPAM', 'TRASH', 'CUSTOM') NOT NULL DEFAULT 'CUSTOM',
            parent_external_id VARCHAR(255) NULL,
            unread_count INT NOT NULL DEFAULT 0,
            total_count INT NOT NULL DEFAULT 0,
            uid_validity BIGINT NULL,
            last_synced_uid BIGINT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mf_conn_ext (connection_id, external_id),
            INDEX idx_mf_role (connection_id, system_role),
            FOREIGN KEY (connection_id) REFERENCES mail_connections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Email Threads
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_threads (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            connection_id INT NOT NULL,
            external_thread_id VARCHAR(255) NOT NULL,
            subject VARCHAR(500) NULL,
            participant_summary_json JSON NULL,
            last_message_at DATETIME NULL,
            message_count INT NOT NULL DEFAULT 1,
            has_unread TINYINT(1) NOT NULL DEFAULT 0,
            is_archived TINYINT(1) NOT NULL DEFAULT 0,
            is_starred TINYINT(1) NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mt_conn_ext (connection_id, external_thread_id),
            INDEX idx_mt_org_last (organization_id, company_id, last_message_at),
            FOREIGN KEY (connection_id) REFERENCES mail_connections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Email Messages (metadata always cached for sync window; bodies subject to policy/opt-in & retention)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_messages (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            connection_id INT NOT NULL,
            thread_id INT NULL,
            folder_id INT NULL,
            external_message_id VARCHAR(255) NOT NULL,
            internet_message_id VARCHAR(500) NULL,
            in_reply_to VARCHAR(500) NULL,
            references_header TEXT NULL,
            direction ENUM('INBOUND', 'OUTBOUND') NOT NULL DEFAULT 'INBOUND',
            from_name VARCHAR(255) NULL,
            from_email VARCHAR(255) NULL,
            to_json JSON NULL,
            cc_json JSON NULL,
            bcc_json JSON NULL,
            reply_to_json JSON NULL,
            subject VARCHAR(500) NULL,
            snippet VARCHAR(500) NULL,
            body_html_sanitized LONGTEXT NULL,
            body_text LONGTEXT NULL,
            is_indexed TINYINT(1) NOT NULL DEFAULT 0,
            is_read TINYINT(1) NOT NULL DEFAULT 0,
            is_starred TINYINT(1) NOT NULL DEFAULT 0,
            is_draft TINYINT(1) NOT NULL DEFAULT 0,
            is_archived TINYINT(1) NOT NULL DEFAULT 0,
            has_attachments TINYINT(1) NOT NULL DEFAULT 0,
            labels_json JSON NULL,
            headers_json JSON NULL,
            delivery_metadata_json JSON NULL,
            sent_at DATETIME NULL,
            received_at DATETIME NULL,
            retention_expires_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mm_conn_ext (connection_id, external_message_id),
            INDEX idx_mm_org_comp (organization_id, company_id),
            INDEX idx_mm_folder_recv (connection_id, folder_id, received_at),
            INDEX idx_mm_thread (thread_id),
            INDEX idx_mm_retention (retention_expires_at),
            FOREIGN KEY (connection_id) REFERENCES mail_connections(id) ON DELETE CASCADE,
            FOREIGN KEY (thread_id) REFERENCES mail_threads(id) ON DELETE SET NULL,
            FOREIGN KEY (folder_id) REFERENCES mail_folders(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Message Attachments Metadata
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_attachments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            message_id INT NOT NULL,
            external_attachment_id VARCHAR(255) NULL,
            filename VARCHAR(255) NOT NULL,
            mime_type VARCHAR(150) NULL,
            size_bytes BIGINT NOT NULL DEFAULT 0,
            is_inline TINYINT(1) NOT NULL DEFAULT 0,
            content_id VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_ma_msg (message_id),
            FOREIGN KEY (message_id) REFERENCES mail_messages(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Company Mail Directory
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_directory_entries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            entry_type ENUM('EMPLOYEE', 'DEPARTMENT', 'SHARED_MAILBOX', 'GROUP', 'ALIAS', 'DISTRIBUTION_LIST') NOT NULL,
            source_type ENUM('INTERNAL_SYNC', 'GOOGLE_DIR', 'GRAPH_DIR', 'ZOHO_DIR', 'MANUAL') NOT NULL DEFAULT 'MANUAL',
            external_id VARCHAR(255) NULL,
            display_name VARCHAR(255) NOT NULL,
            email_address VARCHAR(255) NOT NULL,
            department_id INT NULL,
            linked_user_id INT NULL,
            linked_connection_id INT NULL,
            members_json JSON NULL,
            description VARCHAR(500) NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            last_synced_at DATETIME NULL,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mde_org_comp_email_type (organization_id, company_id, email_address, entry_type),
            INDEX idx_mde_org_type (organization_id, company_id, entry_type),
            INDEX idx_mde_dept (department_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Email Automation Rules (Automatic CC/BCC & Inbound Triage)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_automation_rules (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(200) NOT NULL,
            description VARCHAR(500) NULL,
            rule_category ENUM('OUTBOUND_CC_BCC', 'INBOUND_TRIAGE') NOT NULL DEFAULT 'OUTBOUND_CC_BCC',
            scope_type ENUM('TENANT', 'COMPANY', 'DEPARTMENT', 'MAILBOX') NOT NULL DEFAULT 'COMPANY',
            scope_target_id INT NULL,
            priority_order INT NOT NULL DEFAULT 100,
            conditions_json JSON NOT NULL,
            actions_json JSON NOT NULL,
            conflict_strategy ENUM('STOP_ON_MATCH', 'MERGE_DEDUPE', 'HIGHER_PRIORITY_WINS') NOT NULL DEFAULT 'MERGE_DEDUPE',
            is_approved TINYINT(1) NOT NULL DEFAULT 0,
            approved_by INT NULL,
            approved_at DATETIME NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            version INT NOT NULL DEFAULT 1,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_mar_org_cat (organization_id, company_id, rule_category, is_active, priority_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Rule Execution & Conflict Audit Log
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_rule_executions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            rule_id INT NULL,
            rule_version INT NULL,
            connection_id INT NULL,
            external_message_id VARCHAR(255) NULL,
            direction ENUM('INBOUND', 'OUTBOUND') NOT NULL,
            matched TINYINT(1) NOT NULL DEFAULT 0,
            conflict_with_rule_id INT NULL,
            conflict_resolution VARCHAR(100) NULL,
            applied_actions_json JSON NULL,
            is_dry_run TINYINT(1) NOT NULL DEFAULT 0,
            actor_user_id INT NULL,
            executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_mre_org_exec (organization_id, company_id, executed_at),
            INDEX idx_mre_rule (rule_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Auto-Reply Configurations
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_auto_reply_configs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            connection_id INT NOT NULL,
            is_enabled TINYINT(1) NOT NULL DEFAULT 0,
            start_at DATETIME NULL,
            end_at DATETIME NULL,
            timezone VARCHAR(80) NOT NULL DEFAULT 'UTC',
            subject_template VARCHAR(255) NULL,
            body_html LONGTEXT NULL,
            body_text LONGTEXT NULL,
            audience_scope ENUM('ALL', 'INTERNAL_ONLY', 'EXTERNAL_ONLY') NOT NULL DEFAULT 'ALL',
            loop_protection_hours INT NOT NULL DEFAULT 24,
            exclude_list_domains_json JSON NULL,
            exclude_bulk_headers TINYINT(1) NOT NULL DEFAULT 1,
            sync_mode ENUM('PROVIDER_NATIVE', 'INTERLINK_FALLBACK') NOT NULL DEFAULT 'PROVIDER_NATIVE',
            provider_sync_status VARCHAR(80) NULL,
            last_synced_at DATETIME NULL,
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_marc_conn (connection_id),
            FOREIGN KEY (connection_id) REFERENCES mail_connections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. Auto-Reply Loop Protection Log
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_auto_reply_sent_log (
            id INT AUTO_INCREMENT PRIMARY KEY,
            connection_id INT NOT NULL,
            recipient_email_normalized VARCHAR(255) NOT NULL,
            last_replied_at DATETIME NOT NULL,
            subject_sent VARCHAR(255) NULL,
            UNIQUE KEY uq_marsl_conn_recip (connection_id, recipient_email_normalized),
            INDEX idx_marsl_last (last_replied_at),
            FOREIGN KEY (connection_id) REFERENCES mail_connections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Email-to-Task / Ticket / KB Action Links
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_action_links (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            connection_id INT NOT NULL,
            external_message_id VARCHAR(255) NOT NULL,
            message_subject VARCHAR(500) NULL,
            action_type ENUM('CREATE_TASK', 'CREATE_TICKET', 'LINK_KB_ARTICLE', 'CREATE_KB_DRAFT') NOT NULL,
            target_entity_id INT NOT NULL,
            suggestion_score DECIMAL(5,2) NULL,
            confirmed_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_mal_msg (connection_id, external_message_id),
            INDEX idx_mal_org (organization_id, company_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. Transparent Mailbox Activity & Sync Health Log
    await db.execute(`
        CREATE TABLE IF NOT EXISTS mail_activity_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            connection_id INT NULL,
            actor_user_id INT NULL,
            event_category ENUM('CONNECTION', 'SYNC', 'SEND', 'DELIVERY', 'RULE_EXECUTION', 'AUTO_REPLY', 'ERROR', 'ADMIN', 'POLICY', 'CROSS_MODULE_ACTION') NOT NULL,
            severity ENUM('INFO', 'WARNING', 'ERROR') NOT NULL DEFAULT 'INFO',
            event_code VARCHAR(80) NULL,
            summary VARCHAR(500) NOT NULL,
            metadata_json JSON NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_malog_org_cat (organization_id, company_id, event_category, created_at),
            INDEX idx_malog_conn (connection_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure future columns if evolving
    await ensureColumn("mail_tenant_policies", "require_rule_approval", "TINYINT(1) NOT NULL DEFAULT 1");

    console.log("Mail module tables ready");
};

const getOrCreateTenantPolicy = async (organizationId = 1, companyId = 1) => {
    const [rows] = await db.execute(
        "SELECT * FROM mail_tenant_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
        [organizationId, companyId]
    );
    if (rows.length > 0) {
        const p = rows[0];
        return {
            ...p,
            allowed_providers: safeJsonParse(p.allowed_providers_json, [
                "google_oauth",
                "microsoft_oauth",
                "zoho_oauth",
                "cpanel_imap",
                "generic_imap"
            ]),
            allow_imap_fallback: Boolean(p.allow_imap_fallback),
            allow_auto_reply_fallback: Boolean(p.allow_auto_reply_fallback),
            allow_admin_metadata_audit: Boolean(p.allow_admin_metadata_audit),
            require_rule_approval: Boolean(p.require_rule_approval)
        };
    }

    const defaultProviders = [
        "google_oauth",
        "microsoft_oauth",
        "zoho_oauth",
        "cpanel_imap",
        "generic_imap"
    ];

    await db.execute(
        `INSERT IGNORE INTO mail_tenant_policies
         (organization_id, company_id, allowed_providers_json, indexing_mode, body_cache_retention_days, sync_window_days, default_sync_frequency_minutes, monitoring_notice_text)
         VALUES (?, ?, ?, 'OPT_IN_PER_MAILBOX', 30, 30, 5, ?)`,
        [organizationId, companyId, JSON.stringify(defaultProviders), DEFAULT_MONITORING_NOTICE]
    );

    return {
        organization_id: organizationId,
        company_id: companyId,
        allowed_providers: defaultProviders,
        indexing_mode: "OPT_IN_PER_MAILBOX",
        body_cache_retention_days: 30,
        sync_window_days: 30,
        default_sync_frequency_minutes: 5,
        allow_imap_fallback: true,
        allow_auto_reply_fallback: true,
        allow_admin_metadata_audit: true,
        require_rule_approval: true,
        monitoring_notice_text: DEFAULT_MONITORING_NOTICE
    };
};

const logMailActivity = async ({
    organizationId = 1,
    companyId = 1,
    connectionId = null,
    actorUserId = null,
    eventCategory = "SYNC",
    severity = "INFO",
    eventCode = null,
    summary,
    metadata = null
}) => {
    try {
        await db.execute(
            `INSERT INTO mail_activity_logs
             (organization_id, company_id, connection_id, actor_user_id, event_category, severity, event_code, summary, metadata_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                organizationId,
                companyId,
                connectionId,
                actorUserId,
                eventCategory,
                severity,
                eventCode,
                String(summary || "").slice(0, 500),
                metadata ? JSON.stringify(metadata) : null
            ]
        );
    } catch (err) {
        console.warn("[MailActivity] Failed to write activity log:", err.message);
    }
};

/**
 * Resolve connection with strict tenant, company, and mailbox privacy checks.
 * Note: Admins can administer SHARED mailboxes and view operational metadata,
 * but do NOT get automatic read/send access to another user's PERSONAL mailbox contents.
 */
const getConnectionWithAccess = async (connectionId, user, requiredLevel = "read") => {
    const tenantId = user?.organization_id || user?.tenant_id || 1;
    const companyId = user?.company_id || 1;
    const userId = user?.id;
    const role = String(user?.role || "").toLowerCase();
    const isSuper = role === "super_admin" || role === "super admin" || role === "developer";
    const isAdmin = isSuper || role === "admin";

    const [rows] = await db.execute(
        `SELECT * FROM mail_connections WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
        [connectionId]
    );
    if (rows.length === 0) return { error: "NOT_FOUND" };

    const conn = rows[0];
    if (!isSuper && (Number(conn.organization_id) !== Number(tenantId) || Number(conn.company_id) !== Number(companyId))) {
        return { error: "FORBIDDEN" };
    }

    const isOwner = conn.owner_user_id && Number(conn.owner_user_id) === Number(userId);
    const [memRows] = await db.execute(
        `SELECT access_role FROM mail_connection_members WHERE connection_id = ? AND user_id = ? LIMIT 1`,
        [connectionId, userId]
    );
    const memberRole = memRows[0]?.access_role || null;

    if (requiredLevel === "manage") {
        if (isOwner || memberRole === "OWNER" || (conn.mailbox_type === "SHARED" && isAdmin) || (isOwner === false && isAdmin && requiredLevel === "manage_status")) {
            return { conn, accessRole: isOwner ? "OWNER" : memberRole || "ADMIN" };
        }
        // Owner can always manage their personal mailbox; admins can manage shared mailboxes or disconnect compromised ones
        if (isAdmin && conn.mailbox_type === "SHARED") {
            return { conn, accessRole: "ADMIN" };
        }
        return { error: "FORBIDDEN" };
    }

    if (requiredLevel === "send") {
        if (isOwner || memberRole === "OWNER" || memberRole === "DELEGATE_SEND" || (conn.mailbox_type === "SHARED" && isAdmin)) {
            return { conn, accessRole: isOwner ? "OWNER" : memberRole || "ADMIN" };
        }
        return { error: "FORBIDDEN" };
    }

    // read mailbox messages
    if (isOwner || memberRole || (conn.mailbox_type === "SHARED" && isAdmin)) {
        return { conn, accessRole: isOwner ? "OWNER" : memberRole || "ADMIN" };
    }
    return { error: "FORBIDDEN" };
};

module.exports = {
    initMailTables,
    safeJsonParse,
    DEFAULT_MONITORING_NOTICE,
    getOrCreateTenantPolicy,
    logMailActivity,
    getConnectionWithAccess
};
