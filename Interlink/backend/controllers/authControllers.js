const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../config/db.js");

const {
    findUserByUsername,
    findUserByUsernameInOrg,
    findUserByMobile,
    updateUserProfile,
    updateUserPassword,
    getUserById,
    getUserSidebarPreferences,
    updateUserSidebarPreferences
} = require("../models/userModel.js");
const { getCachedTenantBySlug } = require("../middleware/tenantMiddleware.js");
const { buildTenantUrl, normalizeSlugInput, validateTenantSlug } = require("../utils/tenantSlug.js");
const { isMultiTenantDbEnabled, getMasterDb } = require("../config/masterDb.js");
const { findPlatformUserByUsername, findPlatformUserById } = require("../models/masterModel.js");

const sanitizeSidebarPreferences = (raw) => {
    if (!raw) return null;
    let parsed = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.leftRailModules)) {
        return null;
    }
    const seen = new Set();
    const cleaned = [];
    for (const item of parsed.leftRailModules) {
        const id = String(item || "").trim();
        if (id && id.length <= 64 && !seen.has(id)) {
            seen.add(id);
            cleaned.push(id);
        }
    }
    return { leftRailModules: cleaned };
};

const { findCompaniesByOrgId, getUserCompanies } = require("../models/companyModel.js");

const { createAuditLog } = require("../models/auditLogModel.js");

const {
    getApprovedDevice,
    getPendingDevice,
    createPendingDevice,
    getUserDeviceSummary,
    getDeviceHistoryForUser
} = require("../models/deviceModel.js");
const { getEnabledModulesForOrg } = require("../services/moduleService.js");

const sendLoginSuccess = async (res, {
    user,
    userOrgId,
    userCompId,
    userCompanies,
    enabledModules,
    isDeviceVerificationRequired,
    tenantSlug = null,
    message = "Login successful"
}) => {
    let resolvedSlug = tenantSlug || null;
    if (!resolvedSlug && userOrgId) {
        try {
            const [orgRows] = await db.execute("SELECT slug FROM organizations WHERE id = ? LIMIT 1", [userOrgId]);
            resolvedSlug = orgRows[0]?.slug || null;
        } catch (_) {}
    }

    const token = jwt.sign(
        {
            id: user.id,
            role: user.role,
            name: user.name,
            username: user.username,
            mob_no: user.mob_no,
            organization_id: userOrgId,
            tenant_id: userOrgId,
            tenant_slug: resolvedSlug,
            company_id: userCompId
        },
        process.env.JWT_SECRET,
        { expiresIn: "1d" }
    );

    db.execute("UPDATE users SET last_active_at = NOW() WHERE id = ?", [user.id]).catch(() => {});

    const deviceSummary = await getUserDeviceSummary(user.id);
    const sidebarPreferences = sanitizeSidebarPreferences(user.sidebar_preferences);

    return res.status(200).json({
        success: true,
        message,
        token,
        user: {
            id: user.id,
            name: user.name,
            username: user.username,
            email: user.email,
            role: user.role,
            mob_no: user.mob_no,
            organization_id: userOrgId,
            tenant_id: userOrgId,
            tenant_slug: resolvedSlug,
            tenant_url: resolvedSlug ? buildTenantUrl(resolvedSlug) : null,
            company_id: userCompId,
            companies: userCompanies,
            enabledModules,
            modules: user.modules || [],
            sidebar_preferences: sidebarPreferences,
            device_verification_required: isDeviceVerificationRequired,
            device_id: deviceSummary.device_id,
            device_status: deviceSummary.device_status
        }
    });
};

// ================= TENANT DISCOVERY & BRANDING =================

const getTenantInfo = async (req, res) => {
    try {
        if (req.tenantMissing) {
            return res.status(404).json({
                success: false,
                code: "TENANT_NOT_FOUND",
                slug: req.requestedTenantSlug || null,
                message: `Workspace "${req.requestedTenantSlug}" does not exist.`
            });
        }

        if (req.isRootDomain || !req.tenant) {
            return res.status(200).json({
                success: true,
                isRootDomain: true,
                tenant: null
            });
        }

        return res.status(200).json({
            success: true,
            isRootDomain: false,
            tenant: {
                id: req.tenant.id,
                name: req.tenant.name,
                slug: req.tenant.slug,
                status: req.tenant.status,
                logo_url: req.tenant.logo_url || null,
                login_logo_url: req.tenant.login_logo_url || null,
                login_image_url: req.tenant.login_image_url || null,
                theme_config: req.tenant.theme_config || null,
                url: req.tenant.url || buildTenantUrl(req.tenant.slug)
            }
        });
    } catch (error) {
        console.error("getTenantInfo Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to resolve workspace information"
        });
    }
};

const findWorkspace = async (req, res) => {
    try {
        const rawSlug = req.query.slug || req.query.q || "";
        const cleanSlug = normalizeSlugInput(rawSlug);
        const validation = validateTenantSlug(cleanSlug);
        if (!validation.valid) {
            return res.status(400).json({
                success: false,
                message: validation.error || "Please enter a valid workspace subdomain."
            });
        }

        const tenant = await getCachedTenantBySlug(validation.slug);
        if (!tenant) {
            return res.status(404).json({
                success: false,
                code: "TENANT_NOT_FOUND",
                message: `No workspace found for "${validation.slug}".`
            });
        }

        return res.status(200).json({
            success: true,
            workspace: {
                id: tenant.id,
                name: tenant.name,
                slug: tenant.slug,
                status: tenant.status,
                logo_url: tenant.logo_url || null,
                url: buildTenantUrl(tenant.slug)
            }
        });
    } catch (error) {
        console.error("findWorkspace Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to look up workspace"
        });
    }
};

// ================= LOGIN =================

const login = async (req, res) => {
    try {
        const {
            username,
            password,
            deviceId,
            portal
        } = req.body;

        // Validate Input
        if (!username || !password || !deviceId) {
            return res.status(400).json({
                success: false,
                message: "All fields are required"
            });
        }

        if (req.tenantMissing) {
            return res.status(404).json({
                success: false,
                code: "TENANT_NOT_FOUND",
                message: `Workspace "${req.requestedTenantSlug}" was not found.`
            });
        }

        // If accessed on a tenant subdomain (or mobile app with x-tenant-slug), enforce tenant status up front
        if (req.tenant) {
            if (req.tenant.status === "pending") {
                return res.status(403).json({
                    success: false,
                    status: "ORG_PENDING_APPROVAL",
                    message: `The registration for "${req.tenant.name}" is awaiting developer approval.`
                });
            }
            if (req.tenant.status === "rejected") {
                return res.status(403).json({
                    success: false,
                    status: "ORG_REJECTED",
                    message: `The registration request for "${req.tenant.name}" was declined.`
                });
            }
            if (req.tenant.status === "suspended") {
                return res.status(403).json({
                    success: false,
                    status: "ORG_SUSPENDED",
                    message: `Organization "${req.tenant.name}" has been suspended by the platform administrator.`
                });
            }
        }

        // Root-domain Platform Developer Login (in multi-tenant DB mode, platform users live in master.platform_users)
        if (req.isRootDomain && portal === "developer" && isMultiTenantDbEnabled()) {
            const pUser = await findPlatformUserByUsername(String(username || "").trim());
            if (!pUser) {
                return res.status(404).json({
                    success: false,
                    message: "Platform administrator account not found"
                });
            }
            if (!pUser.active) {
                return res.status(403).json({
                    success: false,
                    message: "Platform administrator account is deactivated."
                });
            }
            const isPassOk = await bcrypt.compare(password, pUser.password);
            if (!isPassOk) {
                return res.status(401).json({
                    success: false,
                    message: "Invalid credentials"
                });
            }

            const token = jwt.sign(
                {
                    id: pUser.id,
                    role: pUser.role || "super_admin",
                    name: pUser.name,
                    username: pUser.username,
                    scope: "platform",
                    organization_id: 0,
                    tenant_id: 0
                },
                process.env.JWT_SECRET,
                { expiresIn: "1d" }
            );
            getMasterDb().execute("UPDATE platform_users SET last_active_at = NOW() WHERE id = ?", [pUser.id]).catch(() => {});

            return res.status(200).json({
                success: true,
                message: "Platform login successful",
                token,
                user: {
                    id: pUser.id,
                    name: pUser.name,
                    username: pUser.username,
                    email: pUser.email,
                    role: pUser.role || "super_admin",
                    scope: "platform",
                    organization_id: 0,
                    tenant_id: 0,
                    companies: [],
                    enabledModules: [],
                    modules: [],
                    device_verification_required: false
                }
            });
        }

        // Find User (strictly scoped to tenant when on a tenant subdomain)
        const cleanUsername = String(username || "").trim();
        const user = req.tenant
            ? await findUserByUsernameInOrg(cleanUsername, req.tenant.id)
            : await findUserByUsername(cleanUsername);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: req.tenant
                    ? `User not found in "${req.tenant.name}" workspace`
                    : "User not found"
            });
        }

        // Compare Password
        const isPasswordCorrect = await bcrypt.compare(password, user.password);
        if (!isPasswordCorrect) {
            return res.status(401).json({
                success: false,
                message: "Invalid credentials"
            });
        }

        const isDeveloper = user.role === "super_admin" || user.role === "super admin" || user.role === "developer";

        // Block platform developer login on customer tenant subdomains
        if (req.tenant && isDeveloper) {
            return res.status(403).json({
                success: false,
                code: "DEVELOPER_ROOT_ONLY",
                message: "Platform developer accounts must sign in from the root portal."
            });
        }

        // Root-domain developer portal login strictly allows developer/super_admin accounts
        if (req.isRootDomain && portal === "developer" && !isDeveloper) {
            return res.status(403).json({
                success: false,
                code: "ORG_SUBDOMAIN_REQUIRED",
                message: "Organization accounts must sign in via their workspace subdomain (e.g. yourorg.myinterlink.in)."
            });
        }
        if (!isDeveloper && user.organization_id) {
            const [orgRows] = await db.execute(
                "SELECT name, status FROM organizations WHERE id = ?",
                [user.organization_id]
            );
            const org = orgRows[0];
            if (org) {
                if (org.status === 'pending') {
                    return res.status(403).json({
                        success: false,
                        status: "ORG_PENDING_APPROVAL",
                        message: `The registration for "${org.name}" is awaiting developer approval. You will be able to log in once approved.`
                    });
                }
                if (org.status === 'rejected') {
                    return res.status(403).json({
                        success: false,
                        status: "ORG_REJECTED",
                        message: `The registration request for "${org.name}" was declined. Please contact support.`
                    });
                }
                if (org.status === 'suspended') {
                    return res.status(403).json({
                        success: false,
                        status: "ORG_SUSPENDED",
                        message: `Organization "${org.name}" has been suspended by the platform administrator.`
                    });
                }
            }
        }

        if (user.active === 0 || user.active === false) {
            return res.status(403).json({
                success: false,
                message: "Your account is deactivated. Please contact an administrator."
            });
        }

        // ================= ADMIN LOGIN =================
        const userOrgId = user.organization_id || 1;
        const userCompId = user.company_id || 1;
        const enabledModules = isDeveloper ? [] : await getEnabledModulesForOrg(userOrgId);
        let userCompanies = [];
        try {
            if (user.role === "admin" || user.role === "super_admin" || user.role === "super admin" || user.role === "developer") {
                userCompanies = await findCompaniesByOrgId(userOrgId);
            } else {
                userCompanies = await getUserCompanies(user.id);
                if (userCompanies.length === 0) {
                    const [defRows] = await db.execute("SELECT id, organization_id, name, email, phone FROM companies WHERE id = ?", [userCompId]);
                    userCompanies = defRows.length > 0 ? defRows : await findCompaniesByOrgId(userOrgId);
                }
            }
        } catch (e) {
            console.warn("Could not fetch user companies:", e.message);
        }

        // ================= DEVICE VERIFICATION CHECK =================
        const isDeviceVerificationRequired = !(
            user.device_verification_required === 0 ||
            user.device_verification_required === false ||
            user.device_verification_required === '0' ||
            user.device_verification_required === 'false'
        );

        if (user.role === "admin" && !isDeviceVerificationRequired) {
            return await sendLoginSuccess(res, {
                user,
                userOrgId,
                userCompId,
                userCompanies,
                enabledModules,
                isDeviceVerificationRequired,
                tenantSlug: req.tenant?.slug || null,
                message: "Admin login successful"
            });
        }

        // ================= DEVICE MATCHING =================
        if (!isDeviceVerificationRequired) {
            return await sendLoginSuccess(res, {
                user,
                userOrgId,
                userCompId,
                userCompanies,
                enabledModules,
                isDeviceVerificationRequired,
                tenantSlug: req.tenant?.slug || null,
                message: "Login successful"
            });
        }

        const cleanDeviceId = String(deviceId || "").trim();

        // 1. Check if THIS device is approved for the user
        let approvedDevice = await getApprovedDevice(user.id, cleanDeviceId);

        // Fallback: check if the user's latest approved active device matches (case-insensitive / trimmed)
        if (!approvedDevice) {
            const latestApproved = await getApprovedDevice(user.id);
            if (latestApproved && String(latestApproved.device_id || "").trim().toLowerCase() === cleanDeviceId.toLowerCase()) {
                approvedDevice = latestApproved;
            }
        }

        if (approvedDevice) {
            return await sendLoginSuccess(res, {
                user,
                userOrgId,
                userCompId,
                userCompanies,
                enabledModules,
                isDeviceVerificationRequired,
                tenantSlug: req.tenant?.slug || null,
                message: "Login successful"
            });
        }

        // 2. Not approved. Check if this specific device is pending approval
        const pendingDevice = await getPendingDevice(user.id, cleanDeviceId);
        if (pendingDevice) {
            return res.status(200).json({
                success: false,
                status: "PENDING_APPROVAL",
                message: "This device is awaiting administrator approval."
            });
        }

        // 3. Neither approved nor pending -> Device registration required
        return res.status(200).json({
            success: false,
            status: "DEVICE_REGISTRATION_REQUIRED",
            message: "New device detected. Registration required."
        });

    } catch (error) {
        console.error("Login Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// ================= REQUEST DEVICE REGISTRATION =================

const requestDeviceRegistration = async (req, res) => {
    try {
        const { username, password, deviceId } = req.body;

        if (!username || !password || !deviceId) {
            return res.status(400).json({
                success: false,
                message: "All fields are required"
            });
        }

        if (req.tenantMissing) {
            return res.status(404).json({
                success: false,
                code: "TENANT_NOT_FOUND",
                message: `Workspace "${req.requestedTenantSlug}" was not found.`
            });
        }

        const cleanUsername = String(username || "").trim();
        const user = req.tenant
            ? await findUserByUsernameInOrg(cleanUsername, req.tenant.id)
            : await findUserByUsername(cleanUsername);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        if (user.active === 0 || user.active === false) {
            return res.status(403).json({
                success: false,
                message: "Your account is deactivated. Please contact an administrator."
            });
        }

        const isPasswordCorrect = await bcrypt.compare(password, user.password);
        if (!isPasswordCorrect) {
            return res.status(401).json({ success: false, message: "Invalid credentials" });
        }

        const cleanDeviceId = String(deviceId || "").trim();

        // Check if device is already approved
        const alreadyApproved = await getApprovedDevice(user.id, cleanDeviceId);
        if (alreadyApproved) {
            return res.status(200).json({
                success: true,
                status: "APPROVED",
                message: "This device is already approved. You can log in."
            });
        }

        // Check if device is already pending
        const existingPending = await getPendingDevice(user.id, cleanDeviceId);
        if (!existingPending) {
            await createPendingDevice(user.id, cleanDeviceId);
        }

        await createAuditLog(
            user.id,
            user.name || user.username || 'Unknown',
            cleanDeviceId,
            'Device Management',
            'registration_requested',
            null,
            {
                user_id: user.id,
                username: user.username,
                device_id: cleanDeviceId,
                status: 'pending'
            }
        );

        return res.status(200).json({
            success: true,
            status: "PENDING_APPROVAL"
        });

    } catch (error) {
        console.error("Device Registration Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};


// ================= LOGOUT =================

const logout = async (req, res) => {
    try {
        return res.status(200).json({
            success: true,
            message: "Logged out successfully"
        });
    } catch (error) {
        console.error("Logout Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// ================= GET PROFILE =================

const buildUserPermissionsSummary = async (userId, userRoleRaw, orgId) => {
    const userRole = String(userRoleRaw || "").toLowerCase();
    const isDev = userRole === "super_admin" || userRole === "super admin" || userRole === "developer";
    const enabledModules = isDev ? [] : await getEnabledModulesForOrg(orgId);

    const [userRows] = await db.execute(
        `SELECT u.user_type_id, ut.type_name AS user_type_name
         FROM users u
         LEFT JOIN user_types ut ON u.user_type_id = ut.id
         WHERE u.id = ?`,
        [userId]
    );
    const userTypeId = userRows[0]?.user_type_id || null;
    const userTypeName = userRows[0]?.user_type_name || null;

    if (isDev || userRole === "admin") {
        return {
            isAdmin: true,
            isDeveloper: isDev,
            userTypeName,
            permissions: {},
            enabledModules
        };
    }

    if (!userTypeId) {
        return {
            isAdmin: false,
            isDeveloper: false,
            userTypeName: null,
            permissions: {},
            enabledModules
        };
    }

    const [rows] = await db.execute(
        `SELECT master_name, can_read, can_write, can_update, can_delete
         FROM user_type_permissions
         WHERE user_type_id = ?`,
        [userTypeId]
    );

    const permissions = {};
    for (const row of rows) {
        permissions[row.master_name] = {
            read: !!row.can_read,
            write: !!row.can_write,
            update: !!row.can_update,
            delete: !!row.can_delete
        };
    }

    return {
        isAdmin: false,
        isDeveloper: false,
        userTypeName,
        permissions,
        enabledModules
    };
};

const getProfileController = async (req, res) => {
    try {
        if (req.user?.scope === "platform" && isMultiTenantDbEnabled()) {
            const pUser = await findPlatformUserById(req.user.id);
            if (!pUser) {
                return res.status(404).json({ success: false, message: "Platform user not found" });
            }
            return res.status(200).json({
                success: true,
                profile: {
                    id: pUser.id,
                    name: pUser.name,
                    username: pUser.username,
                    email: pUser.email,
                    mob_no: "",
                    role: pUser.role || "super_admin",
                    active: !!pUser.active,
                    organization_name: "Interlink Platform",
                    company_name: "Master Control Plane",
                    device_verification_required: false
                },
                permissions: { isAdmin: true, isDeveloper: true, userTypeName: "Platform Developer", permissions: {}, enabledModules: [] },
                device: { device_id: null, device_status: "approved", device_verification_required: false, history: [] }
            });
        }

        const userId = req.user.id;
        const [rows] = await db.execute(
            `SELECT
                u.id, u.name, u.username, u.email, u.mob_no, u.role,
                u.designation, u.employee_code, u.date_of_join,
                u.device_verification_required, u.active,
                u.organization_id, u.company_id, u.department_id, u.user_type_id,
                ut.type_name AS user_type_name,
                dept.department_name,
                mgr.name AS manager_name,
                org.name AS organization_name,
                comp.name AS company_name
             FROM users u
             LEFT JOIN user_types ut ON u.user_type_id = ut.id
             LEFT JOIN departments dept ON u.department_id = dept.id
             LEFT JOIN users mgr ON u.manager_id = mgr.id
             LEFT JOIN organizations org ON u.organization_id = org.id
             LEFT JOIN companies comp ON u.company_id = comp.id
             WHERE u.id = ?`,
            [userId]
        );

        if (!rows.length) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        const profileRow = rows[0];
        let departmentNames = profileRow.department_name ? [profileRow.department_name] : [];
        try {
            const [deptRows] = await db.execute(
                `SELECT d.department_name
                 FROM user_departments ud
                 JOIN departments d ON ud.department_id = d.id
                 WHERE ud.user_id = ?
                 ORDER BY d.department_name ASC`,
                [userId]
            );
            if (deptRows.length > 0) {
                departmentNames = deptRows.map((d) => d.department_name);
            }
        } catch {
            // Optional junction table
        }

        const orgId = profileRow.organization_id || req.user.organization_id || 1;
        const [permSummary, deviceSummary, deviceHistory] = await Promise.all([
            buildUserPermissionsSummary(userId, profileRow.role, orgId),
            getUserDeviceSummary(userId),
            getDeviceHistoryForUser(userId)
        ]);

        const isDeviceVerificationRequired = !(
            profileRow.device_verification_required === 0 ||
            profileRow.device_verification_required === false ||
            profileRow.device_verification_required === "0" ||
            profileRow.device_verification_required === "false"
        );

        return res.status(200).json({
            success: true,
            profile: {
                id: profileRow.id,
                name: profileRow.name,
                username: profileRow.username,
                email: profileRow.email,
                mob_no: profileRow.mob_no || "",
                role: profileRow.role,
                designation: profileRow.designation || "",
                employee_code: profileRow.employee_code || "",
                date_of_join: profileRow.date_of_join || null,
                active: !!profileRow.active,
                user_type_id: profileRow.user_type_id,
                user_type_name: profileRow.user_type_name || null,
                department_name: departmentNames.join(", ") || null,
                manager_name: profileRow.manager_name || null,
                organization_name: profileRow.organization_name || null,
                company_name: profileRow.company_name || null,
                device_verification_required: isDeviceVerificationRequired
            },
            permissions: permSummary,
            device: {
                device_id: deviceSummary.device_id,
                device_status: deviceSummary.device_status,
                device_verification_required: isDeviceVerificationRequired,
                active_device: deviceSummary.active_device,
                pending_device: deviceSummary.pending_device,
                history: deviceHistory
            }
        });
    } catch (error) {
        console.error("Get Profile Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// ================= UPDATE PROFILE =================

const updateProfileController = async (req, res) => {
    try {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim();
        const mob_no = String(req.body?.mob_no || "").trim();
        const userId = req.user.id;

        if (!name || !email) {
            return res.status(400).json({
                success: false,
                message: "Full name and email address are required"
            });
        }

        if (!/^\d{10}$/.test(mob_no)) {
            return res.status(400).json({
                success: false,
                message: "Mobile number must be exactly 10 digits"
            });
        }

        const [existingEmailRows] = await db.execute(
            "SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1",
            [email, userId]
        );
        if (existingEmailRows.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Email address is already in use by another account"
            });
        }

        const existingMobileUser = await findUserByMobile(mob_no, userId);
        if (existingMobileUser) {
            return res.status(409).json({
                success: false,
                message: "Mobile number is already registered to another user"
            });
        }

        await updateUserProfile(userId, name, email, mob_no || null);

        return res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            user: {
                id: userId,
                name,
                email,
                mob_no,
                role: req.user.role
            }
        });
    } catch (error) {
        console.error("Update Profile Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// ================= CHANGE PASSWORD =================

const changePasswordController = async (req, res) => {
    try {
        const userId = req.user.id;
        const { currentPassword, newPassword, confirmPassword } = req.body || {};

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                success: false,
                message: "Current password and new password are required"
            });
        }

        if (String(newPassword).length < 6) {
            return res.status(400).json({
                success: false,
                message: "New password must be at least 6 characters long"
            });
        }

        if (confirmPassword !== undefined && newPassword !== confirmPassword) {
            return res.status(400).json({
                success: false,
                message: "New password and confirmation do not match"
            });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({
                success: false,
                message: "New password must be different from your current password"
            });
        }

        const user = await getUserById(userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        const isCurrentValid = await bcrypt.compare(currentPassword, user.password);
        if (!isCurrentValid) {
            return res.status(400).json({
                success: false,
                message: "Current password is incorrect"
            });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await updateUserPassword(userId, hashedPassword);

        try {
            const clientDeviceId = req.headers["x-device-id"] || req.headers["device-id"] || "Unknown";
            await createAuditLog(
                userId,
                user.name || user.username || "Unknown",
                clientDeviceId,
                "Profile",
                "password_changed",
                null,
                { user_id: userId, username: user.username },
                null,
                req.user?.company_id || user.company_id || null
            );
        } catch (auditErr) {
            console.warn("Password change audit log error:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Password updated successfully"
        });
    } catch (error) {
        console.error("Change Password Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

        // ================= GET MY PERMISSIONS =================
const getMyPermissions = async (req, res) => {
    try {
        if (req.user?.scope === "platform" && isMultiTenantDbEnabled()) {
            return res.status(200).json({
                success: true,
                isAdmin: true,
                isDeveloper: true,
                userTypeName: "Platform Developer",
                permissions: {},
                enabledModules: [],
                device_id: null,
                device_status: "approved",
                sidebar_preferences: null
            });
        }

        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const [permSummary, deviceSummary, rawSidebarPrefs] = await Promise.all([
            buildUserPermissionsSummary(userId, req.user.role, orgId),
            getUserDeviceSummary(userId),
            getUserSidebarPreferences(userId).catch(() => null)
        ]);

        return res.status(200).json({
            success: true,
            ...permSummary,
            device_id: deviceSummary.device_id,
            device_status: deviceSummary.device_status,
            sidebar_preferences: sanitizeSidebarPreferences(rawSidebarPrefs)
        });

    } catch (error) {
        console.error('getMyPermissions Error:', error);
        return res.status(500).json({ success: false, message: 'Internal Server Error' });
    }
};

// ================= SIDEBAR PREFERENCES =================

const getSidebarPreferencesController = async (req, res) => {
    try {
        const raw = await getUserSidebarPreferences(req.user.id);
        return res.status(200).json({
            success: true,
            preferences: sanitizeSidebarPreferences(raw)
        });
    } catch (error) {
        console.error("Get Sidebar Preferences Error:", error);
        return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
};

const updateSidebarPreferencesController = async (req, res) => {
    try {
        const rawBody = req.body;
        const normalized = rawBody?.leftRailModules === null
            ? null
            : sanitizeSidebarPreferences(rawBody);

        if (rawBody?.leftRailModules !== null && !normalized) {
            return res.status(400).json({
                success: false,
                message: "Invalid sidebar preferences payload"
            });
        }

        await updateUserSidebarPreferences(req.user.id, normalized);
        return res.status(200).json({
            success: true,
            message: "Sidebar preferences saved",
            preferences: normalized
        });
    } catch (error) {
        console.error("Update Sidebar Preferences Error:", error);
        return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
};

const getActiveUsersController = async (req, res) => {
    try {
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const { getAllUsers } = require("../models/userModel.js");
        const users = await getAllUsers(false, tenantId, companyId);
        const mapped = users.map(u => ({
            id: u.id,
            name: u.name,
            username: u.username,
            email: u.email
        }));
        return res.status(200).json({
            success: true,
            data: mapped
        });
    } catch (error) {
        console.error("Get Active Users Error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

const registerOrganization = async (req, res) => {
    return res.status(403).json({
        success: false,
        code: "SELF_REGISTRATION_DISABLED",
        message: "Self-registration is disabled. Tenant organizations can only be created by the platform developer."
    });
};

module.exports = {
    login,
    logout,
    getTenantInfo,
    findWorkspace,
    registerOrganization,
    getProfileController,
    updateProfileController,
    changePasswordController,
    requestDeviceRegistration,
    getMyPermissions,
    getActiveUsersController,
    getSidebarPreferencesController,
    updateSidebarPreferencesController
};