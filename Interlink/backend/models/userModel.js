const db = require("../config/db.js");

const ensureEmailAndMobileNullableNonUnique = async () => {
    await db.execute(`ALTER TABLE users MODIFY COLUMN email VARCHAR(150) DEFAULT NULL`);
    await db.execute(`ALTER TABLE users MODIFY COLUMN mob_no VARCHAR(20) DEFAULT NULL`);

    const [emailUniqueIdx] = await db.execute(
        `SHOW INDEX FROM users WHERE Column_name = 'email' AND Non_unique = 0`
    );
    for (const idx of emailUniqueIdx) {
        await db.execute(`ALTER TABLE users DROP INDEX \`${idx.Key_name}\``);
    }

    const [mobUniqueIdx] = await db.execute(
        `SHOW INDEX FROM users WHERE Column_name = 'mob_no' AND Non_unique = 0`
    );
    for (const idx of mobUniqueIdx) {
        await db.execute(`ALTER TABLE users DROP INDEX \`${idx.Key_name}\``);
    }
};

const createUsersTable = async () => {

    const query = `
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            username VARCHAR(50) NOT NULL UNIQUE,
            email VARCHAR(150) DEFAULT NULL,
            password VARCHAR(255) NOT NULL,
            role VARCHAR(50) DEFAULT 'user',
            organization_id INT DEFAULT 1,
            company_id INT DEFAULT 1,
            user_type_id INT DEFAULT NULL,
            mob_no VARCHAR(20) DEFAULT NULL,
            date_of_join DATE DEFAULT NULL,
            device_verification_required BOOLEAN DEFAULT TRUE,
            device_id VARCHAR(255) DEFAULT NULL,
            modules JSON DEFAULT NULL,
            sidebar_preferences JSON DEFAULT NULL,
            active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ON UPDATE CURRENT_TIMESTAMP
        )
    `;

    await db.execute(query);

    const columnsToEnsure = [
        {
            name: 'user_type_id',
            query: 'ALTER TABLE users ADD COLUMN user_type_id INT DEFAULT NULL'
        },
        {
            name: 'mob_no',
            query: 'ALTER TABLE users ADD COLUMN mob_no VARCHAR(20) DEFAULT NULL'
        },
        {
            name: 'date_of_join',
            query: 'ALTER TABLE users ADD COLUMN date_of_join DATE DEFAULT NULL'
        },
        {
            name: 'device_verification_required',
            query: 'ALTER TABLE users ADD COLUMN device_verification_required BOOLEAN DEFAULT TRUE'
        },
        {
            name: 'username',
            query: 'ALTER TABLE users ADD COLUMN username VARCHAR(50) DEFAULT NULL'
        },
        {
            name: 'active',
            query: 'ALTER TABLE users ADD COLUMN active BOOLEAN DEFAULT TRUE'
        },
        {
            name: 'organization_id',
            query: 'ALTER TABLE users ADD COLUMN organization_id INT DEFAULT 1'
        },
        {
            name: 'company_id',
            query: 'ALTER TABLE users ADD COLUMN company_id INT DEFAULT 1'
        },
        {
            name: 'department_id',
            query: 'ALTER TABLE users ADD COLUMN department_id INT DEFAULT NULL'
        },
        {
            name: 'designation',
            query: 'ALTER TABLE users ADD COLUMN designation VARCHAR(150) DEFAULT NULL'
        },
        {
            name: 'manager_id',
            query: 'ALTER TABLE users ADD COLUMN manager_id INT DEFAULT NULL'
        },
        {
            name: 'employee_code',
            query: 'ALTER TABLE users ADD COLUMN employee_code VARCHAR(50) DEFAULT NULL'
        },
        {
            name: 'sidebar_preferences',
            query: 'ALTER TABLE users ADD COLUMN sidebar_preferences JSON DEFAULT NULL'
        }
    ];

    for (const column of columnsToEnsure) {
        const [rows] = await db.execute(`SHOW COLUMNS FROM users LIKE '${column.name}'`);
        if (rows.length === 0) {
            await db.execute(column.query);
        }
    }

    // Migrate global username unique index to composite (organization_id, username) so different orgs can reuse usernames
    try {
        await db.execute(`
            UPDATE users
            SET username = CONCAT('user_', id)
            WHERE username IS NULL OR username = ''
        `);

        const [legacyIdx] = await db.execute(`SHOW INDEX FROM users WHERE Key_name = 'username'`);
        if (legacyIdx.length > 0) {
            await db.execute(`ALTER TABLE users DROP INDEX username`);
        }

        const [compositeIdx] = await db.execute(`SHOW INDEX FROM users WHERE Key_name = 'uq_org_username'`);
        if (compositeIdx.length === 0) {
            await db.execute(`ALTER TABLE users ADD UNIQUE INDEX uq_org_username (organization_id, username)`);
        }
    } catch (e) {
        console.warn("Could not ensure uq_org_username index:", e.message);
    }

    // Ensure email and mob_no are nullable and have no unique indexes
    try {
        await ensureEmailAndMobileNullableNonUnique();
    } catch (e) {
        console.warn("Could not update email/mob_no nullability or drop unique indexes:", e.message);
    }

    console.log("Users table ready");
};

const initUserModel = async () => {
    await createUsersTable();
};

const createUser = async (
    name,
    username,
    email,
    hashedPassword,
    userTypeId = null,
    mobNo = null,
    dateOfJoin = null,
    deviceVerificationRequired = true,
    active = true,
    role = 'user',
    organizationId = 1,
    companyId = 1,
    departmentId = null,
    designation = null,
    managerId = null,
    employeeCode = null
) => {

    const query = `
        INSERT INTO users
        (name, username, email, password, user_type_id, mob_no, date_of_join, device_verification_required, active, role, organization_id, company_id, department_id, designation, manager_id, employee_code)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const params = [
        name,
        username,
        email,
        hashedPassword,
        userTypeId,
        mobNo,
        dateOfJoin,
        deviceVerificationRequired ? 1 : 0,
        active ? 1 : 0,
        role,
        organizationId,
        companyId,
        departmentId || null,
        designation ? designation.trim() : null,
        managerId ? parseInt(managerId, 10) : null,
        employeeCode ? employeeCode.trim() : null
    ];

    try {
        const [result] = await db.execute(query, params);
        return result;
    } catch (err) {
        const msg = String(err?.sqlMessage || err?.message || "").toLowerCase();
        const isEmailOrMobConstraint =
            (err?.code === "ER_DUP_ENTRY" || err?.errno === 1062 || err?.code === "ER_BAD_NULL_ERROR" || err?.errno === 1048) &&
            (msg.includes("email") || msg.includes("mob_no"));

        if (isEmailOrMobConstraint) {
            await ensureEmailAndMobileNullableNonUnique();
            const [retryResult] = await db.execute(query, params);
            return retryResult;
        }
        throw err;
    }
};

const findUserByEmail = async (email, excludeUserId = null) => {
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail) return null;

    let query = `SELECT * FROM users WHERE email = ?`;
    const params = [cleanEmail];
    if (excludeUserId !== null && excludeUserId !== undefined) {
        query += ` AND id != ?`;
        params.push(Number(excludeUserId));
    }
    query += ` LIMIT 1`;

    const [rows] = await db.execute(query, params);
    return rows[0] || null;
};

const findUserByUsername = async (username) => {
    const query = `
        SELECT * FROM users
        WHERE username = ? OR email = ?
        LIMIT 1
    `;

    const [rows] = await db.execute(query, [username, username]);
    return rows[0];
};

const findUserByUsernameInOrg = async (username, organizationId) => {
    const query = `
        SELECT * FROM users
        WHERE (username = ? OR email = ?)
          AND organization_id = ?
        LIMIT 1
    `;

    const [rows] = await db.execute(query, [username, username, organizationId]);
    return rows[0];
};

const findUserByMobile = async (mobNo, excludeUserId = null) => {
    const cleanMob = String(mobNo || "").trim();
    if (!cleanMob) return null;

    let query = `SELECT id, name, username FROM users WHERE mob_no = ?`;
    const params = [cleanMob];
    if (excludeUserId !== null && excludeUserId !== undefined) {
        query += ` AND id != ?`;
        params.push(Number(excludeUserId));
    }
    query += ` LIMIT 1`;

    const [rows] = await db.execute(query, params);
    return rows[0] || null;
};

const getAllUsers = async (includeInactive = false, organizationId = null, companyId = null) => {
    let whereClauses = [];
    let params = [];

    if (!includeInactive) {
        whereClauses.push('u.active = TRUE');
    }
    if (organizationId) {
        whereClauses.push('u.organization_id = ?');
        params.push(organizationId);
    }
    if (companyId) {
        whereClauses.push('(u.company_id = ? OR u.id IN (SELECT user_id FROM user_companies WHERE company_id = ?))');
        params.push(companyId, companyId);
    }

    const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const query = `
        SELECT 
            u.id, u.name, u.username, u.email,
            u.user_type_id, u.mob_no, u.date_of_join, u.device_verification_required,
            u.designation, u.manager_id, mgr.name AS manager_name, u.employee_code,
            ut.type_name AS user_type_name, u.active, u.organization_id, u.company_id
        FROM users u
        LEFT JOIN user_types ut ON u.user_type_id = ut.id
        LEFT JOIN users mgr ON u.manager_id = mgr.id
        ${whereSQL}
        ORDER BY u.id DESC
    `;

    const [rows] = await db.execute(query, params);
    return rows;
};

const updateUserProfile = async (userId, name, email, mob_no) => {
    const query = `UPDATE users SET name = ?, email = ?, mob_no = ? where id = ?`;

    const [result] = await db.execute(query, [
        name,
        email,
        mob_no,
        userId
    ]);

    return result;
};

const updateUserPassword = async (userId, hashedPassword) => {
    const [result] = await db.execute(
        `UPDATE users SET password = ? WHERE id = ?`,
        [hashedPassword, userId]
    );
    return result;
};

const getUserById = async (id) => {
    const query = `SELECT * FROM users WHERE id = ?`;
    const [rows] = await db.execute(query, [id]);
    return rows[0];
};

const toggleUserActive = async (id, active) => {
    const query = `UPDATE users SET active = ? WHERE id = ?`;
    const [result] = await db.execute(query, [active ? 1 : 0, id]);
    return result;
};

const getUserSidebarPreferences = async (userId) => {
    const [rows] = await db.execute(
        `SELECT sidebar_preferences FROM users WHERE id = ? LIMIT 1`,
        [userId]
    );
    if (!rows.length || !rows[0].sidebar_preferences) return null;
    const raw = rows[0].sidebar_preferences;
    if (typeof raw === "string") {
        try {
            return JSON.parse(raw);
        } catch {
            return null;
        }
    }
    return raw;
};

const updateUserSidebarPreferences = async (userId, preferences) => {
    const payload = preferences ? JSON.stringify(preferences) : null;
    const [result] = await db.execute(
        `UPDATE users SET sidebar_preferences = ? WHERE id = ?`,
        [payload, userId]
    );
    return result;
};

module.exports = {
    initUserModel,
    createUsersTable,
    createUser,
    findUserByEmail,
    findUserByUsername,
    findUserByUsernameInOrg,
    findUserByMobile,
    getAllUsers,
    updateUserProfile,
    updateUserPassword,
    getUserById,
    toggleUserActive,
    getUserSidebarPreferences,
    updateUserSidebarPreferences
};