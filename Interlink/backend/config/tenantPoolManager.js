const mysql = require("mysql2/promise");
const { getMasterDb, isMultiTenantDbEnabled } = require("./masterDb.js");
const { runWithTenantContext } = require("./tenantContext.js");
const { decryptText } = require("../utils/encryption.js");

const MAX_ACTIVE_POOLS = Math.max(5, parseInt(process.env.MAX_ACTIVE_TENANT_POOLS, 10) || 30);
const PER_TENANT_POOL_SIZE = Math.max(1, parseInt(process.env.TENANT_DB_POOL_SIZE, 10) || 3);
const CONNECT_TIMEOUT_MS = Math.max(2000, parseInt(process.env.TENANT_DB_CONNECT_TIMEOUT_MS, 10) || 8000);

// Map<number, { pool: Pool, signature: string, lastUsedAt: number, dbName: string }>
const tenantPools = new Map();

function buildSignature(tenant) {
    return `${tenant.db_host || "localhost"}:${tenant.db_port || 3306}:${tenant.db_name}:${tenant.db_user}:${tenant.db_ssl_mode || "disabled"}`;
}

async function resolveTenantRecord(tenantOrId) {
    if (tenantOrId && typeof tenantOrId === "object" && tenantOrId.db_name && tenantOrId.db_user) {
        return tenantOrId;
    }
    const idOrSlug = typeof tenantOrId === "object" ? (tenantOrId?.id || tenantOrId?.slug) : tenantOrId;
    if (!idOrSlug) {
        throw new Error("Tenant identifier is required to resolve database pool.");
    }
    const master = getMasterDb();
    const [rows] = await master.execute(
        "SELECT * FROM tenants WHERE id = ? OR slug = ? LIMIT 1",
        [idOrSlug, String(idOrSlug)]
    );
    if (rows.length === 0) {
        throw new Error(`Tenant '${idOrSlug}' not found in master registry.`);
    }
    return rows[0];
}

function evictOldestIfNeeded(excludeTenantId = null) {
    if (tenantPools.size < MAX_ACTIVE_POOLS) return;

    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [key, entry] of tenantPools.entries()) {
        if (excludeTenantId !== null && key === Number(excludeTenantId)) continue;
        if (entry.lastUsedAt < oldestTime) {
            oldestTime = entry.lastUsedAt;
            oldestKey = key;
        }
    }

    if (oldestKey !== null) {
        const entry = tenantPools.get(oldestKey);
        tenantPools.delete(oldestKey);
        if (entry?.pool) {
            entry.pool.end().catch(() => {});
        }
    }
}

async function getTenantPool(tenantOrId) {
    const tenant = await resolveTenantRecord(tenantOrId);
    const tenantId = Number(tenant.id);

    if (!tenant.db_name || !tenant.db_user) {
        throw new Error(`Tenant '${tenant.slug || tenantId}' has no provisioned database configured.`);
    }

    const signature = buildSignature(tenant);
    const existing = tenantPools.get(tenantId);
    if (existing && existing.signature === signature) {
        existing.lastUsedAt = Date.now();
        return existing.pool;
    }

    if (existing) {
        tenantPools.delete(tenantId);
        existing.pool.end().catch(() => {});
    }

    evictOldestIfNeeded(tenantId);

    const plainPassword = tenant.db_pass_encrypted
        ? decryptText(tenant.db_pass_encrypted)
        : (tenant.db_password || "");

    const poolConfig = {
        host: tenant.db_host || "localhost",
        port: parseInt(tenant.db_port, 10) || 3306,
        user: tenant.db_user,
        password: plainPassword,
        database: tenant.db_name,
        dateStrings: ["DATE"],
        waitForConnections: true,
        connectionLimit: PER_TENANT_POOL_SIZE,
        queueLimit: 25,
        connectTimeout: CONNECT_TIMEOUT_MS,
        enableKeepAlive: true
    };

    const sslMode = String(tenant.db_ssl_mode || "").toLowerCase();
    if (sslMode === "required") {
        poolConfig.ssl = { rejectUnauthorized: true };
    } else if (sslMode === "tls_no_verify") {
        poolConfig.ssl = { rejectUnauthorized: false };
    } else if (tenant.deployment_type === "on_premise" && sslMode !== "disabled" && process.env.ONPREM_SSL_REJECT_UNAUTHORIZED !== "false") {
        poolConfig.ssl = { rejectUnauthorized: true };
    }

    const pool = mysql.createPool(poolConfig);
    tenantPools.set(tenantId, {
        pool,
        signature,
        dbName: tenant.db_name,
        lastUsedAt: Date.now()
    });
    return pool;
}

async function runWithTenant(tenantOrId, fn) {
    if (!isMultiTenantDbEnabled()) {
        return fn();
    }
    const tenant = await resolveTenantRecord(tenantOrId);
    const pool = await getTenantPool(tenant);
    return runWithTenantContext({ tenant, pool }, fn);
}

async function closeTenantPool(tenantId) {
    const id = Number(tenantId);
    const entry = tenantPools.get(id);
    if (entry) {
        tenantPools.delete(id);
        await entry.pool.end().catch(() => {});
    }
}

async function closeAllTenantPools() {
    const entries = Array.from(tenantPools.values());
    tenantPools.clear();
    await Promise.all(entries.map((e) => e.pool.end().catch(() => {})));
}

function getTenantPoolStats() {
    return {
        activePools: tenantPools.size,
        maxActivePools: MAX_ACTIVE_POOLS,
        perTenantPoolSize: PER_TENANT_POOL_SIZE,
        tenants: Array.from(tenantPools.entries()).map(([id, entry]) => ({
            tenantId: id,
            dbName: entry.dbName,
            lastUsedAt: new Date(entry.lastUsedAt).toISOString()
        }))
    };
}

module.exports = {
    getTenantPool,
    runWithTenant,
    closeTenantPool,
    closeAllTenantPools,
    getTenantPoolStats
};
