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
            console.warn(`[DocLifecycle] ensureColumn ${tableName}.${columnName}:`, err.message);
        }
    }
};

const initDocLifecycleTables = async () => {
    // 1. Threaded Document Comments & Page Annotations
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_comments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            document_id INT NOT NULL,
            version_id INT NULL,
            page_number INT NULL,
            user_id INT NOT NULL,
            parent_comment_id INT NULL,
            body TEXT NOT NULL,
            is_resolved TINYINT(1) DEFAULT 0,
            resolved_by INT NULL,
            resolved_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_cmt_doc (document_id, created_at),
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Multi-Stage Document Approval Workflows (DOC-10)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_approval_workflows (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            document_id INT NOT NULL,
            version_id INT NULL,
            title VARCHAR(255) NULL,
            notes TEXT NULL,
            submitted_by INT NOT NULL,
            current_step INT NOT NULL DEFAULT 1,
            total_steps INT NOT NULL DEFAULT 1,
            status ENUM('pending', 'approved', 'rejected', 'changes_requested', 'cancelled') DEFAULT 'pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            completed_at TIMESTAMP NULL,
            INDEX idx_doc_wf_doc (document_id, status),
            INDEX idx_doc_wf_comp (organization_id, company_id, status),
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_approval_steps (
            id INT AUTO_INCREMENT PRIMARY KEY,
            workflow_id INT NOT NULL,
            step_order INT NOT NULL DEFAULT 1,
            approver_type ENUM('user', 'department_head', 'role') DEFAULT 'user',
            approver_id INT NOT NULL,
            step_label VARCHAR(120) NULL,
            status ENUM('pending', 'approved', 'rejected', 'changes_requested', 'skipped') DEFAULT 'pending',
            decision_note TEXT NULL,
            decided_by INT NULL,
            decided_at TIMESTAMP NULL,
            INDEX idx_doc_step_wf (workflow_id, step_order, status),
            INDEX idx_doc_step_app (approver_type, approver_id, status),
            FOREIGN KEY (workflow_id) REFERENCES doc_approval_workflows(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Retention & Expiry Policies (DOC-15)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_retention_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            scope_type ENUM('company', 'classification', 'space', 'folder') DEFAULT 'classification',
            scope_value VARCHAR(80) NULL,
            retention_days INT NOT NULL DEFAULT 365,
            expiry_reminder_days_json JSON NULL,
            post_retention_action ENUM('archive', 'require_review', 'secure_delete') DEFAULT 'archive',
            is_active TINYINT(1) DEFAULT 1,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_doc_ret_comp (organization_id, company_id, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Legal Holds & Held Items (DOC-15)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_legal_holds (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            matter_name VARCHAR(180) NOT NULL,
            case_reference VARCHAR(80) NULL,
            reason TEXT NOT NULL,
            status ENUM('active', 'released') DEFAULT 'active',
            placed_by INT NOT NULL,
            released_by INT NULL,
            released_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_doc_lh_comp (organization_id, company_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(`
        CREATE TABLE IF NOT EXISTS doc_legal_hold_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            hold_id INT NOT NULL,
            organization_id INT NOT NULL DEFAULT 1,
            resource_type ENUM('document', 'folder') NOT NULL DEFAULT 'document',
            resource_id INT NOT NULL,
            added_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_doc_lh_item (hold_id, resource_type, resource_id),
            INDEX idx_doc_lh_res (resource_type, resource_id),
            FOREIGN KEY (hold_id) REFERENCES doc_legal_holds(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Ensure lifecycle columns on documents
    await ensureColumn("documents", "retention_policy_id", "INT NULL DEFAULT NULL");
    await ensureColumn("documents", "expires_at", "DATETIME NULL DEFAULT NULL");
    await ensureColumn("documents", "expiry_reminded_days_json", "JSON NULL DEFAULT NULL");

    console.log("Document Lifecycle Phase 4 tables ready.");
};

/**
 * Determine if a document (directly or via any ancestor folder) is locked by an active Legal Hold.
 */
const isDocumentUnderLegalHold = async ({ organizationId, documentId }) => {
    const [docRows] = await db.execute(
        `SELECT id, folder_id FROM documents WHERE id = ? AND organization_id = ? LIMIT 1`,
        [documentId, organizationId]
    );
    if (docRows.length === 0) return { held: false, holds: [] };

    const doc = docRows[0];
    let folderIds = [];
    if (doc.folder_id) {
        const [fRows] = await db.execute(`SELECT materialized_path FROM doc_folders WHERE id = ? LIMIT 1`, [
            doc.folder_id
        ]);
        if (fRows[0]?.materialized_path) {
            folderIds = fRows[0].materialized_path
                .split("/")
                .map((x) => Number(x))
                .filter((n) => n > 0);
        }
        if (!folderIds.includes(Number(doc.folder_id))) {
            folderIds.push(Number(doc.folder_id));
        }
    }

    const clauses = ["(lhi.resource_type = 'document' AND lhi.resource_id = ?)"];
    const params = [organizationId, documentId];
    if (folderIds.length > 0) {
        clauses.push(`(lhi.resource_type = 'folder' AND lhi.resource_id IN (${folderIds.map(() => "?").join(",")}))`);
        params.push(...folderIds);
    }

    const [holds] = await db.execute(
        `SELECT DISTINCT lh.id, lh.matter_name, lh.case_reference
         FROM doc_legal_hold_items lhi
         JOIN doc_legal_holds lh ON lh.id = lhi.hold_id
         WHERE lh.organization_id = ? AND lh.status = 'active'
           AND (${clauses.join(" OR ")})`,
        params
    );

    return { held: holds.length > 0, holds };
};

module.exports = {
    initDocLifecycleTables,
    isDocumentUnderLegalHold
};
