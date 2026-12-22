const { findOrganizationBySlug } = require("../models/companyModel.js");
const { findMasterTenantBySlug, findMasterTenantByDomain } = require("../models/masterModel.js");
const { isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { runWithTenantContext } = require("../config/tenantContext.js");
const { getTenantPool } = require("../config/tenantPoolManager.js");
const {
    extractHostInfo,
    normalizeSlugInput,
    buildTenantUrl
} = require("../utils/tenantSlug.js");

const CACHE_TTL_MS = 60 * 1000;
const tenantBySlugCache = new Map(); // slug -> { value: org|null, expiresAt: number }

const invalidateTenantCache = (slug = null) => {
    if (!slug) {
        tenantBySlugCache.clear();
        return;
    }
    tenantBySlugCache.delete(normalizeSlugInput(slug));
};

const getCachedTenantBySlug = async (slug) => {
    const clean = normalizeSlugInput(slug);
    if (!clean) return null;

    const now = Date.now();
    const cached = tenantBySlugCache.get(clean);
    if (cached && cached.expiresAt > now) {
        return cached.value;
    }

    const org = isMultiTenantDbEnabled()
        ? await findMasterTenantBySlug(clean)
        : await findOrganizationBySlug(clean);

    const sanitized = org
        ? {
            id: org.id,
            name: org.name,
            slug: org.slug,
            status: org.status || "pending",
            logo_url: org.logo_url || null,
            login_logo_url: org.login_logo_url || null,
            login_image_url: org.login_image_url || null,
            theme_config: org.theme_config || null,
            url: buildTenantUrl(org.slug),
            deployment_type: org.deployment_type || "cloud",
            db_host: org.db_host || null,
            db_port: org.db_port || 3306,
            db_name: org.db_name || null,
            db_user: org.db_user || null,
            db_pass_encrypted: org.db_pass_encrypted || null,
            db_ssl_mode: org.db_ssl_mode || "disabled",
            storage_mode: org.storage_mode || "local",
            storage_endpoint_url: org.storage_endpoint_url || null,
            storage_secret_encrypted: org.storage_secret_encrypted || null,
            storage_base_path: org.storage_base_path || null
        }
        : null;

    tenantBySlugCache.set(clean, {
        value: sanitized,
        expiresAt: now + CACHE_TTL_MS
    });
    return sanitized;
};

/**
 * Resolves tenant metadata from a host header + optional x-tenant-slug fallback
 * (mobile apps or root-domain dev tools). Explicit subdomains always take precedence.
 */
const resolveHostTenant = async (rawHostHeader, headerSlug = null) => {
    const hostInfo = extractHostInfo(rawHostHeader);

    let effectiveSlug = hostInfo.subdomainSlug;
    let isRootDomain = hostInfo.isRootDomain;

    // Allow mobile / API clients hitting root domain or localhost to pass x-tenant-slug
    if (isRootDomain && headerSlug) {
        const cleanHeaderSlug = normalizeSlugInput(headerSlug);
        if (cleanHeaderSlug) {
            effectiveSlug = cleanHeaderSlug;
            isRootDomain = false;
        }
    }

    // Support custom verified domains in multi-tenant DB mode
    if (isRootDomain && isMultiTenantDbEnabled() && hostInfo.hostname) {
        const customDomainTenant = await findMasterTenantByDomain(hostInfo.hostname).catch(() => null);
        if (customDomainTenant) {
            return {
                isRootDomain: false,
                tenant: customDomainTenant,
                tenantMissing: false,
                requestedTenantSlug: customDomainTenant.slug,
                hostInfo
            };
        }
    }

    if (isRootDomain || !effectiveSlug) {
        return {
            isRootDomain: true,
            tenant: null,
            tenantMissing: false,
            requestedTenantSlug: null,
            hostInfo
        };
    }

    const tenant = await getCachedTenantBySlug(effectiveSlug);
    if (!tenant) {
        return {
            isRootDomain: false,
            tenant: null,
            tenantMissing: true,
            requestedTenantSlug: effectiveSlug,
            hostInfo
        };
    }

    return {
        isRootDomain: false,
        tenant,
        tenantMissing: false,
        requestedTenantSlug: effectiveSlug,
        hostInfo
    };
};

const tenantMiddleware = async (req, res, next) => {
    try {
        const rawHost = req.headers["x-forwarded-host"] || req.headers.host || "";
        const headerSlug = req.headers["x-tenant-slug"] || req.headers["tenant-slug"] || null;

        const resolved = await resolveHostTenant(rawHost, headerSlug);
        req.isRootDomain = resolved.isRootDomain;
        req.tenant = resolved.tenant;
        req.tenantMissing = resolved.tenantMissing;
        req.requestedTenantSlug = resolved.requestedTenantSlug;
        req.tenantHostInfo = resolved.hostInfo;

        if (isMultiTenantDbEnabled() && resolved.tenant && resolved.tenant.db_name && resolved.tenant.db_user) {
            try {
                const pool = await getTenantPool(resolved.tenant);
                return runWithTenantContext({ tenant: resolved.tenant, pool }, () => next());
            } catch (poolErr) {
                console.error(`[TenantMiddleware] Failed acquiring DB pool for "${resolved.tenant.slug}":`, poolErr.message);
                return res.status(503).json({
                    success: false,
                    code: "TENANT_DB_UNAVAILABLE",
                    message: "Workspace database is temporarily unavailable."
                });
            }
        }

        next();
    } catch (err) {
        console.error("[TenantMiddleware] Resolution error:", err.message);
        req.isRootDomain = true;
        req.tenant = null;
        req.tenantMissing = false;
        next();
    }
};

module.exports = {
    tenantMiddleware,
    resolveHostTenant,
    getCachedTenantBySlug,
    invalidateTenantCache
};
