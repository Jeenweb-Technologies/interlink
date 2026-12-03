const db = require("../config/db.js");

const STRIPPED_KEYS = new Set(["content", "body", "fileBytes", "buffer", "text", "html", "password", "otp"]);

const sanitizeAuditMetadata = (meta = {}) => {
    if (!meta || typeof meta !== "object") return {};
    if (Array.isArray(meta)) return meta.slice(0, 20);
    const clean = {};
    for (const [k, v] of Object.entries(meta)) {
        if (STRIPPED_KEYS.has(k)) continue;
        if (v && typeof v === "object" && !Array.isArray(v)) {
            clean[k] = sanitizeAuditMetadata(v);
        } else {
            clean[k] = typeof v === "string" && v.length > 300 ? v.slice(0, 300) : v;
        }
    }
    return clean;
};

/**
 * Append an immutable content-free audit event to doc_audit_logs.
 */
const recordDocAuditEvent = async ({
    organizationId = 1,
    companyId = 1,
    actorUserId = null,
    actorName = null,
    documentId = null,
    versionId = null,
    docCode = null,
    action,
    outcome = "success",
    ipAddress = null,
    deviceId = null,
    deviceTrustStatus = "unknown",
    metadata = null
}) => {
    try {
        const cleanMeta = metadata ? sanitizeAuditMetadata(metadata) : null;
        await db.execute(
            `INSERT INTO doc_audit_logs
                (organization_id, company_id, actor_user_id, actor_name, document_id, version_id,
                 doc_code, action, outcome, ip_address, device_id, device_trust_status, metadata_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                organizationId,
                companyId,
                actorUserId,
                actorName,
                documentId,
                versionId,
                docCode,
                action,
                ["success", "denied", "blocked"].includes(outcome) ? outcome : "success",
                ipAddress,
                deviceId,
                deviceTrustStatus,
                cleanMeta ? JSON.stringify(cleanMeta) : null
            ]
        );
    } catch (err) {
        console.warn("[DocAudit] Failed to write doc_audit_logs:", err.message);
    }
};

module.exports = {
    recordDocAuditEvent,
    sanitizeAuditMetadata
};
