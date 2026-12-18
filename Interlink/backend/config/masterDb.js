require("dotenv").config();
const mysql = require("mysql2/promise");

let masterPool = null;

function isMultiTenantDbEnabled() {
    if (String(process.env.MULTI_TENANT_DB_ENABLED || "").trim().toLowerCase() === "true") {
        return true;
    }
    return Boolean((process.env.MASTER_DB_NAME || "").trim());
}

function getMasterDb() {
    if (!masterPool) {
        masterPool = mysql.createPool({
            host: process.env.MASTER_DB_HOST || process.env.DB_HOST || "localhost",
            user: process.env.MASTER_DB_USER || process.env.DB_USER || "root",
            password: process.env.MASTER_DB_PASSWORD !== undefined
                ? process.env.MASTER_DB_PASSWORD
                : (process.env.DB_PASSWORD || ""),
            database: process.env.MASTER_DB_NAME || "interlink_master",
            port: parseInt(process.env.MASTER_DB_PORT || process.env.DB_PORT, 10) || 3306,
            dateStrings: ["DATE"],
            waitForConnections: true,
            connectionLimit: parseInt(process.env.MASTER_DB_POOL_SIZE, 10) || 10,
            queueLimit: 0
        });
    }
    return masterPool;
}

async function connectMasterDB() {
    if (!isMultiTenantDbEnabled()) return false;
    try {
        const conn = await getMasterDb().getConnection();
        console.log("Master MySQL Connected Successfully");
        conn.release();
        return true;
    } catch (error) {
        console.error("Master MySQL Connection Warning:", error.message);
        return false;
    }
}

module.exports = {
    isMultiTenantDbEnabled,
    getMasterDb,
    connectMasterDB
};
