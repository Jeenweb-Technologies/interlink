const db = require("../config/db.js");

const createUserDevicesTable = async () => {
    const query = `
        CREATE TABLE IF NOT EXISTS user_devices (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          device_id VARCHAR(255) NOT NULL,
          status ENUM('pending', 'approved', 'revoked', 'rejected') DEFAULT 'pending',
          submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          approved_by INT NULL,
          approved_at TIMESTAMP NULL,
          closed_at TIMESTAMP NULL,
          closed_by INT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
          FOREIGN KEY (closed_by) REFERENCES users(id) ON DELETE SET NULL
        )
    `;
    await db.execute(query);
    try {
        await db.execute(`
            ALTER TABLE user_devices
            MODIFY COLUMN status ENUM('pending', 'approved', 'revoked', 'rejected') DEFAULT 'pending'
        `);
    } catch (err) {
        console.warn("Note: Could not alter user_devices status enum:", err.message);
    }
    console.log("User devices table ready");
};

// Get the current approved active device for login check (optionally matched by specific deviceId)
const getApprovedDevice = async (userId, deviceId = null) => {
    let query = `
        SELECT * FROM user_devices
        WHERE user_id = ? AND status = 'approved' AND closed_at IS NULL
    `;
    const params = [userId];
    if (deviceId) {
        query += ` AND device_id = ?`;
        params.push(String(deviceId).trim());
    }
    query += ` ORDER BY approved_at DESC, id DESC LIMIT 1`;
    const [rows] = await db.execute(query, params);
    return rows[0];
};

// Get any pending active device for a user (optionally matched by specific deviceId)
const getPendingDevice = async (userId, deviceId = null) => {
    let query = `
        SELECT * FROM user_devices
        WHERE user_id = ? AND status = 'pending' AND closed_at IS NULL
    `;
    const params = [userId];
    if (deviceId) {
        query += ` AND device_id = ?`;
        params.push(String(deviceId).trim());
    }
    query += ` ORDER BY submitted_at DESC, id DESC LIMIT 1`;
    const [rows] = await db.execute(query, params);
    return rows[0];
};

// Insert or update a pending device (prevent duplicate active pending rows)
const createPendingDevice = async (userId, deviceId) => {
    const cleanDeviceId = String(deviceId).trim();

    // Check if an active pending row already exists for this user and device
    const checkQuery = `
        SELECT id FROM user_devices
        WHERE user_id = ? AND device_id = ? AND status = 'pending' AND closed_at IS NULL
        LIMIT 1
    `;
    const [existing] = await db.execute(checkQuery, [userId, cleanDeviceId]);
    if (existing.length > 0) {
        await db.execute(
            `UPDATE user_devices SET submitted_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [existing[0].id]
        );
        return existing[0];
    }

    const query = `
        INSERT INTO user_devices (user_id, device_id, status)
        VALUES (?, ?, 'pending')
    `;
    const [result] = await db.execute(query, [userId, cleanDeviceId]);
    return result;
};

// Approve a device
const approveDevice = async (deviceRowId, adminId) => {
    // 1. Find the user_id for this device
    const [rows] = await db.execute('SELECT user_id, device_id FROM user_devices WHERE id = ?', [deviceRowId]);
    if (rows.length > 0) {
        const userId = rows[0].user_id;

        // 2. Revoke all other active devices for this user
        const revokeQuery = `
            UPDATE user_devices
            SET status = 'revoked', closed_at = NOW(), closed_by = ?
            WHERE user_id = ? AND id != ? AND closed_at IS NULL
        `;
        await db.execute(revokeQuery, [adminId, userId, deviceRowId]);
    }

    // 3. Approve this device
    const query = `
        UPDATE user_devices
        SET status = 'approved', approved_by = ?, approved_at = NOW(), closed_at = NULL, closed_by = NULL
        WHERE id = ?
    `;
    const [result] = await db.execute(query, [adminId, deviceRowId]);
    return result;
};

// Revoke a specific device
const revokeDevice = async (deviceRowId, adminId) => {
    const query = `
        UPDATE user_devices
        SET status = 'revoked', closed_at = NOW(), closed_by = ?
        WHERE id = ?
    `;
    const [result] = await db.execute(query, [adminId, deviceRowId]);
    return result;
};

// Reject a pending device request
const rejectDevice = async (deviceRowId, adminId) => {
    const query = `
        UPDATE user_devices
        SET status = 'rejected', closed_at = NOW(), closed_by = ?
        WHERE id = ? AND status = 'pending' AND closed_at IS NULL
    `;
    try {
        const [result] = await db.execute(query, [adminId, deviceRowId]);
        return result;
    } catch (error) {
        if (error?.code === "WARN_DATA_TRUNCATED" || error?.errno === 1265) {
            await db.execute(`
                ALTER TABLE user_devices
                MODIFY COLUMN status ENUM('pending', 'approved', 'revoked', 'rejected') DEFAULT 'pending'
            `);
            const [result] = await db.execute(query, [adminId, deviceRowId]);
            return result;
        }
        throw error;
    }
};

// Revoke all active devices for a user
const revokeAllActiveDevices = async (userId, adminId) => {
    const query = `
        UPDATE user_devices
        SET status = 'revoked', closed_at = NOW(), closed_by = ?
        WHERE user_id = ? AND closed_at IS NULL
    `;
    const [result] = await db.execute(query, [adminId, userId]);
    return result;
};

// Get all device history for a specific user
const getDeviceHistoryForUser = async (userId) => {
    const query = `
        SELECT
            d.*,
            approver.name AS approved_by_name,
            closer.name AS closed_by_name
        FROM user_devices d
        LEFT JOIN users approver ON approver.id = d.approved_by
        LEFT JOIN users closer ON closer.id = d.closed_by
        WHERE d.user_id = ?
        ORDER BY d.submitted_at DESC, d.id DESC
    `;
    const [rows] = await db.execute(query, [userId]);
    return rows;
};

// Get the authoritative device summary for a user (never leaks another user's device)
const getUserDeviceSummary = async (userId) => {
    const approved = await getApprovedDevice(userId);
    if (approved) {
        let approvedByName = null;
        if (approved.approved_by) {
            const [approverRows] = await db.execute("SELECT name FROM users WHERE id = ?", [approved.approved_by]);
            approvedByName = approverRows[0]?.name || null;
        }
        return {
            device_id: approved.device_id,
            device_status: "approved",
            active_device: { ...approved, approved_by_name: approvedByName },
            pending_device: null
        };
    }

    const pending = await getPendingDevice(userId);
    if (pending) {
        return {
            device_id: null,
            device_status: "pending",
            active_device: null,
            pending_device: pending
        };
    }

    const [latestRows] = await db.execute(
        `SELECT * FROM user_devices WHERE user_id = ? ORDER BY submitted_at DESC, id DESC LIMIT 1`,
        [userId]
    );
    const latest = latestRows[0] || null;
    if (latest && (latest.status === "revoked" || latest.status === "rejected")) {
        return {
            device_id: null,
            device_status: latest.status,
            active_device: null,
            pending_device: null
        };
    }

    return {
        device_id: null,
        device_status: null,
        active_device: null,
        pending_device: null
    };
};

// Get all device history across all users (scoped by organization and company)
const getAllDeviceHistory = async (organizationId = null, companyId = null) => {
    let query = `
        SELECT
            d.*,
            u.name AS user_name,
            u.email AS user_email,
            approver.name AS approved_by_name,
            closer.name AS closed_by_name
        FROM user_devices d
        JOIN users u ON u.id = d.user_id
        LEFT JOIN users approver ON approver.id = d.approved_by
        LEFT JOIN users closer ON closer.id = d.closed_by
    `;
    const params = [];
    if (organizationId && companyId) {
        query += ` WHERE u.organization_id = ? AND u.company_id = ?`;
        params.push(organizationId, companyId);
    } else if (companyId) {
        query += ` WHERE u.company_id = ?`;
        params.push(companyId);
    }
    query += ` ORDER BY d.submitted_at DESC`;
    const [rows] = await db.execute(query, params);
    return rows;
};

// Get all pending devices across all users (scoped by organization and company)
const getPendingDevicesAllUsers = async (organizationId = null, companyId = null) => {
    let query = `
        SELECT
            d.*,
            u.name AS user_name,
            u.email AS user_email
        FROM user_devices d
        JOIN users u ON u.id = d.user_id
        WHERE d.status = 'pending' AND d.closed_at IS NULL
    `;
    const params = [];
    if (organizationId && companyId) {
        query += ` AND u.organization_id = ? AND u.company_id = ?`;
        params.push(organizationId, companyId);
    } else if (companyId) {
        query += ` AND u.company_id = ?`;
        params.push(companyId);
    }
    query += ` ORDER BY d.submitted_at DESC`;
    const [rows] = await db.execute(query, params);
    return rows;
};

module.exports = {
    createUserDevicesTable,
    getApprovedDevice,
    getPendingDevice,
    createPendingDevice,
    approveDevice,
    rejectDevice,
    revokeDevice,
    revokeAllActiveDevices,
    getDeviceHistoryForUser,
    getUserDeviceSummary,
    getAllDeviceHistory,
    getPendingDevicesAllUsers
};
