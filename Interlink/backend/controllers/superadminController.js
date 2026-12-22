const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { findUserByMobile } = require("../models/userModel.js");
const bcrypt = require("bcryptjs");
const {
    TENANT_MODULES,
    ALL_MODULE_KEYS,
    normalizeModuleKeys
} = require("../config/moduleRegistry.js");
const {
    getEnabledModulesForOrg,
    setOrganizationModules,
    getModulesMapForOrgs
} = require("../services/moduleService.js");
const { isOrganizationSlugAvailable } = require("../models/companyModel.js");
const { isMultiTenantDbEnabled, getMasterDb } = require("../config/masterDb.js");
const { getTenantPoolStats, closeTenantPool, runWithTenant } = require("../config/tenantPoolManager.js");
const { isMasterSlugAvailable, logPlatformAudit, findMasterTenantById, updateMasterTenantStorage } = require("../models/masterModel.js");
const {
    provisionMultiDbOrganization,
    startProvisioningJob,
    getProvisioningJob,
    testExternalDatabase
} = require("../services/provisioningService.js");
const {
    generateStorageSecret,
    generateCpanelStorageScript,
    testExternalStorage
} = require("../services/storageService.js");
const { encryptText } = require("../utils/encryption.js");
const { migrateAllTenants } = require("../services/tenantMigrationRunner.js");
const { invalidateTenantCache } = require("../middleware/tenantMiddleware.js");
const {
    validateTenantSlug,
    generateCandidateSlug,
    buildTenantUrl,
    normalizeSlugInput
} = require("../utils/tenantSlug.js");

// 1. Get Platform Developer Statistics
const getDeveloperStats = async (req, res) => {
    try {
        if (isMultiTenantDbEnabled()) {
            const master = getMasterDb();
            const [orgCounts] = await master.execute(`
                SELECT 
                    COUNT(*) as total_orgs,
                    SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_orgs,
                    SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved_orgs,
                    SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_orgs,
                    SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_orgs,
                    SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_orgs
                FROM tenants
            `);
            const [cacheSums] = await master.execute(`
                SELECT 
                    COALESCE(SUM(users_count), 0) as total_users,
                    COALESCE(SUM(companies_count), 0) as total_companies,
                    COALESCE(SUM(projects_count), 0) as total_projects
                FROM tenant_stats_cache
            `);

            return res.status(200).json({
                success: true,
                multiDbMode: true,
                egressIp: (process.env.INTERLINK_EGRESS_IP || "").trim() || null,
                poolStats: getTenantPoolStats(),
                stats: {
                    total_orgs: Number(orgCounts[0].total_orgs || 0),
                    pending_orgs: Number(orgCounts[0].pending_orgs || 0),
                    approved_orgs: Number(orgCounts[0].approved_orgs || 0),
                    rejected_orgs: Number(orgCounts[0].rejected_orgs || 0),
                    suspended_orgs: Number(orgCounts[0].suspended_orgs || 0),
                    failed_orgs: Number(orgCounts[0].failed_orgs || 0),
                    total_users: Number(cacheSums[0].total_users || 0),
                    total_companies: Number(cacheSums[0].total_companies || 0),
                    total_projects: Number(cacheSums[0].total_projects || 0)
                }
            });
        }

        const [orgCounts] = await db.execute(`
            SELECT 
                COUNT(*) as total_orgs,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_orgs,
                SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved_orgs,
                SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_orgs,
                SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_orgs
            FROM organizations
        `);

        const [userCount] = await db.execute("SELECT COUNT(*) as total_users FROM users WHERE role != 'super_admin'");
        const [compCount] = await db.execute("SELECT COUNT(*) as total_companies FROM companies");
        const [projectCount] = await db.execute("SELECT COUNT(*) as total_projects FROM projects WHERE deleted_at IS NULL");

        return res.status(200).json({
            success: true,
            stats: {
                total_orgs: orgCounts[0].total_orgs || 0,
                pending_orgs: orgCounts[0].pending_orgs || 0,
                approved_orgs: orgCounts[0].approved_orgs || 0,
                rejected_orgs: orgCounts[0].rejected_orgs || 0,
                suspended_orgs: orgCounts[0].suspended_orgs || 0,
                total_users: userCount[0].total_users || 0,
                total_companies: compCount[0].total_companies || 0,
                total_projects: projectCount[0].total_projects || 0
            }
        });
    } catch (error) {
        console.error("Error in getDeveloperStats:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to load developer stats",
            error: error.message
        });
    }
};

// 2. Get All Organizations (with primary company and admin details)
const getAllOrganizations = async (req, res) => {
    try {
        const { status } = req.query;

        if (isMultiTenantDbEnabled()) {
            const master = getMasterDb();
            let sql = `
                SELECT
                    t.id, t.name, t.slug, t.contact_email AS email, t.status, t.plan,
                    t.deployment_type, t.db_host, t.db_port, t.db_name, t.db_ssl_mode,
                    t.storage_mode, t.storage_endpoint_url, t.storage_base_path,
                    t.schema_version, t.last_error, t.created_at,
                    COALESCE(sc.primary_company_name, CONCAT(t.name, ' Main')) AS primary_company_name,
                    COALESCE(sc.companies_count, 0) AS companies_count,
                    COALESCE(sc.users_count, 0) AS users_count,
                    COALESCE(sc.projects_count, 0) AS projects_count,
                    sc.admin_name, sc.admin_username, sc.admin_email, sc.admin_phone, sc.admin_active
                FROM tenants t
                LEFT JOIN tenant_stats_cache sc ON sc.tenant_id = t.id
            `;
            const params = [];
            if (status && status !== "all") {
                sql += " WHERE t.status = ?";
                params.push(status);
            }
            sql += " ORDER BY CASE WHEN t.status = 'pending' THEN 0 WHEN t.status = 'failed' THEN 1 ELSE 2 END, t.created_at DESC";

            const [tenants] = await master.execute(sql, params);
            const tenantIds = tenants.map((t) => t.id);
            const modulesMap = await getModulesMapForOrgs(tenantIds);

            const enriched = tenants.map((t) => {
                const enabled = modulesMap[t.id] || [...ALL_MODULE_KEYS];
                return {
                    ...t,
                    tenant_url: t.slug ? buildTenantUrl(t.slug) : null,
                    enabled_modules: enabled,
                    enabled_modules_count: enabled.length,
                    total_modules_count: ALL_MODULE_KEYS.length
                };
            });

            return res.status(200).json({
                success: true,
                multiDbMode: true,
                organizations: enriched
            });
        }

        let query = `
            SELECT 
                o.id,
                o.name,
                o.slug,
                o.email,
                COALESCE(o.status, 'pending') as status,
                o.created_at,
                (SELECT c.name FROM companies c WHERE c.organization_id = o.id ORDER BY c.id ASC LIMIT 1) as primary_company_name,
                (SELECT COUNT(*) FROM companies c WHERE c.organization_id = o.id) as companies_count,
                (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) as users_count,
                u_admin.name as admin_name,
                u_admin.username as admin_username,
                u_admin.email as admin_email,
                u_admin.mob_no as admin_phone,
                u_admin.active as admin_active
            FROM organizations o
            LEFT JOIN users u_admin ON u_admin.id = (
                SELECT u_sub.id
                FROM users u_sub
                WHERE u_sub.organization_id = o.id
                  AND u_sub.role = 'admin'
                ORDER BY u_sub.active DESC, u_sub.id ASC
                LIMIT 1
            )
        `;

        const params = [];
        if (status && status !== 'all') {
            query += " WHERE COALESCE(o.status, 'pending') = ?";
            params.push(status);
        }

        query += " ORDER BY CASE WHEN o.status = 'pending' THEN 0 ELSE 1 END, o.created_at DESC";

        const [organizations] = await db.execute(query, params);
        const orgIds = organizations.map((o) => o.id);
        const modulesMap = await getModulesMapForOrgs(orgIds);

        const enriched = organizations.map((o) => {
            const enabled = modulesMap[o.id] || [...ALL_MODULE_KEYS];
            return {
                ...o,
                tenant_url: o.slug ? buildTenantUrl(o.slug) : null,
                enabled_modules: enabled,
                enabled_modules_count: enabled.length,
                total_modules_count: ALL_MODULE_KEYS.length
            };
        });

        return res.status(200).json({
            success: true,
            organizations: enriched
        });
    } catch (error) {
        console.error("Error in getAllOrganizations:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to load organizations",
            error: error.message
        });
    }
};

// 3. Update Organization Status (Approve, Reject, Suspend)
const updateOrganizationStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body; // 'approved' | 'rejected' | 'suspended'

        if (!['approved', 'rejected', 'suspended', 'pending'].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status value"
            });
        }

        if (isMultiTenantDbEnabled()) {
            const master = getMasterDb();
            const tenant = await findMasterTenantById(id);
            if (!tenant) {
                return res.status(404).json({ success: false, message: "Organization not found" });
            }
            await master.execute("UPDATE tenants SET status = ? WHERE id = ?", [status, id]);
            invalidateTenantCache(tenant.slug);
            if (status === "suspended" || status === "rejected") {
                await closeTenantPool(id).catch(() => {});
            }
            if (tenant.db_name && tenant.db_user) {
                await runWithTenant(tenant, async () => {
                    await db.execute("UPDATE organizations SET status = ? WHERE id = ?", [status, id]).catch(() => {});
                }).catch(() => {});
            }
            await logPlatformAudit({
                actorId: req.user?.id,
                actorName: req.user?.name || req.user?.username || "Developer",
                action: `TENANT_STATUS_${status.toUpperCase()}`,
                targetTenantId: Number(id),
                details: { previousStatus: tenant.status, newStatus: status },
                ipAddress: req.ip
            });
            return res.status(200).json({
                success: true,
                message: `Organization "${tenant.name}" has been ${status} successfully.`,
                status
            });
        }

        // Get current organization info
        if (isMultiTenantDbEnabled()) {
            const tenant = await findMasterTenantById(id);
            if (!tenant) {
                return res.status(404).json({ success: false, message: "Organization not found" });
            }
            const previousModules = await getEnabledModulesForOrg(id);
            const updatedModules = await setOrganizationModules(id, modules);
            await logPlatformAudit({
                actorId: req.user?.id,
                actorName: req.user?.name || req.user?.username || "Developer",
                action: "TENANT_MODULES_UPDATED",
                targetTenantId: Number(id),
                details: { previousModules, updatedModules },
                ipAddress: req.ip
            });
            return res.status(200).json({
                success: true,
                message: `Updated module access for "${tenant.name}".`,
                modules: updatedModules
            });
        }

        const [orgRows] = await db.execute("SELECT id, name, slug, status FROM organizations WHERE id = ?", [id]);
        if (orgRows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Organization not found"
            });
        }
        const org = orgRows[0];

        const isPlatformDefaultOrg = Number(org.id) === 1 || (req.user?.organization_id && Number(org.id) === Number(req.user.organization_id));
        if (isPlatformDefaultOrg && (status === 'suspended' || status === 'rejected')) {
            return res.status(403).json({
                success: false,
                message: "The platform default organization cannot be suspended or rejected."
            });
        }

        // Update organization status
        await db.execute(
            "UPDATE organizations SET status = ? WHERE id = ?",
            [status, id]
        );
        invalidateTenantCache(org.slug);

        // Ensure legacy suspended/pending orgs with an inactive primary admin can log in upon approval,
        // without reactivating manually deactivated employees or touching platform developer accounts.
        if (status === 'approved') {
            const [activeAdmins] = await db.execute(
                `SELECT COUNT(*) AS cnt
                 FROM users
                 WHERE organization_id = ?
                   AND role = 'admin'
                   AND active = 1`,
                [id]
            );
            if ((activeAdmins[0]?.cnt || 0) === 0) {
                await db.execute(
                    `UPDATE users
                     SET active = 1
                     WHERE organization_id = ?
                       AND role = 'admin'
                       AND LOWER(COALESCE(role, '')) NOT IN ('super_admin', 'super admin', 'developer')
                     ORDER BY id ASC
                     LIMIT 1`,
                    [id]
                );
            }
        }

        // Audit log
        try {
            await createAuditLog(
                req.user?.id,
                req.user?.name || req.user?.username || 'Developer',
                req.headers['x-device-id'] || 'PLATFORM_PANEL',
                'Organization Approval',
                status.toUpperCase(),
                JSON.stringify({ previousStatus: org.status }),
                JSON.stringify({ newStatus: status, orgId: id, orgName: org.name })
            );
        } catch (logErr) {
            console.warn("Audit log notice:", logErr.message);
        }

        return res.status(200).json({
            success: true,
            message: `Organization "${org.name}" has been ${status} successfully.`,
            status
        });
    } catch (error) {
        console.error("Error in updateOrganizationStatus:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update organization status",
            error: error.message
        });
    }
};

// 4. Create Organization for Client (Developer Provisioning)
const createOrganization = async (req, res) => {
    // Allow long-running remote MySQL schema creation without Node HTTP socket timeout
    if (typeof req.setTimeout === "function") req.setTimeout(300000);
    if (typeof res.setTimeout === "function") res.setTimeout(300000);

    if (isMultiTenantDbEnabled()) {
        try {
            const {
                orgName,
                slug,
                companyName,
                name,
                username,
                email,
                password,
                mob_no,
                status = "approved",
                modules,
                dbMode = "managed",
                externalDb = null,
                storageMode = "local",
                externalStorage = null,
                async: isAsync = false
            } = req.body;

            if (!orgName || !name || !email || !password) {
                return res.status(400).json({
                    success: false,
                    message: "Organization name, administrator name, email, and password are required"
                });
            }

            if (isAsync === true || isAsync === "true" || req.query.async === "true") {
                const job = startProvisioningJob({
                    orgName,
                    slug,
                    companyName,
                    name,
                    username,
                    email,
                    password,
                    mob_no,
                    status,
                    modules,
                    dbMode,
                    externalDb,
                    storageMode,
                    externalStorage,
                    actor: req.user,
                    ipAddress: req.ip
                });
                return res.status(202).json({
                    success: true,
                    async: true,
                    jobId: job.jobId,
                    job
                });
            }

            const result = await provisionMultiDbOrganization({
                orgName,
                slug,
                companyName,
                name,
                username,
                email,
                password,
                mob_no,
                status,
                modules,
                dbMode,
                externalDb,
                storageMode,
                externalStorage,
                actor: req.user,
                ipAddress: req.ip
            });

            return res.status(201).json({
                success: true,
                message: `Organization "${orgName.trim()}" and its isolated database were provisioned successfully!`,
                ...result
            });
        } catch (err) {
            console.error("Error in createOrganization (Multi-DB):", err);
            return res.status(err.statusCode || 500).json({
                success: false,
                message: err.message || "Failed to provision organization",
                error: err.message
            });
        }
    }

    const conn = await db.getConnection();
    let txActive = false;
    try {
        const {
            orgName,
            slug,
            companyName,
            name,
            username,
            email,
            password,
            mob_no,
            status = 'approved',
            modules
        } = req.body;

        if (!orgName || !name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Organization name, administrator name, email, and password are required"
            });
        }

        // Resolve & validate tenant subdomain slug
        let finalSlug;
        if (slug !== undefined && String(slug).trim() !== "") {
            const slugCheck = validateTenantSlug(slug);
            if (!slugCheck.valid) {
                return res.status(400).json({
                    success: false,
                    message: slugCheck.error
                });
            }
            const available = await isOrganizationSlugAvailable(slugCheck.slug);
            if (!available) {
                return res.status(409).json({
                    success: false,
                    message: `Subdomain "${slugCheck.slug}" is already taken. Please choose another.`
                });
            }
            finalSlug = slugCheck.slug;
        } else {
            const baseCandidate = generateCandidateSlug(orgName);
            let candidate = baseCandidate;
            let suffix = 1;
            while (!(await isOrganizationSlugAvailable(candidate))) {
                candidate = `${baseCandidate.slice(0, 56)}-${suffix++}`;
            }
            finalSlug = candidate;
        }

        const finalUsername = (username && username.trim()) ? username.trim() : email.trim().split("@")[0];

        // Check if email already exists globally (usernames are scoped per organization)
        const [existingUsers] = await db.execute(
            "SELECT id FROM users WHERE email = ? LIMIT 1",
            [email.trim()]
        );
        if (existingUsers.length > 0) {
            return res.status(400).json({
                success: false,
                message: "Email is already registered to another account"
            });
        }

        const cleanMobNo = mob_no ? String(mob_no).trim() : null;
        if (cleanMobNo) {
            if (!/^\d{10}$/.test(cleanMobNo)) {
                return res.status(400).json({
                    success: false,
                    message: "Mobile number must be exactly 10 digits"
                });
            }
            const existingMobileUser = await findUserByMobile(cleanMobNo);
            if (existingMobileUser) {
                return res.status(409).json({
                    success: false,
                    message: "Mobile number is already registered to another user"
                });
            }
        }

        const orgStatus = ['approved', 'suspended'].includes(status) ? status : 'approved';
        const assignedModules = Array.isArray(modules)
            ? normalizeModuleKeys(modules)
            : [...ALL_MODULE_KEYS];

        await conn.beginTransaction();
        txActive = true;

        // 1. Create Organization
        let orgId;
        try {
            const [orgResult] = await conn.execute(
                "INSERT INTO organizations (name, slug, email, status) VALUES (?, ?, ?, ?)",
                [orgName.trim(), finalSlug, email.trim(), orgStatus]
            );
            orgId = orgResult.insertId;
        } catch (orgErr) {
            if (orgErr.code === 'ER_BAD_FIELD_ERROR') {
                const [orgResult] = await conn.execute(
                    "INSERT INTO organizations (name) VALUES (?)",
                    [orgName.trim()]
                );
                orgId = orgResult.insertId;
            } else {
                throw orgErr;
            }
        }

        // 2. Create First Primary Company under this Organization
        const compName = (companyName && companyName.trim()) ? companyName.trim() : `${orgName.trim()} Main`;
        let companyId;
        try {
            const [compResult] = await conn.execute(
                "INSERT INTO companies (organization_id, name, email, phone) VALUES (?, ?, ?, ?)",
                [orgId, compName, email.trim(), cleanMobNo]
            );
            companyId = compResult.insertId;
        } catch (compErr) {
            if (compErr.code === 'ER_BAD_FIELD_ERROR') {
                const [compResult] = await conn.execute(
                    "INSERT INTO companies (organization_id, name) VALUES (?, ?)",
                    [orgId, compName]
                );
                companyId = compResult.insertId;
            } else {
                throw compErr;
            }
        }

        // 3. Create Admin User for this Client (org status controls tenant login access)
        const hashedPassword = await bcrypt.hash(password, 10);
        const isActive = 1;

        const [userResult] = await conn.execute(`
            INSERT INTO users (
                name, username, email, password, role,
                organization_id, company_id,
                mob_no, device_verification_required, active
            ) VALUES (?, ?, ?, ?, 'admin', ?, ?, ?, 0, ?)
        `, [
            name.trim(),
            finalUsername,
            email.trim(),
            hashedPassword,
            orgId,
            companyId,
            cleanMobNo,
            isActive
        ]);

        const newUserId = userResult.insertId;

        // 4. Link user to company in user_companies
        try {
            await conn.execute(
                "INSERT IGNORE INTO user_companies (user_id, company_id) VALUES (?, ?)",
                [newUserId, companyId]
            );
        } catch (_) {}

        // 5. Assign Tenant Modules
        await setOrganizationModules(orgId, assignedModules, conn);

        await conn.commit();
        txActive = false;
        invalidateTenantCache(finalSlug);
        const tenantUrl = buildTenantUrl(finalSlug);

        // 6. Audit Log
        try {
            await createAuditLog(
                req.user?.id,
                req.user?.name || req.user?.username || 'Developer',
                req.headers['x-device-id'] || 'PLATFORM_PANEL',
                'Create Client Organization',
                'CREATE',
                null,
                JSON.stringify({
                    orgId,
                    orgName: orgName.trim(),
                    slug: finalSlug,
                    tenantUrl,
                    companyId,
                    companyName: compName,
                    adminId: newUserId,
                    adminEmail: email.trim(),
                    adminUsername: finalUsername,
                    status: orgStatus,
                    modules: assignedModules
                })
            );
        } catch (logErr) {
            console.warn("Audit log notice:", logErr.message);
        }

        return res.status(201).json({
            success: true,
            message: `Organization "${orgName.trim()}" created successfully for client!`,
            organization: {
                id: orgId,
                name: orgName.trim(),
                slug: finalSlug,
                tenant_url: tenantUrl,
                email: email.trim(),
                status: orgStatus,
                primary_company_name: compName,
                companies_count: 1,
                users_count: 1,
                admin_name: name.trim(),
                admin_username: finalUsername,
                admin_email: email.trim(),
                admin_phone: mob_no ? mob_no.trim() : null,
                admin_active: isActive,
                enabled_modules: assignedModules,
                enabled_modules_count: assignedModules.length,
                total_modules_count: ALL_MODULE_KEYS.length,
                created_at: new Date()
            },
            credentials: {
                orgName: orgName.trim(),
                slug: finalSlug,
                tenantUrl,
                adminName: name.trim(),
                email: email.trim(),
                username: finalUsername,
                password: password,
                status: orgStatus,
                modules: assignedModules
            }
        });
    } catch (error) {
        if (txActive) {
            try { await conn.rollback(); } catch (_) {}
        }
        console.error("Error in createOrganization:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create organization for client",
            error: error.message
        });
    } finally {
        conn.release();
    }
};

// 5. Get Canonical Module Catalog
const getAvailableModules = async (req, res) => {
    return res.status(200).json({
        success: true,
        modules: TENANT_MODULES
    });
};

// 6. Update Assigned Modules for an Existing Organization
const updateOrganizationModules = async (req, res) => {
    try {
        const { id } = req.params;
        const { modules } = req.body;

        if (!Array.isArray(modules)) {
            return res.status(400).json({
                success: false,
                message: "modules must be an array of module keys"
            });
        }

        if (isMultiTenantDbEnabled()) {
            const tenant = await findMasterTenantById(id);
            if (!tenant) {
                return res.status(404).json({ success: false, message: "Organization not found" });
            }
            const previousModules = await getEnabledModulesForOrg(id);
            const updatedModules = await setOrganizationModules(id, modules);
            await logPlatformAudit({
                actorId: req.user?.id,
                actorName: req.user?.name || req.user?.username || "Developer",
                action: "TENANT_MODULES_UPDATED",
                targetTenantId: Number(id),
                details: { previousModules, updatedModules },
                ipAddress: req.ip
            });
            return res.status(200).json({
                success: true,
                message: `Updated module access for "${tenant.name}".`,
                modules: updatedModules
            });
        }

        const [orgRows] = await db.execute(
            "SELECT id, name FROM organizations WHERE id = ?",
            [id]
        );
        if (orgRows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Organization not found"
            });
        }
        const org = orgRows[0];

        const previousModules = await getEnabledModulesForOrg(id);
        const updatedModules = await setOrganizationModules(id, modules);

        try {
            await createAuditLog(
                req.user?.id,
                req.user?.name || req.user?.username || 'Developer',
                req.headers['x-device-id'] || 'PLATFORM_PANEL',
                'Organization Modules',
                'UPDATE',
                JSON.stringify({ orgId: id, modules: previousModules }),
                JSON.stringify({ orgId: id, orgName: org.name, modules: updatedModules })
            );
        } catch (logErr) {
            console.warn("Audit log notice:", logErr.message);
        }

        return res.status(200).json({
            success: true,
            message: `Updated module access for "${org.name}".`,
            modules: updatedModules
        });
    } catch (error) {
        console.error("Error in updateOrganizationModules:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update organization modules",
            error: error.message
        });
    }
};

// 7. Check Workspace Subdomain Availability
const checkSlugAvailability = async (req, res) => {
    try {
        const rawSlug = req.query.slug || "";
        const normalized = normalizeSlugInput(rawSlug);
        const validation = validateTenantSlug(normalized);
        if (!validation.valid) {
            return res.status(200).json({
                success: true,
                available: false,
                slug: validation.slug,
                message: validation.error
            });
        }

        const available = isMultiTenantDbEnabled()
            ? await isMasterSlugAvailable(validation.slug)
            : await isOrganizationSlugAvailable(validation.slug);
        return res.status(200).json({
            success: true,
            available,
            slug: validation.slug,
            tenantUrl: buildTenantUrl(validation.slug),
            message: available
                ? `${validation.slug}.${process.env.ROOT_DOMAIN || "myinterlink.in"} is available`
                : `"${validation.slug}" is already taken.`
        });
    } catch (error) {
        console.error("Error in checkSlugAvailability:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to check subdomain availability"
        });
    }
};

// 8. Run Schema Migrations Across Active Tenant DBs
const runTenantMigrationsController = async (req, res) => {
    try {
        if (!isMultiTenantDbEnabled()) {
            return res.status(400).json({
                success: false,
                message: "Multi-tenant database mode is not enabled."
            });
        }
        const ensureBaseSchema = req.body?.ensureBaseSchema === true || req.body?.ensureBaseSchema === "true";
        const result = await migrateAllTenants({ ensureBaseSchema });
        return res.status(200).json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error("Error in runTenantMigrationsController:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to run tenant migrations",
            error: error.message
        });
    }
};

// 9. Test External Remote MySQL Database Connection & Privileges (Option A BYODB)
const testExternalDbController = async (req, res) => {
    try {
        if (!isMultiTenantDbEnabled()) {
            return res.status(400).json({
                success: false,
                message: "Multi-tenant database mode is not enabled."
            });
        }
        const { dbHost, dbPort = 3306, dbName, dbUser, dbPassword, dbSslMode = "auto" } = req.body || {};
        const result = await testExternalDatabase({
            dbHost,
            dbPort,
            dbName,
            dbUser,
            dbPassword,
            dbSslMode
        });
        return res.status(200).json({
            ...result,
            egressIp: (process.env.INTERLINK_EGRESS_IP || "").trim() || null,
            message: `Connected to ${result.host}:${result.port}/${result.dbName} (${result.serverVersion}, ${result.latencyMs}ms, SSL: ${result.resolvedSslMode}).`
        });
    } catch (error) {
        return res.status(error.statusCode || 400).json({
            success: false,
            egressIp: (process.env.INTERLINK_EGRESS_IP || "").trim() || null,
            message: error.message || "Failed to connect to remote MySQL database"
        });
    }
};

// 10. Poll Async Provisioning Job Status
const getProvisioningJobStatusController = async (req, res) => {
    const job = getProvisioningJob(req.params.jobId);
    if (!job) {
        return res.status(404).json({
            success: false,
            message: "Provisioning job not found or expired."
        });
    }
    return res.status(200).json({
        success: true,
        job
    });
};

// 11. Generate cPanel Storage Bridge PHP Script + Secret
const generateCpanelStorageScriptController = async (req, res) => {
    try {
        const { secret, storageRoot = "" } = req.body || {};
        const generated = generateCpanelStorageScript({
            secret: secret && String(secret).trim().length >= 16 ? String(secret).trim() : generateStorageSecret(),
            storageRoot
        });
        return res.status(200).json({
            success: true,
            secret: generated.secret,
            filename: generated.filename,
            script: generated.script
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to generate cPanel storage bridge script."
        });
    }
};

// 12. Test External cPanel Storage Bridge Connection
const testExternalStorageController = async (req, res) => {
    try {
        const { endpointUrl, secret } = req.body || {};
        const result = await testExternalStorage({ endpointUrl, secret });
        return res.status(200).json({
            ...result,
            message: `Verified cPanel storage at ${result.endpointUrl} (PHP ${result.phpVersion}, ${result.latencyMs}ms).`
        });
    } catch (error) {
        return res.status(error.statusCode || 400).json({
            success: false,
            message: error.message || "Failed to connect to cPanel storage bridge."
        });
    }
};

// 13. Update Storage Configuration for an Existing Tenant
const updateOrganizationStorageController = async (req, res) => {
    try {
        if (!isMultiTenantDbEnabled()) {
            return res.status(400).json({
                success: false,
                message: "Multi-tenant mode is required to configure per-tenant external storage."
            });
        }
        const { id } = req.params;
        const tenant = await findMasterTenantById(id);
        if (!tenant) {
            return res.status(404).json({ success: false, message: "Organization not found." });
        }

        const { storageMode = "local", endpointUrl = "", secret = "", storageRoot = "" } = req.body || {};
        const mode = String(storageMode).toLowerCase() === "cpanel_php" ? "cpanel_php" : "local";

        if (mode === "cpanel_php") {
            if (!endpointUrl || !secret) {
                return res.status(400).json({
                    success: false,
                    message: "Endpoint URL and storage secret are required for cPanel storage."
                });
            }
            const verified = await testExternalStorage({ endpointUrl, secret });
            await updateMasterTenantStorage(id, {
                storage_mode: "cpanel_php",
                storage_endpoint_url: verified.endpointUrl,
                storage_secret_encrypted: encryptText(String(secret).trim()),
                storage_base_path: storageRoot ? String(storageRoot).trim().slice(0, 255) : null
            });
        } else {
            await updateMasterTenantStorage(id, {
                storage_mode: "local",
                storage_endpoint_url: null,
                storage_secret_encrypted: null,
                storage_base_path: null
            });
        }

        invalidateTenantCache(tenant.slug);
        await logPlatformAudit({
            actorId: req.user?.id,
            actorName: req.user?.name || req.user?.username || "Developer",
            action: "TENANT_STORAGE_UPDATED",
            targetTenantId: Number(id),
            details: { storage_mode: mode, endpointUrl: mode === "cpanel_php" ? endpointUrl : null },
            ipAddress: req.ip
        });

        return res.status(200).json({
            success: true,
            storage_mode: mode,
            storage_endpoint_url: mode === "cpanel_php" ? endpointUrl : null,
            message: mode === "cpanel_php"
                ? "External cPanel storage enabled and verified."
                : "Switched back to managed local storage."
        });
    } catch (error) {
        return res.status(error.statusCode || 400).json({
            success: false,
            message: error.message || "Failed to update organization storage settings."
        });
    }
};

module.exports = {
    getDeveloperStats,
    getAllOrganizations,
    updateOrganizationStatus,
    createOrganization,
    getAvailableModules,
    updateOrganizationModules,
    checkSlugAvailability,
    runTenantMigrationsController,
    testExternalDbController,
    getProvisioningJobStatusController,
    generateCpanelStorageScriptController,
    testExternalStorageController,
    updateOrganizationStorageController
};
