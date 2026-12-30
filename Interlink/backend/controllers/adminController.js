const bcrypt = require("bcryptjs");
const db = require("../config/db.js");

const {
    createUser,
    getUserById,
    toggleUserActive,
    findUserByEmail,
    findUserByMobile
} = require("../models/userModel.js");
const { assignUserDepartment, assignUserDepartments } = require("../models/departmentModel.js");
const { assignUserCompanies, getUserCompanyIds } = require("../models/companyModel.js");

const {
    approveDevice,
    rejectDevice,
    revokeAllActiveDevices,
    getAllDeviceHistory,
    getDeviceHistoryForUser,
    getPendingDevicesAllUsers
} = require("../models/deviceModel.js");
const { getAllAuditLogs, createAuditLog, logRequestAudit } = require("../models/auditLogModel.js");
const { getEnabledModulesForOrg } = require("../services/moduleService.js");
const { ALL_MODULE_KEYS } = require("../config/moduleRegistry.js");

const handleUserWriteError = (res, error, context = "User Operation") => {
    console.log(`${context} Error:`, error);

    if (error?.code === "ER_DUP_ENTRY" || error?.errno === 1062) {
        const msg = String(error.sqlMessage || error.message || "").toLowerCase();
        if (msg.includes("email")) {
            return res.status(409).json({
                success: false,
                message: "Email is already registered to another user"
            });
        }
        if (msg.includes("uq_org_username") || msg.includes("username")) {
            return res.status(409).json({
                success: false,
                message: "Username is already taken in this organization"
            });
        }
        if (msg.includes("mob_no")) {
            return res.status(409).json({
                success: false,
                message: "Mobile number is already registered to another user"
            });
        }
        return res.status(409).json({
            success: false,
            message: "A user with these details already exists"
        });
    }

    if (error?.code === "ER_DATA_TOO_LONG") {
        return res.status(400).json({
            success: false,
            message: "One or more fields exceed the maximum allowed length"
        });
    }

    return res.status(500).json({ success: false, message: "Server Error" });
};

const fetchUsers = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const isSuper = req.user?.role === "super_admin" || req.user?.role === "super admin" || req.user?.role === "developer";

        const includeInactive = req.query.includeInactive === 'true';
        let whereClauses = [];
        let params = [];

        if (!includeInactive) {
            whereClauses.push('u.active = TRUE');
        }

        if (!isSuper) {
            whereClauses.push('u.organization_id = ?');
            params.push(organizationId);
            whereClauses.push('u.company_id = ?');
            params.push(companyId);
        } else if (req.headers["x-company-id"] || req.headers["company-id"]) {
            whereClauses.push('u.company_id = ?');
            params.push(companyId);
        }

        const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        // Fetch users along with their active device status, department, designation, and reporting manager
        const query = `
            SELECT 
                u.id, u.name, u.username, u.email, u.mob_no, u.role, u.organization_id, u.company_id,
                u.designation, u.manager_id, mgr.name AS manager_name, u.employee_code,
                d.status AS device_status, ut.type_name, u.user_type_id,
                d.device_id, u.device_verification_required, u.active,
                DATE_FORMAT(u.date_of_join, '%Y-%m-%d') AS date_of_join,
                u.department_id, dept.department_name
            FROM users u
            LEFT JOIN user_devices d ON d.id = (
                SELECT id FROM user_devices
                WHERE user_id = u.id AND closed_at IS NULL
                ORDER BY CASE WHEN status = 'approved' THEN 1 WHEN status = 'pending' THEN 2 ELSE 3 END, approved_at DESC, submitted_at DESC, id DESC
                LIMIT 1
            )
            LEFT JOIN user_types ut ON u.user_type_id = ut.id
            LEFT JOIN departments dept ON u.department_id = dept.id
            LEFT JOIN users mgr ON u.manager_id = mgr.id
            ${whereSQL}
            ORDER BY u.id DESC
        `;
        const [users] = await db.execute(query, params);

        // Fetch user companies mapping
        let userCompsMap = {};
        try {
            const [userCompsRows] = await db.execute(`
                SELECT uc.user_id, uc.company_id, c.name AS company_name
                FROM user_companies uc
                JOIN companies c ON uc.company_id = c.id
            `);
            userCompsRows.forEach((r) => {
                if (!userCompsMap[r.user_id]) userCompsMap[r.user_id] = [];
                userCompsMap[r.user_id].push({ id: r.company_id, name: r.company_name });
            });
        } catch (_) {}

        // Fetch user departments mapping (for multi-department support)
        let userDeptsMap = {};
        try {
            const [userDeptsRows] = await db.execute(`
                SELECT ud.user_id, ud.department_id, d.department_name
                FROM user_departments ud
                JOIN departments d ON ud.department_id = d.id
                ORDER BY d.department_name ASC
            `);
            userDeptsRows.forEach((r) => {
                if (!userDeptsMap[r.user_id]) userDeptsMap[r.user_id] = [];
                userDeptsMap[r.user_id].push({ id: r.department_id, name: r.department_name });
            });
        } catch (_) {}

        const enhancedUsers = users.map((u) => {
            const userDepts = userDeptsMap[u.id] || (u.department_id && u.department_name ? [{ id: u.department_id, name: u.department_name }] : []);
            return {
                ...u,
                designation: u.designation || null,
                departments: userDepts,
                department_ids: userDepts.map(d => d.id),
                department_names: userDepts.map(d => d.name).join(", "),
                allowed_companies: userCompsMap[u.id] || (u.company_id ? [{ id: u.company_id }] : [])
            };
        });

        return res.status(200).json({
            success: true,
            users: enhancedUsers
        });

    } catch (error) {
        console.log("Fetch Users Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const createUserByAdmin = async (req, res) => {
    try {
        const {
            name,
            username,
            email,
            password,
            userTypeId,
            mobNo,
            dateOfJoin,
            deviceVerificationRequired,
            role,
            departmentId,
            departmentIds,
            designation,
            managerId,
            manager_id,
            employeeCode,
            employee_code,
            companyId,
            companyIds
        } = req.body;

        const cleanName = String(name || "").trim();
        const cleanUsername = String(username || "").trim();
        const cleanEmail = email ? String(email).trim() || null : null;

        if (!cleanName || !cleanUsername || !password) {
            return res.status(400).json({ success: false, message: "Name, username and password are required" });
        }

        const cleanMobNo = mobNo ? String(mobNo).trim() : null;
        if (cleanMobNo && !/^\d{10}$/.test(cleanMobNo)) {
            return res.status(400).json({ success: false, message: "Mobile number must be exactly 10 digits" });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        const organizationId = req.user?.organization_id || 1;
        const resolvedCompanyId = companyId
            ? parseInt(companyId, 10)
            : (Array.isArray(companyIds) && companyIds.length > 0 ? parseInt(companyIds[0], 10) : (req.user?.company_id || 1));
        
        // Multi-department handling
        const resolvedDeptIds = Array.isArray(departmentIds) && departmentIds.length > 0
            ? departmentIds.map(d => parseInt(d, 10)).filter(d => !isNaN(d) && d > 0)
            : (departmentId ? [parseInt(departmentId, 10)].filter(d => !isNaN(d) && d > 0) : []);
        const parsedDeptId = resolvedDeptIds.length > 0 ? resolvedDeptIds[0] : null;
        const cleanDesignation = designation ? designation.trim() : null;
        const rawManagerId = managerId !== undefined ? managerId : manager_id;
        const parsedManagerId = rawManagerId ? parseInt(rawManagerId, 10) : null;
        const rawEmpCode = employeeCode !== undefined ? employeeCode : employee_code;
        const cleanEmpCode = rawEmpCode ? String(rawEmpCode).trim() : null;

        const newUser = await createUser(
            cleanName,
            cleanUsername,
            cleanEmail,
            hashedPassword,
            userTypeId || null,
            cleanMobNo,
            dateOfJoin || null,
            typeof deviceVerificationRequired === 'boolean' ? deviceVerificationRequired : true,
            true,
            role || 'user',
            organizationId,
            resolvedCompanyId,
            parsedDeptId,
            cleanDesignation,
            parsedManagerId,
            cleanEmpCode
        );

        if (newUser.insertId) {
            // Assign company access permissions
            const targetCompanyIds = Array.isArray(companyIds) && companyIds.length > 0
                ? companyIds
                : [resolvedCompanyId];
            try {
                await assignUserCompanies(newUser.insertId, targetCompanyIds);
            } catch (compErr) {
                console.warn("Failed to sync user_companies junction:", compErr.message);
            }

            // Sync user departments junction
            if (resolvedDeptIds.length > 0) {
                try {
                    await assignUserDepartments(newUser.insertId, resolvedDeptIds, 'USER');
                } catch (deptErr) {
                    console.warn("Failed to sync user_departments junction:", deptErr.message);
                }
            }
        }

        const adminDeviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';
        await createAuditLog(
            req.user?.id,
            req.user?.name || req.user?.username || 'Unknown',
            adminDeviceId,
            'User Master',
            'created',
            null,
            {
                id: newUser.insertId,
                name: cleanName,
                username: cleanUsername,
                email: cleanEmail,
                designation: cleanDesignation,
                user_type_id: userTypeId || null,
                mob_no: cleanMobNo,
                date_of_join: dateOfJoin || null,
                device_verification_required: deviceVerificationRequired,
                role: role || 'user',
                company_id: companyId,
                department_id: parsedDeptId,
                department_ids: resolvedDeptIds
            },
            null,
            resolvedCompanyId,
            organizationId
        );

        return res.status(201).json({ success: true, message: "User created successfully", userId: newUser.insertId });
    } catch (error) {
        return handleUserWriteError(res, error, "Create User");
    }
};

const approveDeviceController = async (req, res) => {
    try {
        const { deviceRowId } = req.params;
        const adminId = req.user.id;

        // Fetch device info before approval for the log
        const [deviceRows] = await db.execute(
            `SELECT ud.device_id, ud.user_id, u.username, u.name AS user_name, u.company_id, u.organization_id
             FROM user_devices ud
             JOIN users u ON u.id = ud.user_id
             WHERE ud.id = ?`,
            [deviceRowId]
        );
        const deviceInfo = deviceRows[0] || {};

        await approveDevice(deviceRowId, adminId);

        const adminDeviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';
        await createAuditLog(
            adminId,
            req.user?.name || req.user?.username || 'Unknown',
            adminDeviceId,
            'Device Management',
            'approved',
            { status: 'pending', device_id: deviceInfo.device_id, user: deviceInfo.user_name },
            { status: 'approved', device_id: deviceInfo.device_id, user: deviceInfo.user_name, approved_by: req.user?.name },
            null,
            deviceInfo.company_id || req.user?.company_id || null,
            deviceInfo.organization_id || req.user?.organization_id || 1
        );

        return res.status(200).json({ success: true, message: "Device approved successfully" });
    } catch (error) {
        console.log("Approve Device Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const rejectDeviceController = async (req, res) => {
    try {
        const { deviceRowId } = req.params;
        const adminId = req.user.id;

        const [deviceRows] = await db.execute(
            `SELECT ud.id, ud.device_id, ud.user_id, ud.status, ud.closed_at, u.username, u.name AS user_name, u.company_id, u.organization_id
             FROM user_devices ud
             JOIN users u ON u.id = ud.user_id
             WHERE ud.id = ?`,
            [deviceRowId]
        );
        const deviceInfo = deviceRows[0];
        if (!deviceInfo) {
            return res.status(404).json({ success: false, message: "Device request not found" });
        }
        if (deviceInfo.status !== "pending" || deviceInfo.closed_at !== null) {
            return res.status(400).json({ success: false, message: "Device request is no longer pending" });
        }

        const result = await rejectDevice(deviceRowId, adminId);
        if (!result || result.affectedRows === 0) {
            return res.status(400).json({ success: false, message: "Device request is no longer pending" });
        }

        const adminDeviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';
        await createAuditLog(
            adminId,
            req.user?.name || req.user?.username || 'Unknown',
            adminDeviceId,
            'Device Management',
            'rejected',
            { status: 'pending', device_id: deviceInfo.device_id, user: deviceInfo.user_name },
            { status: 'rejected', device_id: deviceInfo.device_id, user: deviceInfo.user_name, rejected_by: req.user?.name },
            null,
            deviceInfo.company_id || req.user?.company_id || null,
            deviceInfo.organization_id || req.user?.organization_id || 1
        );

        return res.status(200).json({ success: true, message: "Device request rejected" });
    } catch (error) {
        console.log("Reject Device Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const revokeDeviceController = async (req, res) => {
    try {
        const { userId } = req.params;
        const adminId = req.user.id;
        const targetUser = await getUserById(userId);

        await revokeAllActiveDevices(userId, adminId);

        await logRequestAudit(
            req,
            'Device Management',
            'revoked',
            { user_id: Number(userId), user: targetUser?.name || targetUser?.username || String(userId), status: 'approved' },
            { user_id: Number(userId), user: targetUser?.name || targetUser?.username || String(userId), status: 'revoked', revoked_by: req.user?.name || req.user?.username },
            { companyId: targetUser?.company_id || req.user?.company_id || null, organizationId: targetUser?.organization_id || req.user?.organization_id || 1 }
        );

        return res.status(200).json({ success: true, message: "Device revoked successfully" });
    } catch (error) {
        console.log("Revoke Device Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};


const fetchAuditLogs = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const isSuper = req.user?.role === "super_admin" || req.user?.role === "super admin" || req.user?.role === "developer";

        const logs = await getAllDeviceHistory(isSuper ? null : organizationId, isSuper ? null : companyId);
        return res.status(200).json({ success: true, logs });
    } catch (error) {
        console.log("Fetch Audit Logs Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const fetchUserAuditLogs = async (req, res) => {
    try {
        const { userId } = req.params;
        const logs = await getDeviceHistoryForUser(userId);
        return res.status(200).json({ success: true, logs });
    } catch (error) {
        console.log("Fetch User Audit Logs Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const fetchActivityLogs = async (req, res) => {
    try {
        const roleLower = String(req.user.role || "").toLowerCase();
        const isSuper = ["super admin", "super_admin", "developer"].includes(roleLower);
        const isAdmin = ["admin", "super admin", "super_admin", "developer"].includes(roleLower);
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const enabledModules = isSuper ? ALL_MODULE_KEYS : await getEnabledModulesForOrg(organizationId);
        const enabledSet = new Set(enabledModules);
        let logs = [];

        if (isAdmin) {
            logs = await getAllAuditLogs(null, companyId, organizationId);
        } else {
            const userId = req.user.id;
            const [userRows] = await db.execute(
                "SELECT user_type_id FROM users WHERE id = ?",
                [userId]
            );
            if (userRows.length > 0 && userRows[0].user_type_id !== null) {
                const userTypeId = userRows[0].user_type_id;
                const [permRows] = await db.execute(
                    "SELECT master_name, can_read AS permitted FROM user_type_permissions WHERE user_type_id = ? AND master_name IN ('activity_report', 'closed_inquiry_report')",
                    [userTypeId]
                );
                
                const hasActivity = permRows.some(r => r.master_name === 'activity_report' && r.permitted === 1);
                const hasClosed = permRows.some(r => r.master_name === 'closed_inquiry_report' && r.permitted === 1);

                if (hasActivity || hasClosed) {
                    const rawLogs = await getAllAuditLogs(userId, companyId, organizationId);
                    logs = rawLogs.filter(row => {
                        const isClosedInquiry = row.master_name === 'Inquiry' && 
                                                row.change_type === 'status_updated' && 
                                                row.after_data?.status === 'closed';
                        
                        if (hasActivity && hasClosed) {
                            return true;
                        }
                        if (hasActivity) {
                            return !isClosedInquiry;
                        }
                        if (hasClosed) {
                            return isClosedInquiry;
                        }
                        return false;
                    });
                }
            }
        }

        // Align visible logs with tenant's enabled modules (always keep core_masters)
        const alignedLogs = isSuper
            ? logs
            : logs.filter((row) => row.module_key === "core_masters" || enabledSet.has(row.module_key));

        return res.status(200).json({
            success: true,
            logs: alignedLogs,
            enabledModules
        });
    } catch (error) {
        console.log("Fetch Activity Logs Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const fetchPendingDevices = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const companyId = req.user?.company_id || 1;
        const isSuper = req.user?.role === "super_admin" || req.user?.role === "super admin" || req.user?.role === "developer";

        const devices = await getPendingDevicesAllUsers(isSuper ? null : organizationId, isSuper ? null : companyId);
        return res.status(200).json({ success: true, devices });
    } catch (error) {
        console.log("Fetch Pending Devices Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const toggleUserActiveController = async (req, res) => {
    try {
        const { id } = req.params;
        const { active } = req.body;
        const adminId = req.user.id;
        const adminDeviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';

        const beforeData = await getUserById(id);
        if (!beforeData) return res.status(404).json({ success: false, message: "User not found" });

        await toggleUserActive(id, active);

        await createAuditLog(
            adminId,
            req.user?.name || req.user?.username || 'Unknown',
            adminDeviceId,
            'User Master',
            active ? 'activated' : 'deactivated',
            { name: beforeData.name, username: beforeData.username, active: beforeData.active },
            { name: beforeData.name, username: beforeData.username, active: active },
            null,
            beforeData.company_id || req.user?.company_id || null,
            beforeData.organization_id || req.user?.organization_id || 1
        );

        return res.status(200).json({ success: true, message: `User ${active ? 'activated' : 'deactivated'}` });
    } catch (error) {
        console.log("Toggle User Active Error:", error);
        return res.status(500).json({ success: false, message: "Server Error" });
    }
};

const updateUserByAdmin = async (req, res) => {
    try {
        const { id } = req.params;
        const {
            name,
            username,
            email,
            password,
            userTypeId,
            mobNo,
            dateOfJoin,
            deviceVerificationRequired,
            role,
            departmentId,
            departmentIds,
            designation,
            managerId,
            manager_id,
            employeeCode,
            employee_code,
            active,
            companyIds
        } = req.body;

        const beforeUser = await getUserById(id);
        if (!beforeUser) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        const updates = [];
        const params = [];

        if (name !== undefined) {
            updates.push("name = ?");
            params.push(name ? name.trim() : "");
        }
        if (username !== undefined) {
            const cleanUsername = username ? String(username).trim() : "";
            if (!cleanUsername) {
                return res.status(400).json({ success: false, message: "Username is required" });
            }
            updates.push("username = ?");
            params.push(cleanUsername);
        }
        if (email !== undefined) {
            const cleanEmail = email ? String(email).trim() || null : null;
            updates.push("email = ?");
            params.push(cleanEmail);
        }
        if (mobNo !== undefined) {
            const cleanMobNo = mobNo ? String(mobNo).trim() : null;
            if (cleanMobNo && !/^\d{10}$/.test(cleanMobNo)) {
                return res.status(400).json({ success: false, message: "Mobile number must be exactly 10 digits" });
            }
            updates.push("mob_no = ?");
            params.push(cleanMobNo);
        }
        if (userTypeId !== undefined) {
            updates.push("user_type_id = ?");
            params.push(userTypeId ? parseInt(userTypeId, 10) : null);
        }
        if (role !== undefined) {
            updates.push("role = ?");
            params.push(role);
        }
        if (dateOfJoin !== undefined) {
            updates.push("date_of_join = ?");
            params.push(dateOfJoin || null);
        }
        if (deviceVerificationRequired !== undefined) {
            updates.push("device_verification_required = ?");
            params.push(deviceVerificationRequired ? 1 : 0);
        }
        if (designation !== undefined) {
            updates.push("designation = ?");
            params.push(designation ? designation.trim() : null);
        }
        const rawMgrId = managerId !== undefined ? managerId : manager_id;
        if (rawMgrId !== undefined) {
            const parsedMgr = rawMgrId ? parseInt(rawMgrId, 10) : null;
            if (parsedMgr && Number(parsedMgr) === Number(id)) {
                return res.status(400).json({ success: false, message: "A user cannot be their own reporting manager." });
            }
            updates.push("manager_id = ?");
            params.push(parsedMgr || null);
        }
        const rawEmp = employeeCode !== undefined ? employeeCode : employee_code;
        if (rawEmp !== undefined) {
            updates.push("employee_code = ?");
            params.push(rawEmp ? String(rawEmp).trim() : null);
        }
        if (active !== undefined) {
            updates.push("active = ?");
            params.push(active ? 1 : 0);
        }
        if (password && password.trim().length > 0) {
            const hashedPassword = await bcrypt.hash(password.trim(), 10);
            updates.push("password = ?");
            params.push(hashedPassword);
        }
        if (departmentIds !== undefined || departmentId !== undefined) {
            let targetDeptIds = [];
            if (departmentIds !== undefined) {
                targetDeptIds = Array.isArray(departmentIds)
                    ? departmentIds.map(d => parseInt(d, 10)).filter(d => !isNaN(d) && d > 0)
                    : (departmentIds ? [parseInt(departmentIds, 10)].filter(d => !isNaN(d) && d > 0) : []);
            } else if (departmentId !== undefined) {
                targetDeptIds = departmentId ? [parseInt(departmentId, 10)].filter(d => !isNaN(d) && d > 0) : [];
            }
            const primaryDeptId = targetDeptIds.length > 0 ? targetDeptIds[0] : null;
            updates.push("department_id = ?");
            params.push(primaryDeptId);
            // keep user_departments junction synced
            await assignUserDepartments(id, targetDeptIds);
        }

        if (companyIds !== undefined && Array.isArray(companyIds)) {
            await assignUserCompanies(id, companyIds);
            if (companyIds.length > 0 && !companyIds.map(Number).includes(Number(beforeUser.company_id))) {
                updates.push("company_id = ?");
                params.push(parseInt(companyIds[0], 10));
            }
        }

        if (updates.length > 0) {
            params.push(id);
            await db.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
        }

        const afterUser = await getUserById(id);

        const adminDeviceId = req.headers['x-device-id'] || req.headers['device-id'] || 'Unknown';
        await createAuditLog(
            req.user?.id,
            req.user?.name || req.user?.username || 'Unknown',
            adminDeviceId,
            'User Master',
            'updated',
            {
                name: beforeUser.name,
                username: beforeUser.username,
                email: beforeUser.email,
                role: beforeUser.role,
                designation: beforeUser.designation,
                department_id: beforeUser.department_id,
                user_type_id: beforeUser.user_type_id
            },
            {
                name: afterUser.name,
                username: afterUser.username,
                email: afterUser.email,
                role: afterUser.role,
                designation: afterUser.designation,
                department_id: afterUser.department_id,
                user_type_id: afterUser.user_type_id
            },
            null,
            beforeUser.company_id,
            beforeUser.organization_id || req.user?.organization_id || 1
        );

        return res.status(200).json({
            success: true,
            message: "User updated successfully",
            user: afterUser
        });
    } catch (error) {
        return handleUserWriteError(res, error, "Update User");
    }
};

module.exports = {
    fetchUsers,
    createUserByAdmin,
    updateUserByAdmin,
    approveDeviceController,
    rejectDeviceController,
    revokeDeviceController,
    fetchAuditLogs,
    fetchUserAuditLogs,
    fetchActivityLogs,
    fetchPendingDevices,
    toggleUserActiveController
};