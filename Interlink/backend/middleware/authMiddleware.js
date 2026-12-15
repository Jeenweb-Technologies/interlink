const jwt = require("jsonwebtoken");
const db = require("../config/db.js");
const { getModuleForMaster } = require("../config/moduleRegistry.js");
const { isModuleEnabledForOrg } = require("../services/moduleService.js");

const isPlatformDeveloperRole = (role) => {
    const r = String(role || "").toLowerCase();
    return r === "super admin" || r === "super_admin" || r === "developer";
};

const verifyToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "No token provided. Unauthorized."
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const [rows] = await db.execute(
            "SELECT id, name, username, role, organization_id, company_id, active FROM users WHERE id = ?",
            [decoded.id]
        );

        if (rows.length === 0 || !rows[0].active) {
            return res.status(401).json({
                success: false,
                message: "Account is deactivated or no longer exists."
            });
        }

        const dbUser = rows[0];
        req.user = {
            ...decoded,
            id: dbUser.id,
            name: dbUser.name,
            username: dbUser.username,
            role: dbUser.role || decoded.role,
            organization_id: dbUser.organization_id || 1,
            company_id: dbUser.company_id || 1
        };

        req.user.tenant_id = req.user.organization_id;

        // Allow frontend header override ONLY for platform admins/developers or admins within their organization
        const headerCompId = req.headers["x-company-id"] || req.headers["company-id"];
        if (headerCompId) {
            const parsed = parseInt(headerCompId, 10);
            if (!isNaN(parsed) && parsed > 0 && parsed !== req.user.company_id) {
                if (isPlatformDeveloperRole(req.user.role)) {
                    req.user.company_id = parsed;
                } else if (String(req.user.role || "").toLowerCase() === "admin") {
                    const [compRows] = await db.execute(
                        "SELECT id FROM companies WHERE id = ? AND organization_id = ? LIMIT 1",
                        [parsed, req.user.organization_id]
                    );
                    if (compRows.length > 0) {
                        req.user.company_id = parsed;
                    }
                }
            }
        }

        next();
    } catch (error) {
        return res.status(403).json({
            success: false,
            message: "Invalid or expired token."
        });
    }
};

const verifyAdmin = (req, res, next) => {
    if (!req.user || (req.user.role !== "admin" && !isPlatformDeveloperRole(req.user.role))) {
        return res.status(403).json({
            success: false,
            message: "Access denied. Admin only."
        });
    }
    next();
};

const requireModule = (moduleKey) => {
    return async (req, res, next) => {
        try {
            if (!req.user) {
                return res.status(401).json({
                    success: false,
                    message: "Unauthorized. No user information."
                });
            }

            if (isPlatformDeveloperRole(req.user.role)) {
                return next();
            }

            const orgId = req.user.organization_id || 1;
            const enabled = await isModuleEnabledForOrg(orgId, moduleKey);
            if (!enabled) {
                return res.status(403).json({
                    success: false,
                    code: "MODULE_NOT_ENABLED",
                    module: moduleKey,
                    message: `The '${moduleKey}' module is not enabled for your organization.`
                });
            }

            return next();
        } catch (error) {
            console.error("Error in requireModule middleware:", error);
            return res.status(500).json({
                success: false,
                message: "Internal Server Error verifying module entitlement."
            });
        }
    };
};

const verifyPermission = (masterName, action) => {
    return async (req, res, next) => {
        try {
            if (!req.user) {
                return res.status(401).json({
                    success: false,
                    message: "Unauthorized. No user information."
                });
            }

            // Enforce tenant-level module entitlement BEFORE tenant admin bypass
            if (!isPlatformDeveloperRole(req.user.role)) {
                const modKey = getModuleForMaster(masterName);
                if (modKey) {
                    const orgId = req.user.organization_id || 1;
                    const enabled = await isModuleEnabledForOrg(orgId, modKey);
                    if (!enabled) {
                        return res.status(403).json({
                            success: false,
                            code: "MODULE_NOT_ENABLED",
                            module: modKey,
                            message: `The '${modKey}' module is not enabled for your organization.`
                        });
                    }
                }
            }

            // Admins bypass role-level permission checks (within enabled tenant modules)
            if (req.user.role === "admin" || isPlatformDeveloperRole(req.user.role)) {
                return next();
            }

            const userId = req.user.id;

            // Get user's user_type_id
            const [userRows] = await db.execute(
                "SELECT user_type_id FROM users WHERE id = ?",
                [userId]
            );

            if (userRows.length === 0 || userRows[0].user_type_id === null) {
                return res.status(403).json({
                    success: false,
                    message: `Access Denied. You do not have permission for ${masterName} (${action}).`
                });
            }

            const userTypeId = userRows[0].user_type_id;

            // Query permission table
            let column = "";
            if (action === "read") column = "can_read";
            else if (action === "write") column = "can_write";
            else if (action === "update") column = "can_update";
            else if (action === "delete") column = "can_delete";
            else {
                return res.status(500).json({
                    success: false,
                    message: "Invalid permission action."
                });
            }

            const query = `
                SELECT ${column} AS permitted 
                FROM user_type_permissions 
                WHERE user_type_id = ? AND master_name = ?
            `;
            const [permRows] = await db.execute(query, [userTypeId, masterName]);

            if (permRows.length > 0 && permRows[0].permitted === 1) {
                return next();
            }

            return res.status(403).json({
                success: false,
                message: `Access Denied. Insufficient permissions for ${masterName} (${action}).`
            });

        } catch (error) {
            console.error("Error in verifyPermission middleware:", error);
            return res.status(500).json({
                success: false,
                message: "Internal Server Error during permission verification."
            });
        }
    };
};
const verifyReportPermission = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized. No user information."
            });
        }

        // Admin/Super Admin/Developer bypass all permission checks
        const roleLower = String(req.user.role || "").toLowerCase();
        if (["admin", "super admin", "super_admin", "developer"].includes(roleLower)) {
            return next();
        }

        const userId = req.user.id;

        // Get user's user_type_id
        const [userRows] = await db.execute(
            "SELECT user_type_id FROM users WHERE id = ?",
            [userId]
        );

        if (userRows.length === 0 || userRows[0].user_type_id === null) {
            return res.status(403).json({
                success: false,
                message: "Access Denied. You do not have report permissions."
            });
        }

        const userTypeId = userRows[0].user_type_id;

        // Check if they have read permission on activity_report or closed_inquiry_report
        const query = `
            SELECT can_read AS permitted 
            FROM user_type_permissions 
            WHERE user_type_id = ? AND master_name IN ('activity_report', 'closed_inquiry_report')
        `;
        const [permRows] = await db.execute(query, [userTypeId]);
        const hasAnyPerm = permRows.some(row => row.permitted === 1);

        if (hasAnyPerm) {
            return next();
        }

        return res.status(403).json({
            success: false,
            message: "Access Denied. You do not have permission to view reports."
        });
    } catch (error) {
        console.error("verifyReportPermission error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal server error verifying report permissions."
        });
    }
};

const verifySuperAdmin = (req, res, next) => {
    if (!req.user || (req.user.role !== "super admin" && req.user.role !== "super_admin" && req.user.role !== "developer")) {
        return res.status(403).json({
            success: false,
            message: "Access Denied. Developer / Superadmin access only."
        });
    }
    next();
};

module.exports = { verifyToken, verifyAdmin, verifyPermission, verifyReportPermission, verifySuperAdmin, requireModule };
