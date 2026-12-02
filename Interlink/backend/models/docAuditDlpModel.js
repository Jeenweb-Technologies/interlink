const db = require("../config/db.js");

const ensureDefaultDlpPolicies = async (organizationId = 1, companyId = 1) => {
    const defaults = [
        {
            rule_key: "unmanaged_device_restricted",
            rule_name: "Unmanaged Device on High-Risk Classifications",
            rule_type: "unmanaged_device",
            min_classification: "highly_confidential",
            threshold_count: 1,
            window_minutes: 60,
            enforcement_action: "block_and_alert",
            enabled: 0 // Enabled per tenant/customer requirement when device MDM/approval is enforced
        },
        {
            rule_key: "download_velocity_spike",
            rule_name: "Unusual Download Velocity Spike",
            rule_type: "download_velocity",
            min_classification: "internal",
            threshold_count: 15,
            window_minutes: 10,
            enforcement_action: "block_and_alert",
            enabled: 1
        },
        {
            rule_key: "restricted_view_velocity",
            rule_name: "Excessive Restricted Document Access Burst",
            rule_type: "view_velocity",
            min_classification: "confidential",
            threshold_count: 25,
            window_minutes: 10,
            enforcement_action: "allow_with_alert",
            enabled: 1
        },
        {
            rule_key: "external_share_high_risk",
            rule_name: "External Sharing of High-Risk Classifications",
            rule_type: "external_share_high_risk",
            min_classification: "confidential",
            threshold_count: 1,
            window_minutes: 60,
            enforcement_action: "block_and_alert",
            enabled: 1
        }
    ];

    for (const d of defaults) {
        await db.execute(
            `INSERT IGNORE INTO doc_dlp_policies
                (organization_id, company_id, rule_key, rule_name, rule_type, min_classification,
                 threshold_count, window_minutes, enforcement_action, enabled)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                organizationId,
                companyId,
                d.rule_key,
                d.rule_name,
                d.rule_type,
                d.min_classification,
                d.threshold_count,
                d.window_minutes,
                d.enforcement_action,
                d.enabled
            ]
        );
    }
};

const initDocAuditDlpTables = async () => {
    // 1. Immutable Content-Free Forensic Audit Log (DOC-13)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_audit_logs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            actor_user_id INT NULL,
            actor_name VARCHAR(150) NULL,
            document_id INT NULL,
            version_id INT NULL,
            doc_code VARCHAR(40) NULL,
            action VARCHAR(64) NOT NULL,
            outcome ENUM('success', 'denied', 'blocked') NOT NULL DEFAULT 'success',
            ip_address VARCHAR(64) NULL,
            device_id VARCHAR(255) NULL,
            device_trust_status VARCHAR(40) DEFAULT 'unknown',
            metadata_json JSON NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_aud_tenant_time (organization_id, company_id, created_at),
            INDEX idx_doc_aud_doc (document_id, created_at),
            INDEX idx_doc_aud_actor (actor_user_id, created_at),
            INDEX idx_doc_aud_action (action, outcome)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. DLP Policy Rules (DOC-14)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_dlp_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            rule_key VARCHAR(64) NOT NULL,
            rule_name VARCHAR(160) NOT NULL,
            rule_type ENUM('unmanaged_device', 'download_velocity', 'view_velocity', 'external_share_high_risk') NOT NULL,
            min_classification VARCHAR(40) NOT NULL DEFAULT 'confidential',
            threshold_count INT NOT NULL DEFAULT 10,
            window_minutes INT NOT NULL DEFAULT 10,
            enforcement_action ENUM('allow_with_alert', 'require_mfa', 'block_and_alert', 'auto_revoke_session') NOT NULL DEFAULT 'allow_with_alert',
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_dlp_rule (organization_id, company_id, rule_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. DLP & Security Alerts (DOC-14)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_security_alerts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            rule_id INT NULL,
            rule_type VARCHAR(64) NOT NULL,
            severity ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
            user_id INT NULL,
            document_id INT NULL,
            doc_code VARCHAR(40) NULL,
            ip_address VARCHAR(64) NULL,
            device_id VARCHAR(255) NULL,
            summary VARCHAR(255) NOT NULL,
            details_json JSON NULL,
            status ENUM('open', 'investigating', 'resolved', 'false_positive') DEFAULT 'open',
            resolved_by INT NULL,
            resolution_notes VARCHAR(255) NULL,
            resolved_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_alert_comp (organization_id, company_id, status, created_at),
            INDEX idx_doc_alert_user (user_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Enterprise Endpoint / MDM Device Posture Sync
    await db.execute(`
        CREATE TABLE IF NOT EXISTS device_mdm_posture (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            device_id VARCHAR(255) NOT NULL,
            user_id INT NULL,
            provider VARCHAR(64) NOT NULL DEFAULT 'custom_mdm',
            device_name VARCHAR(150) NULL,
            os_version VARCHAR(80) NULL,
            is_managed TINYINT(1) NOT NULL DEFAULT 0,
            is_compliant TINYINT(1) NOT NULL DEFAULT 0,
            disk_encrypted TINYINT(1) NOT NULL DEFAULT 0,
            compromised_flag TINYINT(1) NOT NULL DEFAULT 0,
            synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_mdm_org_device (organization_id, device_id),
            INDEX idx_mdm_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await ensureDefaultDlpPolicies(1, 1);

    console.log("Document Audit, DLP & MDM Phase 5 tables ready.");
};

module.exports = {
    initDocAuditDlpTables,
    ensureDefaultDlpPolicies
};
