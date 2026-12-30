const fs = require("fs");
const path = require("path");
const Jimp = require("jimp");
const db = require("../config/db.js");
const { uploadDir, removeUploadFile } = require("../config/uploadConfig.js");
const { persistUploadedFile, cleanupTempFile } = require("../middleware/uploadMiddleware.js");
const storageService = require("../services/storageService.js");
const {
    findOrganizationById,
    updateOrganizationBranding,
    findCompaniesByOrgId,
    findCompanyById,
    createCompanyRecord,
    getUserCompanies,
    checkUserCompanyAccess
} = require("../models/companyModel.js");
const { isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { updateMasterTenantBranding } = require("../models/masterModel.js");
const { invalidateTenantCache } = require("../middleware/tenantMiddleware.js");
const { logRequestAudit } = require("../models/auditLogModel.js");

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const ALLOWED_LOGO_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

const sanitizeHex = (val, fallback) => {
    if (typeof val === "string" && HEX_COLOR_RE.test(val.trim())) {
        return val.trim().toUpperCase();
    }
    return fallback;
};

const sanitizeThemeConfig = (raw) => {
    if (!raw) return null;
    let parsed = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }
    if (typeof parsed !== "object" || parsed === null) return null;

    const s = parsed.sidebar && typeof parsed.sidebar === "object" ? parsed.sidebar : {};
    const d = parsed.datatable && typeof parsed.datatable === "object" ? parsed.datatable : {};

    return {
        sidebar: {
            preset: typeof s.preset === "string" ? s.preset.slice(0, 40) : "interlink-navy",
            leftBg: sanitizeHex(s.leftBg, "#071328"),
            rightBg: sanitizeHex(s.rightBg, "#0B1931"),
            leftIconColor: sanitizeHex(s.leftIconColor, "#CBD5E1"),
            rightIconColor: sanitizeHex(s.rightIconColor, "#E2E8F0"),
            accent: sanitizeHex(s.accent, "#2563EB"),
            text: sanitizeHex(s.text, "#E2E8F0"),
        },
        datatable: {
            preset: typeof d.preset === "string" ? d.preset.slice(0, 40) : "interlink-navy",
            headerBg: sanitizeHex(d.headerBg, "#17365D"),
            headerText: sanitizeHex(d.headerText, "#FFFFFF"),
            headerBorder: sanitizeHex(d.headerBorder, "#102642"),
            accent: sanitizeHex(d.accent, "#17365D"),
        },
    };
};

const removeLocalLogoFile = (logoUrl, tenantId = null, tenant = null) => {
    removeUploadFile(logoUrl, tenantId);
    if (logoUrl && typeof logoUrl === "string" && logoUrl.startsWith("/uploads/")) {
        const relKey = logoUrl.replace(/^\/uploads\//, "").replace(/^\/+/, "");
        if (relKey) {
            storageService.deleteObject({ tenant, scope: "public", key: relKey }).catch(() => {});
        }
    }
};

// 1. Get all companies under the authenticated user's organization
const getCompanies = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const userId = req.user?.id;
        const isSuperOrAdmin = req.user?.role === "admin" || req.user?.role === "super_admin" || req.user?.role === "super admin" || req.user?.role === "developer";
        const scopeAll = req.query.scope === "all" || req.query.all === "true";

        let companies = [];
        if (isSuperOrAdmin || scopeAll) {
            companies = await findCompaniesByOrgId(organizationId);
        } else {
            companies = await getUserCompanies(userId);
            // If user has no specific user_companies assigned yet, fallback to active company or all org companies
            if (companies.length === 0) {
                const defaultComp = await findCompanyById(req.user?.company_id || 1);
                if (defaultComp && defaultComp.organization_id === organizationId) {
                    companies = [defaultComp];
                } else {
                    companies = await findCompaniesByOrgId(organizationId);
                }
            }
        }

        return res.status(200).json({
            success: true,
            companies
        });
    } catch (error) {
        console.error("Error in getCompanies:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch companies",
            error: error.message
        });
    }
};

// 2. Create a new company under the user's organization
const createCompany = async (req, res) => {
    try {
        const { name, email, phone, default_currency, defaultCurrency } = req.body;
        const organizationId = req.user?.organization_id || 1;

        if (!name || name.trim() === "") {
            return res.status(400).json({
                success: false,
                message: "Company name is required"
            });
        }

        const currency = (default_currency || defaultCurrency || "INR").trim().toUpperCase().slice(0, 10);

        const newCompany = await createCompanyRecord(
            organizationId,
            name.trim(),
            email || null,
            phone || null,
            currency
        );

        await logRequestAudit(req, "Company Master", "created", null, {
            id: newCompany.id,
            name: newCompany.name,
            email: newCompany.email,
            phone: newCompany.phone,
            default_currency: newCompany.default_currency
        }, { companyId: newCompany.id, organizationId });

        return res.status(201).json({
            success: true,
            message: "Company created successfully",
            company: newCompany
        });
    } catch (error) {
        console.error("Error in createCompany:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create company",
            error: error.message
        });
    }
};

// 3. Get single company details
const getCompanyDetails = async (req, res) => {
    try {
        const { id } = req.params;
        const company = await findCompanyById(id);

        if (!company) {
            return res.status(404).json({
                success: false,
                message: "Company not found"
            });
        }

        return res.status(200).json({
            success: true,
            company
        });
    } catch (error) {
        console.error("Error in getCompanyDetails:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch company details",
            error: error.message
        });
    }
};

// 4. Switch active company for the logged-in user
const switchActiveCompany = async (req, res) => {
    try {
        const { companyId } = req.body;
        const userId = req.user?.id;
        const organizationId = req.user?.organization_id || 1;
        const isSuperOrAdmin = req.user?.role === "admin" || req.user?.role === "super_admin" || req.user?.role === "super admin" || req.user?.role === "developer";

        if (!companyId) {
            return res.status(400).json({
                success: false,
                message: "companyId is required"
            });
        }

        // Verify company exists under this org
        const company = await findCompanyById(companyId);
        if (!company || company.organization_id !== organizationId) {
            return res.status(403).json({
                success: false,
                message: "You do not have access to this company"
            });
        }

        // For non-admin employees, verify they have been granted access to this company
        if (!isSuperOrAdmin) {
            const hasAccess = await checkUserCompanyAccess(userId, companyId);
            if (!hasAccess && req.user?.company_id !== parseInt(companyId, 10)) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to access this company"
                });
            }
        }

        await db.execute(
            "UPDATE users SET company_id = ? WHERE id = ?",
            [companyId, userId]
        );

        return res.status(200).json({
            success: true,
            message: `Switched active company to ${company.name}`,
            activeCompany: company
        });
    } catch (error) {
        console.error("Error in switchActiveCompany:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to switch active company",
            error: error.message
        });
    }
};

// 5. Update company details
const updateCompany = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, email, phone, default_currency, defaultCurrency } = req.body;
        const organizationId = req.user?.organization_id || 1;

        if (!name || name.trim() === "") {
            return res.status(400).json({
                success: false,
                message: "Company name is required"
            });
        }

        // Verify company exists and belongs to this organization
        const company = await findCompanyById(id);
        if (!company || company.organization_id !== organizationId) {
            return res.status(403).json({
                success: false,
                message: "You do not have access to this company"
            });
        }

        const currency = (default_currency || defaultCurrency || company.default_currency || "INR").trim().toUpperCase().slice(0, 10);

        await db.execute(
            "UPDATE companies SET name = ?, email = ?, phone = ?, default_currency = ? WHERE id = ? AND organization_id = ?",
            [name.trim(), email ? email.trim() : null, phone ? phone.trim() : null, currency, id, organizationId]
        );

        await logRequestAudit(
            req,
            "Company Master",
            "updated",
            { id: company.id, name: company.name, email: company.email, phone: company.phone, default_currency: company.default_currency },
            { id: parseInt(id, 10), name: name.trim(), email: email ? email.trim() : null, phone: phone ? phone.trim() : null, default_currency: currency },
            { companyId: parseInt(id, 10), organizationId }
        );

        return res.status(200).json({
            success: true,
            message: "Company updated successfully",
            company: {
                id: parseInt(id, 10),
                organization_id: organizationId,
                name: name.trim(),
                email: email ? email.trim() : null,
                phone: phone ? phone.trim() : null,
                default_currency: currency
            }
        });
    } catch (error) {
        console.error("Error in updateCompany:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update company",
            error: error.message
        });
    }
};

// 6. Delete company
const deleteCompany = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user?.organization_id || 1;

        // Ensure at least one company remains
        const companies = await findCompaniesByOrgId(organizationId);
        if (companies.length <= 1) {
            return res.status(400).json({
                success: false,
                message: "You cannot delete the only remaining company in your organization."
            });
        }

        // Verify company belongs to this organization
        const company = await findCompanyById(id);
        if (!company || company.organization_id !== organizationId) {
            return res.status(403).json({
                success: false,
                message: "Company not found or access denied"
            });
        }

        await db.execute(
            "DELETE FROM companies WHERE id = ? AND organization_id = ?",
            [id, organizationId]
        );

        await logRequestAudit(
            req,
            "Company Master",
            "deleted",
            { id: company.id, name: company.name, email: company.email },
            null,
            { companyId: parseInt(id, 10), organizationId }
        );

        return res.status(200).json({
            success: true,
            message: "Company deleted successfully"
        });
    } catch (error) {
        console.error("Error in deleteCompany:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete company",
            error: error.message
        });
    }
};

// 7. Get organization branding & theme for the authenticated user's organization
const getOrganizationBranding = async (req, res) => {
    try {
        const organizationId = req.user?.organization_id || 1;
        const organization = await findOrganizationById(organizationId);
        if (!organization) {
            return res.status(404).json({
                success: false,
                message: "Organization not found"
            });
        }
        return res.status(200).json({
            success: true,
            organization: {
                id: organization.id,
                name: organization.name,
                slug: organization.slug || null,
                email: organization.email,
                logo_url: organization.logo_url || null,
                login_logo_url: organization.login_logo_url || null,
                login_image_url: organization.login_image_url || null,
                theme_config: organization.theme_config || null
            }
        });
    } catch (error) {
        console.error("Error in getOrganizationBranding:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch organization branding",
            error: error.message
        });
    }
};

// 8. Update organization name, logos, login image, and theme (admin or users with organization_master update permission)
const BRANDING_IMAGE_FIELDS = [
    { field: "logo", column: "logo_url", removeKey: "remove_logo", label: "Sidebar logo", maxDim: 512 },
    { field: "login_logo", column: "login_logo_url", removeKey: "remove_login_logo", label: "Login page logo", maxDim: 640 },
    { field: "login_image", column: "login_image_url", removeKey: "remove_login_image", label: "Login page image", maxDim: 1100 }
];

// Server-side resize/compress fallback for large PNG/JPG uploads
const optimizeBrandingImageOnDisk = async (file, maxDim) => {
    try {
        const ext = path.extname(file.path || file.originalname || "").toLowerCase();
        if (![".png", ".jpg", ".jpeg"].includes(ext) || !file.path) return;
        const img = await Jimp.read(file.path);
        const w = img.bitmap.width;
        const h = img.bitmap.height;
        const needsResize = w > maxDim || h > maxDim;
        if (!needsResize && file.size <= 180 * 1024) return;
        if (needsResize) {
            img.scaleToFit(maxDim, maxDim);
        }
        if (ext === ".jpg" || ext === ".jpeg") {
            img.quality(80);
        }
        await img.writeAsync(file.path);
    } catch (err) {
        console.warn("[Branding] Image optimization skipped:", err.message);
    }
};

const serializeOrganizationBranding = (org) => ({
    id: org.id,
    name: org.name,
    slug: org.slug || null,
    email: org.email,
    logo_url: org.logo_url || null,
    login_logo_url: org.login_logo_url || null,
    login_image_url: org.login_image_url || null,
    theme_config: org.theme_config || null
});

const updateOrganizationBrandingHandler = async (req, res) => {
    const uploaded = [];
    for (const { field } of BRANDING_IMAGE_FIELDS) {
        const f = req.files?.[field]?.[0];
        if (f) uploaded.push(f);
    }
    const cleanupUploads = (organizationId) => {
        uploaded.forEach((f) => {
            cleanupTempFile(f);
            removeLocalLogoFile(`/uploads/${f.filename}`, organizationId, req.tenant);
        });
    };

    try {
        const organizationId = req.user?.organization_id || 1;

        const existingOrg = await findOrganizationById(organizationId);
        if (!existingOrg) {
            cleanupUploads(organizationId);
            return res.status(404).json({
                success: false,
                message: "Organization not found"
            });
        }

        const { name, theme_config, reset_theme } = req.body;
        const trimmedName = typeof name === "string" ? name.trim() : "";
        if (!trimmedName) {
            cleanupUploads(organizationId);
            return res.status(400).json({
                success: false,
                message: "Organization name is required"
            });
        }

        // Validate every uploaded image before touching anything
        for (const { field, label } of BRANDING_IMAGE_FIELDS) {
            const file = req.files?.[field]?.[0];
            if (!file) continue;
            const ext = path.extname(file.originalname || "").toLowerCase();
            if (!ALLOWED_LOGO_EXTS.has(ext) || !String(file.mimetype || "").startsWith("image/")) {
                cleanupUploads(organizationId);
                return res.status(400).json({
                    success: false,
                    message: `${label} must be a PNG, JPG, WEBP, or GIF image.`
                });
            }
        }

        const nextImages = {};
        for (const { field, column, removeKey, maxDim } of BRANDING_IMAGE_FIELDS) {
            const file = req.files?.[field]?.[0];
            const existing = existingOrg[column] || null;
            const removeFlag = req.body[removeKey] === true || req.body[removeKey] === "true";
            if (file) {
                await optimizeBrandingImageOnDisk(file, maxDim);
                await persistUploadedFile(req, file, "public");
                if (existing) removeLocalLogoFile(existing, organizationId, req.tenant);
                nextImages[column] = `/uploads/${file.filename}`;
            } else if (removeFlag) {
                if (existing) removeLocalLogoFile(existing, organizationId, req.tenant);
                nextImages[column] = null;
            } else {
                nextImages[column] = existing;
            }
        }

        let nextThemeConfig = existingOrg.theme_config || null;
        if (reset_theme === true || reset_theme === "true") {
            nextThemeConfig = null;
        } else if (theme_config !== undefined) {
            const sanitized = sanitizeThemeConfig(theme_config);
            if (!sanitized) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid theme configuration payload"
                });
            }
            nextThemeConfig = sanitized;
        }

        const payload = {
            name: trimmedName.slice(0, 150),
            logo_url: nextImages.logo_url,
            login_logo_url: nextImages.login_logo_url,
            login_image_url: nextImages.login_image_url,
            theme_config: nextThemeConfig
        };

        const updatedOrg = await updateOrganizationBranding(organizationId, payload);

        if (isMultiTenantDbEnabled()) {
            await updateMasterTenantBranding(organizationId, payload).catch((err) => {
                console.warn("[Branding] Failed syncing branding to master tenants table:", err.message);
            });
        }

        invalidateTenantCache(updatedOrg?.slug || existingOrg?.slug);

        await logRequestAudit(
            req,
            "Organization Master",
            "updated",
            { name: existingOrg.name, logo_url: existingOrg.logo_url, login_logo_url: existingOrg.login_logo_url, login_image_url: existingOrg.login_image_url },
            { name: payload.name, logo_url: payload.logo_url, login_logo_url: payload.login_logo_url, login_image_url: payload.login_image_url, theme_updated: theme_config !== undefined || reset_theme === true || reset_theme === "true" },
            { organizationId }
        );

        return res.status(200).json({
            success: true,
            message: "Organization branding & theme updated successfully",
            organization: serializeOrganizationBranding(updatedOrg)
        });
    } catch (error) {
        console.error("Error in updateOrganizationBrandingHandler:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update organization branding",
            error: error.message
        });
    }
};

module.exports = {
    getCompanies,
    createCompany,
    getCompanyDetails,
    switchActiveCompany,
    updateCompany,
    deleteCompany,
    getOrganizationBranding,
    updateOrganizationBrandingHandler
};
