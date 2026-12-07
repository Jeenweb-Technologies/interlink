const db = require("../config/db.js");

const safeJsonParse = (value, fallback = null) => {
    if (value === null || value === undefined || value === "") return fallback;
    if (typeof value === "object") return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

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
        if (!String(err.message || "").includes("Duplicate column name")) {
            console.warn(`[Performance] ensureColumn ${tableName}.${columnName}:`, err.message);
        }
    }
};

const hasColumn = async (tableName, columnName) => {
    const [rows] = await db.execute(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = ?
           AND COLUMN_NAME = ?`,
        [tableName, columnName]
    );
    return rows.length > 0;
};

const recreateIfLegacyAndEmpty = async (tableName, legacyColumn) => {
    try {
        if (!(await hasColumn(tableName, legacyColumn))) return;
        const [cntRows] = await db.execute(`SELECT COUNT(*) AS cnt FROM \`${tableName}\``);
        if (Number(cntRows[0]?.cnt || 0) === 0) {
            await db.execute("SET FOREIGN_KEY_CHECKS = 0");
            await db.execute(`DROP TABLE IF EXISTS \`${tableName}\``);
            await db.execute("SET FOREIGN_KEY_CHECKS = 1");
            console.log(`[Performance] Upgraded empty legacy table ${tableName}.`);
        }
    } catch (err) {
        try { await db.execute("SET FOREIGN_KEY_CHECKS = 1"); } catch (_) {}
        console.warn(`[Performance] recreateIfLegacyAndEmpty ${tableName}:`, err.message);
    }
};

const initPerformanceTables = async () => {
    // Safely upgrade empty legacy draft tables if present from earlier schema iterations
    await recreateIfLegacyAndEmpty("perf_learning_goals", "skill_id");
    await recreateIfLegacyAndEmpty("perf_development_plans", "employee_id");
    await recreateIfLegacyAndEmpty("perf_goal_checkins", "status_at_checkin");
    await recreateIfLegacyAndEmpty("perf_goals", "owner_id");
    await recreateIfLegacyAndEmpty("perf_review_cycles", "self_deadline");

    // 1. Retention, Anonymity & Employee Access Policy
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            default_anonymity_mode ENUM('ANONYMOUS_TO_SUBJECT', 'DOUBLE_BLIND_AGGREGATE', 'NAMED') NOT NULL DEFAULT 'ANONYMOUS_TO_SUBJECT',
            min_anonymous_responses INT NOT NULL DEFAULT 3,
            default_disclosure_timing ENUM('IMMEDIATE_ON_SUBMIT', 'ON_MANAGER_RELEASE', 'AFTER_CYCLE_LOCK') NOT NULL DEFAULT 'ON_MANAGER_RELEASE',
            retention_months INT NOT NULL DEFAULT 60,
            post_retention_action ENUM('ARCHIVE_READONLY', 'ANONYMIZE_COMMENTS', 'PURGE_SENSITIVE_NOTES') NOT NULL DEFAULT 'ARCHIVE_READONLY',
            allow_employee_export BOOLEAN NOT NULL DEFAULT TRUE,
            require_employee_acknowledgement BOOLEAN NOT NULL DEFAULT TRUE,
            former_employee_access_days INT NOT NULL DEFAULT 30,
            hide_calibration_notes_from_employee BOOLEAN NOT NULL DEFAULT TRUE,
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_perf_policy_org_comp (organization_id, company_id),
            FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure columns on perf_policies if table pre-existed from an earlier schema
    await ensureColumn("perf_policies", "default_anonymity_mode", "ENUM('ANONYMOUS_TO_SUBJECT', 'DOUBLE_BLIND_AGGREGATE', 'NAMED') NOT NULL DEFAULT 'ANONYMOUS_TO_SUBJECT'");
    await ensureColumn("perf_policies", "min_anonymous_responses", "INT NOT NULL DEFAULT 3");
    await ensureColumn("perf_policies", "default_disclosure_timing", "ENUM('IMMEDIATE_ON_SUBMIT', 'ON_MANAGER_RELEASE', 'AFTER_CYCLE_LOCK') NOT NULL DEFAULT 'ON_MANAGER_RELEASE'");
    await ensureColumn("perf_policies", "retention_months", "INT NOT NULL DEFAULT 60");
    await ensureColumn("perf_policies", "post_retention_action", "ENUM('ARCHIVE_READONLY', 'ANONYMOIZE_COMMENTS', 'PURGE_SENSITIVE_NOTES') NOT NULL DEFAULT 'ARCHIVE_READONLY'");
    await ensureColumn("perf_policies", "allow_employee_export", "BOOLEAN NOT NULL DEFAULT TRUE");
    await ensureColumn("perf_policies", "require_employee_acknowledgement", "BOOLEAN NOT NULL DEFAULT TRUE");
    await ensureColumn("perf_policies", "former_employee_access_days", "INT NOT NULL DEFAULT 30");
    await ensureColumn("perf_policies", "hide_calibration_notes_from_employee", "BOOLEAN NOT NULL DEFAULT TRUE");

    // 2. KPI Library
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_kpi_library (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            code VARCHAR(50) NOT NULL,
            name VARCHAR(150) NOT NULL,
            description TEXT NULL,
            category VARCHAR(80) NOT NULL DEFAULT 'Delivery',
            department_id INT NULL,
            unit_type ENUM('PERCENT', 'CURRENCY', 'COUNT', 'SCORE', 'HOURS', 'BOOLEAN') NOT NULL DEFAULT 'PERCENT',
            direction ENUM('HIGHER_IS_BETTER', 'LOWER_IS_BETTER', 'TARGET_RANGE') NOT NULL DEFAULT 'HIGHER_IS_BETTER',
            default_target DECIMAL(14,2) NOT NULL DEFAULT 100.00,
            calculation_formula VARCHAR(255) NULL,
            data_source ENUM('MANUAL', 'TASKS', 'TIMESHEETS', 'TICKETS') NOT NULL DEFAULT 'MANUAL',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_kpi_org_comp (organization_id, company_id, is_active),
            INDEX idx_kpi_dept (department_id),
            FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Competencies / Skills Catalog
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_competencies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(120) NOT NULL,
            category ENUM('CORE', 'LEADERSHIP', 'TECHNICAL', 'FUNCTIONAL') NOT NULL DEFAULT 'CORE',
            description TEXT NULL,
            proficiency_scale_json JSON NULL,
            department_id INT NULL,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_comp_org_comp (organization_id, company_id, is_active),
            FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Review Templates
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_review_templates (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            description TEXT NULL,
            rating_scale_json JSON NOT NULL,
            sections_json JSON NOT NULL,
            allow_self_assessment BOOLEAN NOT NULL DEFAULT TRUE,
            allow_peer_feedback BOOLEAN NOT NULL DEFAULT TRUE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tpl_org_comp (organization_id, company_id, is_active),
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure columns on perf_review_templates if table pre-existed
    await ensureColumn("perf_review_templates", "allow_self_assessment", "BOOLEAN NOT NULL DEFAULT TRUE");
    await ensureColumn("perf_review_templates", "allow_peer_feedback", "BOOLEAN NOT NULL DEFAULT TRUE");

    // 5. Goals & OKRs
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_goals (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            parent_goal_id INT NULL,
            goal_type ENUM('OBJECTIVE', 'KEY_RESULT', 'KPI_TARGET') NOT NULL DEFAULT 'OBJECTIVE',
            title VARCHAR(255) NOT NULL,
            description TEXT NULL,
            owner_user_id INT NOT NULL,
            department_id INT NULL,
            kpi_id INT NULL,
            period_label VARCHAR(40) NOT NULL DEFAULT '2026-Q4',
            start_date DATE NULL,
            end_date DATE NULL,
            metric_unit VARCHAR(30) NOT NULL DEFAULT '%',
            baseline_value DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            target_value DECIMAL(14,2) NOT NULL DEFAULT 100.00,
            current_value DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            progress_pct DECIMAL(5,2) NOT NULL DEFAULT 0.00,
            weight_pct DECIMAL(5,2) NOT NULL DEFAULT 100.00,
            status ENUM('DRAFT', 'ON_TRACK', 'AT_RISK', 'BEHIND', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'ON_TRACK',
            visibility ENUM('PUBLIC', 'DEPARTMENT', 'PRIVATE') NOT NULL DEFAULT 'PUBLIC',
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_goal_org_comp_period (organization_id, company_id, period_label),
            INDEX idx_goal_owner (owner_user_id, status),
            INDEX idx_goal_parent (parent_goal_id),
            FOREIGN KEY (parent_goal_id) REFERENCES perf_goals(id) ON DELETE SET NULL,
            FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
            FOREIGN KEY (kpi_id) REFERENCES perf_kpi_library(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Goal Check-ins
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_goal_checkins (
            id INT AUTO_INCREMENT PRIMARY KEY,
            goal_id INT NOT NULL,
            user_id INT NOT NULL,
            previous_value DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            new_value DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            progress_pct DECIMAL(5,2) NOT NULL DEFAULT 0.00,
            confidence_level ENUM('HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'HIGH',
            note TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_gci_goal (goal_id, created_at),
            FOREIGN KEY (goal_id) REFERENCES perf_goals(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Review Cycles
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_review_cycles (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            cycle_type ENUM('ANNUAL', 'SEMI_ANNUAL', 'QUARTERLY', 'PROBATION') NOT NULL DEFAULT 'QUARTERLY',
            template_id INT NULL,
            scope_type ENUM('COMPANY', 'DEPARTMENTS') NOT NULL DEFAULT 'COMPANY',
            scope_department_ids_json JSON NULL,
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            self_review_deadline DATE NULL,
            peer_feedback_deadline DATE NULL,
            manager_review_deadline DATE NULL,
            calibration_deadline DATE NULL,
            anonymity_mode ENUM('ANONYMOUS_TO_SUBJECT', 'DOUBLE_BLIND_AGGREGATE', 'NAMED') NOT NULL DEFAULT 'ANONYMOUS_TO_SUBJECT',
            min_anonymous_responses INT NOT NULL DEFAULT 3,
            disclosure_timing ENUM('IMMEDIATE_ON_SUBMIT', 'ON_MANAGER_RELEASE', 'AFTER_CYCLE_LOCK') NOT NULL DEFAULT 'ON_MANAGER_RELEASE',
            status ENUM('DRAFT', 'ACTIVE', 'CALIBRATION', 'RELEASED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_cycle_org_comp (organization_id, company_id, status),
            FOREIGN KEY (template_id) REFERENCES perf_review_templates(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Performance Reviews (Self + Manager + Calibration + Retention)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_reviews (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            cycle_id INT NOT NULL,
            employee_id INT NOT NULL,
            manager_id INT NULL,
            department_id INT NULL,
            status ENUM('NOT_STARTED', 'SELF_IN_PROGRESS', 'SELF_SUBMITTED', 'MANAGER_IN_PROGRESS', 'CALIBRATION', 'RELEASED', 'ACKNOWLEDGED') NOT NULL DEFAULT 'NOT_STARTED',
            self_ratings_json JSON NULL,
            self_summary TEXT NULL,
            self_submitted_at DATETIME NULL,
            manager_ratings_json JSON NULL,
            manager_summary TEXT NULL,
            private_manager_notes TEXT NULL,
            hr_confidential_notes TEXT NULL,
            calculated_score DECIMAL(5,2) NULL,
            calibrated_score DECIMAL(5,2) NULL,
            final_rating_label VARCHAR(80) NULL,
            released_to_employee BOOLEAN NOT NULL DEFAULT FALSE,
            released_at DATETIME NULL,
            acknowledged_at DATETIME NULL,
            employee_acknowledgement_comment TEXT NULL,
            legal_hold BOOLEAN NOT NULL DEFAULT FALSE,
            retained_until DATE NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cycle_employee (cycle_id, employee_id),
            INDEX idx_rev_org_comp_cycle (organization_id, company_id, cycle_id),
            INDEX idx_rev_manager (manager_id, status),
            INDEX idx_rev_employee (employee_id, status),
            FOREIGN KEY (cycle_id) REFERENCES perf_review_cycles(id) ON DELETE CASCADE,
            FOREIGN KEY (employee_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE SET NULL,
            FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Peer Feedback Requests
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_feedback_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            cycle_id INT NULL,
            subject_user_id INT NOT NULL,
            requester_user_id INT NOT NULL,
            reviewer_user_id INT NOT NULL,
            relationship_type ENUM('PEER', 'UPWARD', 'CROSS_FUNCTIONAL') NOT NULL DEFAULT 'PEER',
            anonymity_mode ENUM('ANONYMOUS_TO_SUBJECT', 'DOUBLE_BLIND_AGGREGATE', 'NAMED') NOT NULL DEFAULT 'ANONYMOUS_TO_SUBJECT',
            status ENUM('PENDING', 'SUBMITTED', 'DECLINED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
            due_date DATE NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_fbr_reviewer (reviewer_user_id, status),
            INDEX idx_fbr_subject (subject_user_id, cycle_id),
            FOREIGN KEY (cycle_id) REFERENCES perf_review_cycles(id) ON DELETE SET NULL,
            FOREIGN KEY (subject_user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (requester_user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Feedback Entries (360° + Continuous Feedback)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_feedback_entries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            request_id INT NULL,
            cycle_id INT NULL,
            subject_user_id INT NOT NULL,
            author_user_id INT NOT NULL,
            feedback_type ENUM('PEER_360', 'CONTINUOUS_PRAISE', 'CONTINUOUS_COACHING', 'CHECKIN_NOTE') NOT NULL DEFAULT 'CONTINUOUS_PRAISE',
            anonymity_mode ENUM('ANONYMOUS_TO_SUBJECT', 'DOUBLE_BLIND_AGGREGATE', 'NAMED') NOT NULL DEFAULT 'NAMED',
            visibility_scope ENUM('SUBJECT_AND_MANAGER', 'MANAGER_ONLY', 'PRIVATE_TO_AUTHOR') NOT NULL DEFAULT 'SUBJECT_AND_MANAGER',
            ratings_json JSON NULL,
            strengths TEXT NULL,
            growth_areas TEXT NULL,
            is_disclosed_to_subject BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_fbe_subject (subject_user_id, cycle_id),
            INDEX idx_fbe_author (author_user_id),
            FOREIGN KEY (request_id) REFERENCES perf_feedback_requests(id) ON DELETE SET NULL,
            FOREIGN KEY (cycle_id) REFERENCES perf_review_cycles(id) ON DELETE SET NULL,
            FOREIGN KEY (subject_user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. 1:1 Check-ins
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_one_on_one_checkins (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            employee_id INT NOT NULL,
            manager_id INT NOT NULL,
            scheduled_at DATETIME NOT NULL,
            status ENUM('SCHEDULED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
            employee_talking_points_json JSON NULL,
            manager_notes TEXT NULL,
            private_manager_notes TEXT NULL,
            action_items_json JSON NULL,
            mood_score TINYINT NULL,
            meeting_id INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_1on1_emp (employee_id, scheduled_at),
            INDEX idx_1on1_mgr (manager_id, scheduled_at),
            FOREIGN KEY (employee_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. User Skills / Competency Profile
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_user_skills (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            competency_id INT NOT NULL,
            self_level TINYINT NOT NULL DEFAULT 1,
            manager_level TINYINT NULL,
            target_level TINYINT NOT NULL DEFAULT 3,
            evidence_notes TEXT NULL,
            verified_by INT NULL,
            verified_at DATETIME NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_user_competency (user_id, competency_id),
            INDEX idx_usk_org_comp (organization_id, company_id, user_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (competency_id) REFERENCES perf_competencies(id) ON DELETE CASCADE,
            FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Development Plans (IDP)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_development_plans (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            manager_id INT NULL,
            review_id INT NULL,
            title VARCHAR(180) NOT NULL,
            period_label VARCHAR(40) NOT NULL DEFAULT '2026',
            career_aspiration TEXT NULL,
            status ENUM('DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_idp_user (user_id, status),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE SET NULL,
            FOREIGN KEY (review_id) REFERENCES perf_reviews(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. Learning Goals inside Development Plans
    await db.execute(`
        CREATE TABLE IF NOT EXISTS perf_learning_goals (
            id INT AUTO_INCREMENT PRIMARY KEY,
            plan_id INT NOT NULL,
            user_id INT NOT NULL,
            competency_id INT NULL,
            title VARCHAR(200) NOT NULL,
            description TEXT NULL,
            activity_type ENUM('COURSE', 'MENTORSHIP', 'PROJECT', 'CERTIFICATION', 'READING') NOT NULL DEFAULT 'COURSE',
            resource_url VARCHAR(500) NULL,
            target_date DATE NULL,
            progress_pct TINYINT NOT NULL DEFAULT 0,
            status ENUM('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED') NOT NULL DEFAULT 'NOT_STARTED',
            completion_evidence TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_lg_plan (plan_id, status),
            FOREIGN KEY (plan_id) REFERENCES perf_development_plans(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (competency_id) REFERENCES perf_competencies(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    console.log("[Performance] All 14 performance management tables verified and ready.");
};

/**
 * Lazily seed baseline policy, starter KPIs, competencies, and default review template
 * for an organization/company so the module is immediately usable without manual SQL scripts.
 */
const ensurePerformanceDefaults = async (organizationId = 1, companyId = 1, actorUserId = null) => {
    const [existingPolicy] = await db.execute(
        "SELECT id FROM perf_policies WHERE company_id = ? LIMIT 1",
        [companyId]
    );
    if (existingPolicy.length === 0) {
        await db.execute(
            `INSERT IGNORE INTO perf_policies (
                organization_id, company_id, default_anonymity_mode, min_anonymous_responses,
                default_disclosure_timing, retention_months, post_retention_action,
                allow_employee_export, require_employee_acknowledgement, former_employee_access_days,
                hide_calibration_notes_from_employee, updated_by
            ) VALUES (?, ?, 'ANONYMOUS_TO_SUBJECT', 3, 'ON_MANAGER_RELEASE', 60, 'ARCHIVE_READONLY', 1, 1, 30, 1, ?)`,
            [organizationId, companyId, actorUserId]
        );
    }

    const [kpiRows] = await db.execute(
        "SELECT id FROM perf_kpi_library WHERE organization_id = ? AND company_id = ? LIMIT 1",
        [organizationId, companyId]
    );
    if (kpiRows.length === 0) {
        const defaultKpis = [
            ["KPI-DEL-01", "On-Time Milestone Delivery", "Percentage of committed project tasks delivered on or before due date.", "Delivery", "PERCENT", "HIGHER_IS_BETTER", 90, "(On-Time Tasks / Total Due Tasks) * 100", "TASKS"],
            ["KPI-SUP-01", "SLA Compliance Rate", "Percentage of assigned tickets resolved within SLA target window.", "Customer & Support", "PERCENT", "HIGHER_IS_BETTER", 95, "(SLA Met Tickets / Resolved Tickets) * 100", "TICKETS"],
            ["KPI-OPS-01", "Billable Utilization Rate", "Ratio of approved billable hours to total logged working hours.", "Operations", "PERCENT", "HIGHER_IS_BETTER", 80, "(Approved Billable Hours / Total Hours) * 100", "TIMESHEETS"],
            ["KPI-QUA-01", "Rework / Defect Escape Rate", "Percentage of deliverables requiring post-review rework.", "Quality", "PERCENT", "LOWER_IS_BETTER", 5, "(Rework Items / Total Deliverables) * 100", "MANUAL"]
        ];
        for (const k of defaultKpis) {
            await db.execute(
                `INSERT INTO perf_kpi_library (
                    organization_id, company_id, code, name, description, category,
                    unit_type, direction, default_target, calculation_formula, data_source, created_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [organizationId, companyId, ...k, actorUserId]
            );
        }
    }

    const [compRows] = await db.execute(
        "SELECT id FROM perf_competencies WHERE organization_id = ? AND company_id = ? LIMIT 1",
        [organizationId, companyId]
    );
    if (compRows.length === 0) {
        const scale = JSON.stringify({
            1: "Foundational — Requires close guidance",
            2: "Developing — Applies with periodic support",
            3: "Proficient — Consistently delivers independently",
            4: "Advanced — Mentors peers and drives improvements",
            5: "Expert — Sets org-wide standards and strategy"
        });
        const defaultComps = [
            ["Execution & Ownership", "CORE", "Takes accountability for outcomes, anticipates risks, and delivers reliably."],
            ["Cross-Functional Collaboration", "CORE", "Communicates clearly across teams and aligns stakeholders constructively."],
            ["Technical / Domain Craft", "TECHNICAL", "Applies deep domain expertise, quality standards, and continuous improvement."],
            ["Problem Solving & Judgment", "FUNCTIONAL", "Breaks down ambiguity using data and sound trade-offs."],
            ["Coaching & People Leadership", "LEADERSHIP", "Develops others, delegates effectively, and fosters psychological safety."]
        ];
        for (const [name, category, description] of defaultComps) {
            await db.execute(
                `INSERT INTO perf_competencies (
                    organization_id, company_id, name, category, description, proficiency_scale_json
                ) VALUES (?, ?, ?, ?, ?, ?)`,
                [organizationId, companyId, name, category, description, scale]
            );
        }
    }

    const [tplRows] = await db.execute(
        "SELECT id FROM perf_review_templates WHERE organization_id = ? AND company_id = ? LIMIT 1",
        [organizationId, companyId]
    );
    if (tplRows.length === 0) {
        const ratingScale = JSON.stringify([
            { score: 1, label: "Needs Significant Improvement" },
            { score: 2, label: "Developing / Below Expectations" },
            { score: 3, label: "Meets Expectations" },
            { score: 4, label: "Exceeds Expectations" },
            { score: 5, label: "Outstanding / Role Model" }
        ]);
        const sections = JSON.stringify([
            { key: "goals", title: "Goal & KPI Attainment", weight: 50, type: "RATING_AND_COMMENT", prompt: "Evaluate delivery against committed objectives and KPIs." },
            { key: "competencies", title: "Core Competencies", weight: 35, type: "COMPETENCY_RATINGS", prompt: "Assess behavioral and technical competencies." },
            { key: "values", title: "Collaboration & Values", weight: 15, type: "RATING_AND_COMMENT", prompt: "Evaluate teamwork, initiative, and adherence to company values." }
        ]);
        await db.execute(
            `INSERT INTO perf_review_templates (
                organization_id, company_id, name, description, rating_scale_json, sections_json,
                allow_self_assessment, allow_peer_feedback, is_active, created_by
            ) VALUES (?, ?, 'Standard Quarterly & Annual Review', 'Balanced 50% Goals / 35% Competencies / 15% Values appraisal template.', ?, ?, 1, 1, 1, ?)`,
            [organizationId, companyId, ratingScale, sections, actorUserId]
        );
    }
};

module.exports = {
    safeJsonParse,
    initPerformanceTables,
    ensurePerformanceDefaults
};
