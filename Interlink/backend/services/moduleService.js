const db = require("../config/db.js");
const { getMasterDb, isMultiTenantDbEnabled } = require("../config/masterDb.js");
const {
    ALL_MODULE_KEYS,
    VALID_MODULE_KEY_SET,
    normalizeModuleKeys,
} = require("../config/moduleRegistry.js");

const getModuleStorage = () => {
    if (isMultiTenantDbEnabled()) {
        return {
            pool: getMasterDb(),
            table: "tenant_modules",
            idCol: "tenant_id"
        };
    }
    return {
        pool: db,
        table: "organization_modules",
        idCol: "organization_id"
    };
};

const CACHE_TTL_MS = 30 * 1000;
const orgModuleCache = new Map(); // orgId -> { modules: Set<string>, expiresAt: number }

const invalidateOrgModulesCache = (organizationId) => {
    if (organizationId === undefined || organizationId === null) {
        orgModuleCache.clear();
        return;
    }
    orgModuleCache.delete(Number(organizationId));
};

/**
 * Resolve enabled module keys for an organization.
 * Backwards-compatible: if an organization has NO rows in organization_modules yet,
 * returns all canonical modules so legacy tenants never lose access unexpectedly.
 */
const getEnabledModulesForOrg = async (organizationId) => {
    const orgId = Number(organizationId || 1);
    const now = Date.now();
    const cached = orgModuleCache.get(orgId);
    if (cached && cached.expiresAt > now) {
        return Array.from(cached.modules);
    }

    try {
        const storage = getModuleStorage();
        const [rows] = await storage.pool.execute(
            `SELECT module_key, is_enabled FROM ${storage.table} WHERE ${storage.idCol} = ?`,
            [orgId]
        );

        let enabledSet;
        if (rows.length === 0) {
            enabledSet = new Set(ALL_MODULE_KEYS);
        } else {
            enabledSet = new Set();
            for (const row of rows) {
                if (row.is_enabled === 1 || row.is_enabled === true) {
                    if (VALID_MODULE_KEY_SET.has(row.module_key)) {
                        enabledSet.add(row.module_key);
                    }
                }
            }
        }

        orgModuleCache.set(orgId, {
            modules: enabledSet,
            expiresAt: now + CACHE_TTL_MS,
        });

        return Array.from(enabledSet);
    } catch (err) {
        // Fallback if table does not exist yet during very early boot
        if (err.code === "ER_NO_SUCH_TABLE") {
            return [...ALL_MODULE_KEYS];
        }
        throw err;
    }
};

const isModuleEnabledForOrg = async (organizationId, moduleKey) => {
    if (!moduleKey) return true;
    const enabled = await getEnabledModulesForOrg(organizationId);
    return enabled.includes(moduleKey);
};

/**
 * Persist exact enabled module list for an organization (transactional).
 * Every canonical module key is stored with is_enabled = 1 or 0 so
 * unconfigured orgs vs intentionally zero-module orgs are clearly distinguished.
 */
const setOrganizationModules = async (organizationId, enabledModuleKeys, externalConn = null) => {
    const orgId = Number(organizationId);
    const normalized = new Set(normalizeModuleKeys(enabledModuleKeys));

    const storage = getModuleStorage();
    const runWithConn = async (conn) => {
        for (const key of ALL_MODULE_KEYS) {
            const isEnabled = normalized.has(key) ? 1 : 0;
            await conn.execute(
                `INSERT INTO ${storage.table} (${storage.idCol}, module_key, is_enabled)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled)`,
                [orgId, key, isEnabled]
            );
        }
    };

    if (externalConn) {
        await runWithConn(externalConn);
    } else {
        const conn = await storage.pool.getConnection();
        try {
            await conn.beginTransaction();
            await runWithConn(conn);
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    invalidateOrgModulesCache(orgId);
    return Array.from(normalized);
};

/**
 * Batch fetch enabled modules map { [orgId]: string[] } for developer list views.
 */
const getModulesMapForOrgs = async (orgIds = []) => {
    const map = {};
    if (!Array.isArray(orgIds) || orgIds.length === 0) return map;

    const cleanIds = orgIds.map((id) => Number(id)).filter((id) => !isNaN(id) && id > 0);
    if (cleanIds.length === 0) return map;

    try {
        const storage = getModuleStorage();
        const placeholders = cleanIds.map(() => "?").join(", ");
        const [rows] = await storage.pool.execute(
            `SELECT ${storage.idCol} AS org_ref_id, module_key, is_enabled
             FROM ${storage.table}
             WHERE ${storage.idCol} IN (${placeholders})`,
            cleanIds
        );

        const configuredOrgs = new Set();
        for (const row of rows) {
            const oid = Number(row.org_ref_id);
            configuredOrgs.add(oid);
            if (!map[oid]) map[oid] = [];
            if ((row.is_enabled === 1 || row.is_enabled === true) && VALID_MODULE_KEY_SET.has(row.module_key)) {
                map[oid].push(row.module_key);
            }
        }

        // Legacy orgs without explicit rows default to all modules
        for (const oid of cleanIds) {
            if (!configuredOrgs.has(oid)) {
                map[oid] = [...ALL_MODULE_KEYS];
            }
        }

        return map;
    } catch (err) {
        if (err.code === "ER_NO_SUCH_TABLE") {
            for (const oid of cleanIds) {
                map[oid] = [...ALL_MODULE_KEYS];
            }
            return map;
        }
        throw err;
    }
};

module.exports = {
    getEnabledModulesForOrg,
    isModuleEnabledForOrg,
    setOrganizationModules,
    getModulesMapForOrgs,
    invalidateOrgModulesCache,
};
