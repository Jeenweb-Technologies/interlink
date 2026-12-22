const https = require("https");

function getCpanelConfig() {
    const host = String(process.env.CPANEL_HOST || "").trim();
    const port = parseInt(process.env.CPANEL_PORT, 10) || 2083;
    const user = String(process.env.CPANEL_USER || "").trim();
    const token = String(process.env.CPANEL_API_TOKEN || "").trim();

    if (!host || !user || !token) {
        throw new Error("cPanel API configuration is incomplete (CPANEL_HOST, CPANEL_USER, CPANEL_API_TOKEN are required).");
    }

    return {
        host,
        port,
        user,
        token,
        rejectUnauthorized: String(process.env.CPANEL_ALLOW_SELF_SIGNED || "").toLowerCase() !== "true"
    };
}

function buildCpanelDbIdentifiers(tenantId) {
    const cfg = getCpanelConfig();
    const prefix = `${cfg.user}_`;
    // Keep MySQL user <= 16 chars if CPANEL_SHORT_USERNAMES=true (for MySQL 5.7/older MariaDB)
    const idStr = String(tenantId);
    const dbName = `${prefix}il_t${idStr}`.slice(0, 64);
    const dbUser = `${prefix}u${idStr}`.slice(0, 32);
    return { dbName, dbUser };
}

function callCpanelUapi(moduleName, funcName, params = {}) {
    const cfg = getCpanelConfig();
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null) {
            qs.append(k, String(v));
        }
    });

    const path = `/execute/${encodeURIComponent(moduleName)}/${encodeURIComponent(funcName)}?${qs.toString()}`;

    return new Promise((resolve, reject) => {
        const req = https.request(
            {
                hostname: cfg.host,
                port: cfg.port,
                path,
                method: "GET",
                rejectUnauthorized: cfg.rejectUnauthorized,
                headers: {
                    Authorization: `cpanel ${cfg.user}:${cfg.token}`,
                    Accept: "application/json"
                }
            },
            (res) => {
                let raw = "";
                res.on("data", (chunk) => {
                    raw += chunk;
                });
                res.on("end", () => {
                    let parsed;
                    try {
                        parsed = JSON.parse(raw);
                    } catch {
                        return reject(new Error(`cPanel UAPI ${moduleName}::${funcName} returned non-JSON (${res.statusCode}): ${raw.slice(0, 200)}`));
                    }

                    if (res.statusCode >= 400 || Number(parsed?.status) === 0) {
                        const errList = Array.isArray(parsed?.errors) ? parsed.errors.join("; ") : "";
                        return reject(new Error(errList || `cPanel UAPI ${moduleName}::${funcName} failed (HTTP ${res.statusCode})`));
                    }
                    resolve(parsed);
                });
            }
        );

        req.setTimeout(25000, () => {
            req.destroy(new Error(`cPanel UAPI ${moduleName}::${funcName} timed out`));
        });
        req.on("error", reject);
        req.end();
    });
}

async function createDatabase(dbName) {
    return callCpanelUapi("Mysql", "create_database", { name: dbName });
}

async function createDatabaseUser(dbUser, password) {
    return callCpanelUapi("Mysql", "create_user", { name: dbUser, password });
}

async function grantAllPrivileges(dbUser, dbName) {
    return callCpanelUapi("Mysql", "set_privileges_on_database", {
        user: dbUser,
        database: dbName,
        privileges: "ALL PRIVILEGES"
    });
}

async function deleteDatabase(dbName) {
    return callCpanelUapi("Mysql", "delete_database", { name: dbName });
}

async function deleteDatabaseUser(dbUser) {
    return callCpanelUapi("Mysql", "delete_user", { name: dbUser });
}

module.exports = {
    getCpanelConfig,
    buildCpanelDbIdentifiers,
    callCpanelUapi,
    createDatabase,
    createDatabaseUser,
    grantAllPrivileges,
    deleteDatabase,
    deleteDatabaseUser
};
