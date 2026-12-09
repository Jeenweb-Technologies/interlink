const db = require("../config/db.js");

const safeJsonParse = (val, fallback = null) => {
    if (val === null || val === undefined || val === "") return fallback;
    if (typeof val === "object") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

/**
 * Initialize Reporting & Analytics tables (export audit logs & scheduled reports).
 */
const initAnalyticsTables = async () => {
    // 1. Report Export Audit Logs
    await db.execute(`
        CREATE TABLE IF NOT EXISTS report_export_logs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NULL,
            username VARCHAR(255) NULL,
            device_id VARCHAR(255) NULL,
            dashboard_key ENUM('work', 'projects', 'tasks', 'tickets', 'documents', 'time', 'expenses', 'performance') NOT NULL,
            export_format ENUM('CSV', 'XLSX', 'PDF') NOT NULL,
            filters_json JSON NULL,
            row_count INT NOT NULL DEFAULT 0,
            status ENUM('SUCCESS', 'DENIED') NOT NULL DEFAULT 'SUCCESS',
            denial_reason VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_rel_org_comp_time (organization_id, company_id, created_at),
            INDEX idx_rel_user_time (user_id, created_at),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Scheduled Reports
    await db.execute(`
        CREATE TABLE IF NOT EXISTS scheduled_reports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            dashboard_key ENUM('work', 'projects', 'tasks', 'tickets', 'documents', 'time', 'expenses', 'performance') NOT NULL,
            export_format ENUM('CSV', 'XLSX', 'PDF') NOT NULL DEFAULT 'PDF',
            filters_json JSON NULL,
            frequency ENUM('DAILY', 'WEEKLY', 'MONTHLY') NOT NULL DEFAULT 'WEEKLY',
            day_of_week TINYINT NULL,
            day_of_month TINYINT NULL,
            run_time_utc TIME NOT NULL DEFAULT '08:00:00',
            recipient_user_ids_json JSON NOT NULL,
            created_by INT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            last_run_at DATETIME NULL,
            next_run_at DATETIME NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_sr_due (is_active, next_run_at),
            INDEX idx_sr_org_comp (organization_id, company_id, is_active),
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Scheduled Report Run History
    await db.execute(`
        CREATE TABLE IF NOT EXISTS scheduled_report_runs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            scheduled_report_id INT NOT NULL,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            status ENUM('SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED') NOT NULL DEFAULT 'SUCCESS',
            recipient_count INT NOT NULL DEFAULT 0,
            delivered_count INT NOT NULL DEFAULT 0,
            error_message TEXT NULL,
            started_at DATETIME NOT NULL,
            completed_at DATETIME NULL,
            INDEX idx_srr_sched (scheduled_report_id, started_at),
            FOREIGN KEY (scheduled_report_id) REFERENCES scheduled_reports(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    console.log("[Analytics] Tables initialized and verified.");
};

module.exports = {
    initAnalyticsTables,
    safeJsonParse
};
