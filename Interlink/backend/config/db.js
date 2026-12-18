require("dotenv").config();
const mysql = require("mysql2/promise");
const { getCurrentTenantPool } = require("./tenantContext.js");
const { isMultiTenantDbEnabled, getMasterDb } = require("./masterDb.js");

let legacyPool = null;

function getLegacyPool() {
    if (!legacyPool) {
        legacyPool = mysql.createPool({
            host: process.env.DB_HOST || "localhost",
            user: process.env.DB_USER || "root",
            password: process.env.DB_PASSWORD || "",
            database: process.env.DB_NAME || "interlink",
            port: parseInt(process.env.DB_PORT, 10) || 3306,
            dateStrings: ["DATE"],
            waitForConnections: true,
            connectionLimit: parseInt(process.env.DB_POOL_SIZE, 10) || 10,
            queueLimit: 0
        });
    }
    return legacyPool;
}

function resolveActivePool() {
    const tenantPool = getCurrentTenantPool();
    if (tenantPool) {
        return tenantPool;
    }

    if (isMultiTenantDbEnabled() && String(process.env.DB_STRICT_TENANT || "").toLowerCase() === "true") {
        throw new Error("Database access attempted outside any active tenant context (DB_STRICT_TENANT=true).");
    }

    if (process.env.DB_NAME || !isMultiTenantDbEnabled()) {
        return getLegacyPool();
    }

    return getMasterDb();
}

const db = {
    execute: (...args) => resolveActivePool().execute(...args),
    query: (...args) => resolveActivePool().query(...args),
    getConnection: (...args) => resolveActivePool().getConnection(...args)
};

const connectDB = async () => {
    try {
        if (isMultiTenantDbEnabled() && !process.env.DB_NAME) {
            const conn = await getMasterDb().getConnection();
            console.log("MySQL Connected Successfully (Master Multi-Tenant Mode)");
            conn.release();
            return true;
        }
        const connection = await getLegacyPool().getConnection();
        console.log("MySQL Connected Successfully");
        connection.release();
        return true;
    } catch (error) {
        console.error("MySQL Connection Warning:");
        console.error(error.message);
        // Do not call process.exit(1) so web server doesn't 503 crash on boot
        return false;
    }
};

module.exports = db;
module.exports.connectDB = connectDB;
module.exports.getLegacyPool = getLegacyPool;
module.exports.resolveActivePool = resolveActivePool;
