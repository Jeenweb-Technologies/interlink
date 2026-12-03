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
            console.error(`[Expense Model] ensureColumn ${tableName}.${columnName} warning:`, err.message);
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

const ensureCompanyExpenseDefaults = async (organizationId = 1, companyId = 1) => {
    try {
        // 1. Company Expense Settings
        await db.execute(
            `INSERT IGNORE INTO expense_company_settings
             (organization_id, company_id, block_duplicate_receipts, require_finance_review, sync_project_actual_cost, mileage_unit, default_mileage_rate, default_per_diem_rate, migrated_inr)
             VALUES (?, ?, 0, 1, 1, 'KM', 12.0000, 1500.00, 1)`,
            [organizationId, companyId]
        );

        // 2. Default Expense Categories
        const [existingCats] = await db.execute(
            "SELECT id FROM expense_categories WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [organizationId, companyId]
        );
        if (existingCats.length === 0) {
            const defaults = [
                { name: "Travel & Airfare", code: "TRV", gl: "6110", type: "STANDARD", reqReceipt: 1, threshold: 0, limit: 50000 },
                { name: "Lodging & Hotels", code: "LDG", gl: "6120", type: "STANDARD", reqReceipt: 1, threshold: 0, limit: 25000 },
                { name: "Meals & Entertainment", code: "MEL", gl: "6130", type: "STANDARD", reqReceipt: 1, threshold: 500, limit: 5000 },
                { name: "Mileage Reimbursement", code: "MIL", gl: "6140", type: "MILEAGE", reqReceipt: 0, threshold: 0, limit: 10000 },
                { name: "Per Diem Allowance", code: "PDM", gl: "6150", type: "PER_DIEM", reqReceipt: 0, threshold: 0, limit: 20000 },
                { name: "Software & Subscriptions", code: "SFT", gl: "6210", type: "STANDARD", reqReceipt: 1, threshold: 0, limit: 25000 },
                { name: "Office & Telecom", code: "OFC", gl: "6220", type: "STANDARD", reqReceipt: 1, threshold: 300, limit: 10000 },
                { name: "Client Hospitality", code: "CLI", gl: "6310", type: "STANDARD", reqReceipt: 1, threshold: 0, limit: 20000 }
            ];
            for (const c of defaults) {
                await db.execute(
                    `INSERT INTO expense_categories
                     (organization_id, company_id, name, code, gl_account_code, category_type, requires_receipt, receipt_threshold_amount, default_per_transaction_limit, is_active)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
                    [organizationId, companyId, c.name, c.code, c.gl, c.type, c.reqReceipt, c.threshold, c.limit]
                );
            }
        }

        // 3. Default General Allowance Policy (company-wide baseline)
        const [existingPolicies] = await db.execute(
            "SELECT id FROM expense_allowance_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [organizationId, companyId]
        );
        if (existingPolicies.length === 0) {
            const [compRows] = await db.execute("SELECT COALESCE(default_currency, 'INR') AS default_currency FROM companies WHERE id = ? LIMIT 1", [companyId]);
            const baseCurr = compRows[0]?.default_currency || "INR";
            const [polRes] = await db.execute(
                `INSERT INTO expense_allowance_policies
                 (organization_id, company_id, name, description, category_id, currency, period_type, limit_amount, per_transaction_limit, allow_mileage, mileage_rate_per_unit, mileage_unit, allow_per_diem, per_diem_daily_rate, require_receipt_above, is_active)
                 VALUES (?, ?, 'Standard Employee Expense Allowance', 'Baseline monthly expense allowance for active employees', NULL, ?, 'MONTHLY', 25000.00, 10000.00, 0, 12.0000, 'KM', 0, 1500.00, 500.00, 1)`,
                [organizationId, companyId, baseCurr]
            );
            await db.execute(
                `INSERT INTO expense_policy_eligibility (policy_id, target_type, target_id, target_text)
                 VALUES (?, 'ALL', NULL, 'All Employees')`,
                [polRes.insertId]
            );
        }

        // 4. Default Approval Chain Rule
        const [existingRules] = await db.execute(
            "SELECT id FROM expense_approval_rules WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [organizationId, companyId]
        );
        if (existingRules.length === 0) {
            await db.execute(
                `INSERT INTO expense_approval_rules
                 (organization_id, company_id, name, description, priority_order, conditions_json, steps_json, is_active)
                 VALUES (?, ?, 'Standard Manager & Finance Approval', 'Routes claims to Reporting Manager (or Dept Head fallback) followed by Finance Review', 100, ?, ?, 1)`,
                [
                    organizationId,
                    companyId,
                    JSON.stringify({ min_amount: 0, max_amount: null }),
                    JSON.stringify([
                        { step_order: 1, approver_type: "REPORTING_MANAGER", label: "Reporting Manager", fallback_to_dept_head: true },
                        { step_order: 2, approver_type: "FINANCE_REVIEWER", label: "Finance Review" }
                    ])
                ]
            );
        }

        // 5. Baseline FX Rates (to INR)
        const [existingFx] = await db.execute(
            "SELECT id FROM expense_fx_rates WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [organizationId, companyId]
        );
        if (existingFx.length === 0) {
            const fxPairs = [
                ["USD", "INR", 84.000000],
                ["EUR", "INR", 91.000000],
                ["GBP", "INR", 107.000000],
                ["AED", "INR", 22.870000],
                ["SGD", "INR", 62.500000],
                ["CAD", "INR", 60.500000],
                ["AUD", "INR", 55.000000]
            ];
            for (const [fromC, toC, rate] of fxPairs) {
                await db.execute(
                    `INSERT INTO expense_fx_rates (organization_id, company_id, from_currency, to_currency, rate, effective_date)
                     VALUES (?, ?, ?, ?, ?, CURDATE())`,
                    [organizationId, companyId, fromC, toC, rate]
                );
            }
        }
    } catch (err) {
        console.warn("[Expense Model] ensureCompanyExpenseDefaults warning:", err.message);
    }
};

const initExpenseTables = async () => {
    // 1. Company Expense Settings
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_company_settings (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            block_duplicate_receipts TINYINT(1) NOT NULL DEFAULT 0,
            require_finance_review TINYINT(1) NOT NULL DEFAULT 1,
            sync_project_actual_cost TINYINT(1) NOT NULL DEFAULT 1,
            mileage_unit ENUM('KM', 'MILE') NOT NULL DEFAULT 'KM',
            default_mileage_rate DECIMAL(10,4) NOT NULL DEFAULT 12.0000,
            default_per_diem_rate DECIMAL(10,2) NOT NULL DEFAULT 1500.00,
            migrated_inr TINYINT(1) NOT NULL DEFAULT 1,
            updated_by INT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_exp_comp_settings (organization_id, company_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await ensureColumn("expense_company_settings", "migrated_inr", "TINYINT(1) NOT NULL DEFAULT 0");

    // 2. Expense Categories
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_categories (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(120) NOT NULL,
            code VARCHAR(32) NOT NULL,
            gl_account_code VARCHAR(50) NULL,
            description VARCHAR(255) NULL,
            category_type ENUM('STANDARD', 'MILEAGE', 'PER_DIEM') NOT NULL DEFAULT 'STANDARD',
            requires_receipt TINYINT(1) NOT NULL DEFAULT 1,
            receipt_threshold_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            default_per_transaction_limit DECIMAL(12,2) NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_exp_cat_comp (organization_id, company_id, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Allowance Policies & Limits
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_allowance_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            description VARCHAR(255) NULL,
            category_id INT NULL,
            currency VARCHAR(10) NOT NULL DEFAULT 'INR',
            period_type ENUM('PER_CLAIM', 'DAILY', 'MONTHLY', 'QUARTERLY', 'YEARLY') NOT NULL DEFAULT 'MONTHLY',
            limit_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            per_transaction_limit DECIMAL(12,2) NULL,
            allow_mileage TINYINT(1) NOT NULL DEFAULT 0,
            mileage_rate_per_unit DECIMAL(10,4) NULL,
            mileage_unit ENUM('KM', 'MILE') NOT NULL DEFAULT 'KM',
            allow_per_diem TINYINT(1) NOT NULL DEFAULT 0,
            per_diem_daily_rate DECIMAL(10,2) NULL,
            require_receipt_above DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            effective_from DATE NULL,
            effective_to DATE NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_exp_pol_comp (organization_id, company_id, is_active),
            FOREIGN KEY (category_id) REFERENCES expense_categories(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Policy Eligibility Targeting
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_policy_eligibility (
            id INT AUTO_INCREMENT PRIMARY KEY,
            policy_id INT NOT NULL,
            target_type ENUM('ALL', 'DEPARTMENT', 'USER_TYPE', 'DESIGNATION', 'USER') NOT NULL DEFAULT 'ALL',
            target_id INT NULL,
            target_text VARCHAR(150) NULL,
            override_limit_amount DECIMAL(12,2) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_epe_policy (policy_id),
            INDEX idx_epe_target (target_type, target_id),
            FOREIGN KEY (policy_id) REFERENCES expense_allowance_policies(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. FX Rates
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_fx_rates (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            from_currency VARCHAR(10) NOT NULL,
            to_currency VARCHAR(10) NOT NULL,
            rate DECIMAL(14,6) NOT NULL DEFAULT 1.000000,
            effective_date DATE NULL,
            updated_by INT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_fx_pair (organization_id, company_id, from_currency, to_currency)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Approval Rules
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_approval_rules (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            description VARCHAR(255) NULL,
            priority_order INT NOT NULL DEFAULT 100,
            conditions_json JSON NULL,
            steps_json JSON NOT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_ear_comp (organization_id, company_id, is_active, priority_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Reimbursement Batches
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_reimbursement_batches (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            batch_code VARCHAR(40) NOT NULL UNIQUE,
            payment_method ENUM('BANK_TRANSFER', 'PAYROLL', 'CHECK', 'CORPORATE_CARD', 'CASH') NOT NULL DEFAULT 'BANK_TRANSFER',
            currency VARCHAR(10) NOT NULL DEFAULT 'INR',
            total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            claim_count INT NOT NULL DEFAULT 0,
            status ENUM('DRAFT', 'PROCESSING', 'PAID', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
            payment_reference VARCHAR(120) NULL,
            notes TEXT NULL,
            created_by INT NULL,
            paid_by INT NULL,
            paid_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_erb_comp (organization_id, company_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Expense Claims Header
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_claims (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            claim_code VARCHAR(40) NOT NULL UNIQUE,
            user_id INT NOT NULL,
            department_id INT NULL,
            title VARCHAR(200) NOT NULL,
            description TEXT NULL,
            base_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
            total_base_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            approved_base_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            status ENUM('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED', 'FINANCE_REVIEW', 'APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
            current_step_order INT NOT NULL DEFAULT 0,
            matched_rule_id INT NULL,
            has_policy_warnings TINYINT(1) NOT NULL DEFAULT 0,
            has_duplicate_flags TINYINT(1) NOT NULL DEFAULT 0,
            policy_summary_json JSON NULL,
            reimbursement_status ENUM('UNPAID', 'SCHEDULED', 'PROCESSING', 'PAID', 'FAILED') NOT NULL DEFAULT 'UNPAID',
            reimbursement_batch_id INT NULL,
            payment_method ENUM('BANK_TRANSFER', 'PAYROLL', 'CHECK', 'CORPORATE_CARD', 'CASH') NULL,
            payment_reference VARCHAR(120) NULL,
            paid_at DATETIME NULL,
            paid_by INT NULL,
            submitted_at DATETIME NULL,
            approved_at DATETIME NULL,
            rejected_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            deleted_at TIMESTAMP NULL,
            INDEX idx_ec_comp_status (organization_id, company_id, status),
            INDEX idx_ec_user (user_id, status),
            INDEX idx_ec_reimb (organization_id, company_id, reimbursement_status),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (reimbursement_batch_id) REFERENCES expense_reimbursement_batches(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Multi-Line Expense Claim Items
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_claim_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            claim_id INT NOT NULL,
            line_number INT NOT NULL DEFAULT 1,
            line_type ENUM('STANDARD', 'MILEAGE', 'PER_DIEM') NOT NULL DEFAULT 'STANDARD',
            expense_date DATE NOT NULL,
            category_id INT NOT NULL,
            project_id INT NULL,
            task_id INT NULL,
            is_billable TINYINT(1) NOT NULL DEFAULT 0,
            merchant_name VARCHAR(150) NULL,
            description VARCHAR(500) NOT NULL,
            currency VARCHAR(10) NOT NULL DEFAULT 'INR',
            amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            fx_rate DECIMAL(14,6) NOT NULL DEFAULT 1.000000,
            base_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            distance_units DECIMAL(10,2) NULL,
            distance_unit ENUM('KM', 'MILE') NULL,
            rate_applied DECIMAL(10,4) NULL,
            per_diem_days DECIMAL(6,2) NULL,
            origin_location VARCHAR(150) NULL,
            destination_location VARCHAR(150) NULL,
            policy_id INT NULL,
            policy_warning TEXT NULL,
            is_over_limit TINYINT(1) NOT NULL DEFAULT 0,
            duplicate_flag ENUM('NONE', 'EXACT_FILE', 'POSSIBLE_METADATA', 'OVERRIDDEN') NOT NULL DEFAULT 'NONE',
            duplicate_details_json JSON NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_eci_claim (claim_id),
            INDEX idx_eci_proj (project_id),
            INDEX idx_eci_task (task_id),
            INDEX idx_eci_date_amt (expense_date, amount),
            FOREIGN KEY (claim_id) REFERENCES expense_claims(id) ON DELETE CASCADE,
            FOREIGN KEY (category_id) REFERENCES expense_categories(id) ON DELETE RESTRICT,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
            FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Receipts
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_receipts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            claim_id INT NULL,
            claim_item_id INT NULL,
            uploaded_by INT NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(500) NOT NULL,
            mime_type VARCHAR(100) NULL,
            file_size BIGINT DEFAULT 0,
            sha256_hash CHAR(64) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_er_hash (organization_id, sha256_hash),
            INDEX idx_er_claim (claim_id),
            INDEX idx_er_item (claim_item_id),
            FOREIGN KEY (claim_id) REFERENCES expense_claims(id) ON DELETE CASCADE,
            FOREIGN KEY (claim_item_id) REFERENCES expense_claim_items(id) ON DELETE SET NULL,
            FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Materialized Approval Chain Steps
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_approval_steps (
            id INT AUTO_INCREMENT PRIMARY KEY,
            claim_id INT NOT NULL,
            step_order INT NOT NULL,
            step_label VARCHAR(120) NULL,
            approver_type ENUM('REPORTING_MANAGER', 'DEPARTMENT_HEAD', 'PROJECT_MANAGER', 'FINANCE_REVIEWER', 'USER_TYPE', 'SPECIFIC_USER') NOT NULL,
            assigned_user_id INT NULL,
            assigned_user_type_id INT NULL,
            status ENUM('PENDING', 'ACTIVE', 'APPROVED', 'REJECTED', 'CLARIFICATION_REQUESTED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
            acted_by INT NULL,
            acted_at DATETIME NULL,
            comment TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_eas_claim (claim_id, step_order),
            INDEX idx_eas_assignee (assigned_user_id, status),
            FOREIGN KEY (claim_id) REFERENCES expense_claims(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. Claim Audit History & Clarification Thread
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_audit_history (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            claim_id INT NOT NULL,
            actor_id INT NOT NULL,
            action_type ENUM('CREATED', 'UPDATED', 'SUBMITTED', 'STEP_APPROVED', 'FINANCE_APPROVED', 'REJECTED', 'CLARIFICATION_REQUESTED', 'CLARIFICATION_REPLIED', 'RESUBMITTED', 'DUPLICATE_OVERRIDDEN', 'MARKED_PROCESSING', 'MARKED_PAID', 'EXPORTED', 'CANCELLED') NOT NULL,
            step_order INT NULL,
            comment TEXT NULL,
            metadata_json JSON NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_eah_claim (claim_id, created_at),
            FOREIGN KEY (claim_id) REFERENCES expense_claims(id) ON DELETE CASCADE,
            FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Finance Accounting Export History
    await db.execute(`
        CREATE TABLE IF NOT EXISTS expense_exports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            export_format ENUM('CSV', 'XLSX', 'ERP_JOURNAL_CSV', 'JSON') NOT NULL DEFAULT 'CSV',
            record_count INT NOT NULL DEFAULT 0,
            total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            exported_by INT NOT NULL,
            filters_json JSON NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_ee_comp (organization_id, company_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure column defaults are INR on pre-existing tables & migrate previously seeded USD defaults once
    try {
        await db.execute("ALTER TABLE companies MODIFY COLUMN default_currency VARCHAR(10) DEFAULT 'INR'");
        await db.execute("ALTER TABLE expense_allowance_policies MODIFY COLUMN currency VARCHAR(10) NOT NULL DEFAULT 'INR'");
        await db.execute("ALTER TABLE expense_claims MODIFY COLUMN base_currency VARCHAR(10) NOT NULL DEFAULT 'INR'");
        await db.execute("ALTER TABLE expense_claim_items MODIFY COLUMN currency VARCHAR(10) NOT NULL DEFAULT 'INR'");
        await db.execute("ALTER TABLE expense_reimbursement_batches MODIFY COLUMN currency VARCHAR(10) NOT NULL DEFAULT 'INR'");
        await db.execute("ALTER TABLE expense_company_settings MODIFY COLUMN default_mileage_rate DECIMAL(10,4) NOT NULL DEFAULT 12.0000, MODIFY COLUMN default_per_diem_rate DECIMAL(10,2) NOT NULL DEFAULT 1500.00");

        // Also catch any company that was created with default_currency = 'USD' before expense_company_settings existed
        await db.execute(
            `UPDATE companies c
             LEFT JOIN expense_company_settings s ON s.company_id = c.id
             SET c.default_currency = 'INR'
             WHERE (c.default_currency IS NULL OR c.default_currency = 'USD')
               AND (s.id IS NULL OR s.migrated_inr = 0)`
        );

        const [unmigrated] = await db.execute(
            "SELECT organization_id, company_id FROM expense_company_settings WHERE migrated_inr = 0"
        );
        for (const row of unmigrated) {
            const orgId = row.organization_id;
            const compId = row.company_id;
            await db.execute(
                "UPDATE companies SET default_currency = 'INR' WHERE id = ? AND (default_currency IS NULL OR default_currency = 'USD')",
                [compId]
            );
            await db.execute(
                `UPDATE expense_company_settings
                 SET default_mileage_rate = IF(default_mileage_rate = 0.4500, 12.0000, default_mileage_rate),
                     default_per_diem_rate = IF(default_per_diem_rate = 65.00, 1500.00, default_per_diem_rate),
                     migrated_inr = 1
                 WHERE organization_id = ? AND company_id = ?`,
                [orgId, compId]
            );
            await db.execute(
                `UPDATE expense_allowance_policies
                 SET currency = 'INR',
                     limit_amount = IF(limit_amount = 2000.00 AND name = 'Standard Employee Expense Allowance', 25000.00, limit_amount),
                     per_transaction_limit = IF(per_transaction_limit = 750.00 AND name = 'Standard Employee Expense Allowance', 10000.00, per_transaction_limit),
                     mileage_rate_per_unit = IF(mileage_rate_per_unit = 0.4500, 12.0000, mileage_rate_per_unit),
                     per_diem_daily_rate = IF(per_diem_daily_rate = 65.00, 1500.00, per_diem_daily_rate),
                     require_receipt_above = IF(require_receipt_above = 25.00, 500.00, require_receipt_above)
                 WHERE organization_id = ? AND company_id = ? AND currency = 'USD'`,
                [orgId, compId]
            );
            await db.execute(
                `UPDATE expense_categories
                 SET default_per_transaction_limit = CASE code
                     WHEN 'TRV' THEN IF(default_per_transaction_limit = 2500.00, 50000.00, default_per_transaction_limit)
                     WHEN 'LDG' THEN IF(default_per_transaction_limit = 1500.00, 25000.00, default_per_transaction_limit)
                     WHEN 'MEL' THEN IF(default_per_transaction_limit = 250.00, 5000.00, default_per_transaction_limit)
                     WHEN 'MIL' THEN IF(default_per_transaction_limit = 500.00, 10000.00, default_per_transaction_limit)
                     WHEN 'PDM' THEN IF(default_per_transaction_limit = 1000.00, 20000.00, default_per_transaction_limit)
                     WHEN 'SFT' THEN IF(default_per_transaction_limit = 1000.00, 25000.00, default_per_transaction_limit)
                     WHEN 'OFC' THEN IF(default_per_transaction_limit = 500.00, 10000.00, default_per_transaction_limit)
                     WHEN 'CLI' THEN IF(default_per_transaction_limit = 1000.00, 20000.00, default_per_transaction_limit)
                     ELSE default_per_transaction_limit END,
                     receipt_threshold_amount = CASE code
                     WHEN 'MEL' THEN IF(receipt_threshold_amount = 25.00, 500.00, receipt_threshold_amount)
                     WHEN 'OFC' THEN IF(receipt_threshold_amount = 15.00, 300.00, receipt_threshold_amount)
                     ELSE receipt_threshold_amount END
                 WHERE organization_id = ? AND company_id = ?`,
                [orgId, compId]
            );
            await db.execute(
                `DELETE FROM expense_fx_rates
                 WHERE organization_id = ? AND company_id = ? AND to_currency = 'USD'
                   AND from_currency IN ('EUR', 'GBP', 'INR', 'AED', 'SGD', 'CAD', 'AUD')`,
                [orgId, compId]
            );
            await db.execute(
                "UPDATE expense_claims SET base_currency = 'INR' WHERE organization_id = ? AND company_id = ? AND base_currency = 'USD'",
                [orgId, compId]
            );
            await db.execute(
                `UPDATE expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 SET eci.currency = 'INR'
                 WHERE ec.organization_id = ? AND ec.company_id = ? AND eci.currency = 'USD'`,
                [orgId, compId]
            );
            await db.execute(
                "UPDATE expense_reimbursement_batches SET currency = 'INR' WHERE organization_id = ? AND company_id = ? AND currency = 'USD'",
                [orgId, compId]
            );
            await ensureCompanyExpenseDefaults(orgId, compId);
        }
    } catch (migErr) {
        console.warn("[Expense Model] INR migration notice:", migErr.message);
    }

    // Seed defaults for Company 1 so out-of-the-box experience works immediately
    await ensureCompanyExpenseDefaults(1, 1);

    console.log("[Expenses] Tables initialized and verified.");
};

const generateClaimCode = async (organizationId = 1) => {
    const year = new Date().getFullYear();
    const prefix = `EXP-${year}-`;
    const [rows] = await db.execute(
        `SELECT claim_code FROM expense_claims
         WHERE organization_id = ? AND claim_code LIKE ?
         ORDER BY id DESC LIMIT 1`,
        [organizationId, `${prefix}%`]
    );
    let nextNum = 1;
    if (rows.length > 0) {
        const tail = parseInt(String(rows[0].claim_code).replace(prefix, ""), 10);
        if (!isNaN(tail)) nextNum = tail + 1;
    }
    return `${prefix}${String(nextNum).padStart(4, "0")}`;
};

const generateBatchCode = async (organizationId = 1) => {
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const prefix = `PAY-${ymd}-`;
    const [rows] = await db.execute(
        `SELECT batch_code FROM expense_reimbursement_batches
         WHERE organization_id = ? AND batch_code LIKE ?
         ORDER BY id DESC LIMIT 1`,
        [organizationId, `${prefix}%`]
    );
    let nextNum = 1;
    if (rows.length > 0) {
        const tail = parseInt(String(rows[0].batch_code).replace(prefix, ""), 10);
        if (!isNaN(tail)) nextNum = tail + 1;
    }
    return `${prefix}${String(nextNum).padStart(3, "0")}`;
};

module.exports = {
    initExpenseTables,
    ensureCompanyExpenseDefaults,
    ensureColumn,
    safeJsonParse,
    generateClaimCode,
    generateBatchCode
};
