const db = require("../config/db.js");

const initDocGovernanceTables = async () => {
    // 1. Granular Permissions Matrix (13 actions on documents or folders)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS document_permissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            resource_type ENUM('document', 'folder') NOT NULL DEFAULT 'document',
            resource_id INT NOT NULL,
            principal_type ENUM('user', 'department', 'team', 'project', 'user_type') NOT NULL,
            principal_id INT NOT NULL,
            can_view TINYINT(1) DEFAULT 0,
            can_download_original TINYINT(1) DEFAULT 0,
            can_print TINYINT(1) DEFAULT 0,
            can_copy_text TINYINT(1) DEFAULT 0,
            can_edit TINYINT(1) DEFAULT 0,
            can_comment TINYINT(1) DEFAULT 0,
            can_share_internal TINYINT(1) DEFAULT 0,
            can_share_external TINYINT(1) DEFAULT 0,
            can_upload_version TINYINT(1) DEFAULT 0,
            can_delete TINYINT(1) DEFAULT 0,
            can_restore TINYINT(1) DEFAULT 0,
            can_manage_permissions TINYINT(1) DEFAULT 0,
            can_approve TINYINT(1) DEFAULT 0,
            expires_at DATETIME NULL,
            granted_by INT NOT NULL,
            revoked_at TIMESTAMP NULL,
            revoked_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_perm_res (organization_id, company_id, resource_type, resource_id, revoked_at),
            INDEX idx_doc_perm_prin (principal_type, principal_id, revoked_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Document Share Links (Public links disabled by default)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_share_links (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            document_id INT NOT NULL,
            token_hash VARCHAR(64) NOT NULL UNIQUE,
            link_type ENUM('internal', 'external_authenticated') NOT NULL DEFAULT 'internal',
            is_public_enabled TINYINT(1) NOT NULL DEFAULT 0,
            recipient_email VARCHAR(180) NULL,
            require_otp_mfa TINYINT(1) NOT NULL DEFAULT 1,
            password_hash VARCHAR(255) NULL,
            allow_download TINYINT(1) NOT NULL DEFAULT 0,
            expires_at DATETIME NULL,
            max_views INT NULL,
            view_count INT NOT NULL DEFAULT 0,
            revoked_at TIMESTAMP NULL,
            revoked_by INT NULL,
            created_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_share_doc (document_id, revoked_at),
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. MFA Step-Up Challenges (OTP verification for restricted views/downloads/shares)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_mfa_challenges (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            user_id INT NULL,
            document_id INT NOT NULL,
            share_link_id INT NULL,
            purpose VARCHAR(50) NOT NULL DEFAULT 'doc_view',
            email VARCHAR(180) NOT NULL,
            otp_hash VARCHAR(64) NOT NULL,
            attempts INT NOT NULL DEFAULT 0,
            verified_at TIMESTAMP NULL,
            expires_at DATETIME NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_mfa_lookup (user_id, document_id, verified_at, expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Access Request Workflow
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_access_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            document_id INT NOT NULL,
            requester_id INT NOT NULL,
            requested_permissions_json JSON NOT NULL,
            justification TEXT NOT NULL,
            requested_expires_at DATETIME NULL,
            status ENUM('pending', 'approved', 'denied', 'expired') DEFAULT 'pending',
            approver_id INT NULL,
            decision_note TEXT NULL,
            grant_expires_at DATETIME NULL,
            decided_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_req_doc (document_id, status),
            INDEX idx_doc_req_user (requester_id, status),
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
            FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Periodic Access Reviews
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_access_reviews (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            campaign_name VARCHAR(180) NOT NULL,
            scope_type ENUM('company', 'space', 'classification') DEFAULT 'company',
            scope_value VARCHAR(80) NULL,
            reviewer_id INT NOT NULL,
            due_at DATETIME NULL,
            status ENUM('open', 'completed') DEFAULT 'open',
            created_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            completed_at TIMESTAMP NULL,
            INDEX idx_doc_rev_comp (organization_id, company_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_access_review_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            review_id INT NOT NULL,
            permission_id INT NOT NULL,
            document_id INT NOT NULL,
            principal_type VARCHAR(30) NOT NULL,
            principal_id INT NOT NULL,
            decision ENUM('pending', 'keep', 'revoke') DEFAULT 'pending',
            decided_by INT NULL,
            decided_at TIMESTAMP NULL,
            notes VARCHAR(255) NULL,
            FOREIGN KEY (review_id) REFERENCES doc_access_reviews(id) ON DELETE CASCADE,
            FOREIGN KEY (permission_id) REFERENCES document_permissions(id) ON DELETE CASCADE,
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Active Viewer Sessions (allows immediate revocation invalidation across Phase 2 & 3)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_viewer_sessions (
            id VARCHAR(64) PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            document_id INT NOT NULL,
            version_id INT NOT NULL,
            device_id VARCHAR(255) NULL,
            ip_address VARCHAR(64) NULL,
            session_token_hash VARCHAR(64) NOT NULL,
            granted_capabilities_json JSON NULL,
            mfa_verified TINYINT(1) DEFAULT 0,
            expires_at DATETIME NOT NULL,
            revoked_at TIMESTAMP NULL,
            last_heartbeat_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_vs_user_doc (user_id, document_id, revoked_at, expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Dynamic Watermark Settings (DOC-08)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_watermark_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            template_text VARCHAR(500) NOT NULL,
            tokens_json JSON NULL,
            privacy_mask_email TINYINT(1) DEFAULT 0,
            privacy_mask_ip TINYINT(1) DEFAULT 1,
            privacy_hide_employee_id TINYINT(1) DEFAULT 0,
            opacity_percent INT NOT NULL DEFAULT 22,
            rotation_deg INT NOT NULL DEFAULT -30,
            font_size_px INT NOT NULL DEFAULT 14,
            color_hex VARCHAR(24) DEFAULT '#17365D',
            density ENUM('low', 'medium', 'high') DEFAULT 'medium',
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_wm_comp (organization_id, company_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Observable Anti-Exfiltration Viewer Telemetry (print/copy/share/devtools attempts)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_viewer_telemetry (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            session_id VARCHAR(64) NOT NULL,
            user_id INT NOT NULL,
            document_id INT NOT NULL,
            event_type VARCHAR(50) NOT NULL,
            detail_json JSON NULL,
            ip_address VARCHAR(64) NULL,
            device_id VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_tel_doc (document_id, created_at),
            INDEX idx_doc_tel_user (user_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(
        `INSERT IGNORE INTO doc_watermark_policies
            (organization_id, company_id, enabled, template_text, tokens_json, privacy_mask_email, privacy_mask_ip, opacity_percent, rotation_deg, font_size_px)
         VALUES (1, 1, 1, ?, ?, 0, 1, 22, -30, 14)`,
        [
            "{user_name} ({employee_id}) • {company_name} • {email} • {doc_code} • {timestamp}",
            JSON.stringify(["user_name", "employee_id", "company_name", "email", "doc_code", "timestamp"])
        ]
    );

    console.log("Document Governance Phase 2 & 3 tables ready.");
};

module.exports = {
    initDocGovernanceTables
};
