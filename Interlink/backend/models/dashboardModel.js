const db = require("../config/db.js");

const initDashboardTables = async () => {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS user_dashboard_preferences (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            layout_json JSON NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_user_dash_pref (user_id, organization_id, company_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    console.log("[Dashboard] Preferences table verified and ready.");
};

const getUserDashboardPreferences = async (userId, organizationId = 1, companyId = 1) => {
    const [rows] = await db.execute(
        `SELECT layout_json, updated_at
         FROM user_dashboard_preferences
         WHERE user_id = ? AND organization_id = ? AND company_id = ?
         LIMIT 1`,
        [userId, organizationId, companyId]
    );
    if (!rows.length) return null;

    const raw = rows[0].layout_json;
    let parsed = null;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            parsed = null;
        }
    } else if (raw && typeof raw === "object") {
        parsed = raw;
    }

    return parsed ? { layout: parsed, updated_at: rows[0].updated_at } : null;
};

const upsertUserDashboardPreferences = async (userId, organizationId = 1, companyId = 1, layoutJson) => {
    const serialized = JSON.stringify(layoutJson);
    await db.execute(
        `INSERT INTO user_dashboard_preferences (user_id, organization_id, company_id, layout_json)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            layout_json = VALUES(layout_json),
            updated_at = CURRENT_TIMESTAMP`,
        [userId, organizationId, companyId, serialized]
    );
    return layoutJson;
};

const deleteUserDashboardPreferences = async (userId, organizationId = 1, companyId = 1) => {
    await db.execute(
        `DELETE FROM user_dashboard_preferences
         WHERE user_id = ? AND organization_id = ? AND company_id = ?`,
        [userId, organizationId, companyId]
    );
};

module.exports = {
    initDashboardTables,
    getUserDashboardPreferences,
    upsertUserDashboardPreferences,
    deleteUserDashboardPreferences
};
