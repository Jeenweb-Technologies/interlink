const db = require("../config/db.js");

const safeJsonParse = (val, fallback = []) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== "string") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

const DEFAULT_WATERMARK_TEMPLATE = "{user_name} ({employee_id}) • {company_name} • {email} • {doc_code} • {timestamp}";

const ensureWatermarkPolicy = async ({ organizationId, companyId }) => {
    await db.execute(
        `INSERT IGNORE INTO doc_watermark_policies
            (organization_id, company_id, enabled, template_text, tokens_json, privacy_mask_email, privacy_mask_ip, opacity_percent, rotation_deg, font_size_px)
         VALUES (?, ?, 1, ?, ?, 0, 1, 22, -30, 14)`,
        [
            organizationId,
            companyId,
            DEFAULT_WATERMARK_TEMPLATE,
            JSON.stringify(["user_name", "employee_id", "company_name", "email", "doc_code", "timestamp"])
        ]
    );
};

const getWatermarkPolicy = async ({ organizationId, companyId }) => {
    await ensureWatermarkPolicy({ organizationId, companyId });
    const [rows] = await db.execute(
        `SELECT * FROM doc_watermark_policies WHERE organization_id = ? AND company_id = ? LIMIT 1`,
        [organizationId, companyId]
    );
    const row = rows[0] || {};
    return {
        ...row,
        enabled: !!row.enabled,
        privacy_mask_email: !!row.privacy_mask_email,
        privacy_mask_ip: !!row.privacy_mask_ip,
        privacy_hide_employee_id: !!row.privacy_hide_employee_id,
        tokens: safeJsonParse(row.tokens_json, ["user_name", "employee_id", "company_name", "email", "doc_code", "timestamp"])
    };
};

const upsertWatermarkPolicy = async ({ organizationId, companyId, updatedBy, payload }) => {
    await ensureWatermarkPolicy({ organizationId, companyId });
    const current = await getWatermarkPolicy({ organizationId, companyId });
    const opacity = Math.min(50, Math.max(10, Number(payload.opacity_percent ?? current.opacity_percent ?? 22)));
    const rotation = Math.min(45, Math.max(-75, Number(payload.rotation_deg ?? current.rotation_deg ?? -30)));
    const fontSize = Math.min(28, Math.max(10, Number(payload.font_size_px ?? current.font_size_px ?? 14)));
    const density = ["low", "medium", "high"].includes(payload.density) ? payload.density : current.density || "medium";

    await db.execute(
        `UPDATE doc_watermark_policies
         SET enabled = ?,
             template_text = ?,
             tokens_json = ?,
             privacy_mask_email = ?,
             privacy_mask_ip = ?,
             privacy_hide_employee_id = ?,
             opacity_percent = ?,
             rotation_deg = ?,
             font_size_px = ?,
             color_hex = ?,
             density = ?,
             updated_by = ?
         WHERE organization_id = ? AND company_id = ?`,
        [
            payload.enabled !== undefined ? (payload.enabled ? 1 : 0) : current.enabled ? 1 : 0,
            payload.template_text || current.template_text || DEFAULT_WATERMARK_TEMPLATE,
            JSON.stringify(Array.isArray(payload.tokens) ? payload.tokens : current.tokens),
            payload.privacy_mask_email !== undefined ? (payload.privacy_mask_email ? 1 : 0) : current.privacy_mask_email ? 1 : 0,
            payload.privacy_mask_ip !== undefined ? (payload.privacy_mask_ip ? 1 : 0) : current.privacy_mask_ip ? 1 : 0,
            payload.privacy_hide_employee_id !== undefined
                ? (payload.privacy_hide_employee_id ? 1 : 0)
                : current.privacy_hide_employee_id
                ? 1
                : 0,
            opacity,
            rotation,
            fontSize,
            payload.color_hex || current.color_hex || "#17365D",
            density,
            updatedBy,
            organizationId,
            companyId
        ]
    );
    return getWatermarkPolicy({ organizationId, companyId });
};

const maskEmail = (email = "") => {
    const str = String(email || "");
    const idx = str.indexOf("@");
    if (idx <= 1) return "***";
    return `${str.slice(0, 2)}***${str.slice(idx)}`;
};

const maskIp = (ip = "") => {
    const clean = String(ip || "").replace(/^::ffff:/, "");
    if (!clean) return "0.0.0.*";
    if (clean.includes(".")) {
        const parts = clean.split(".");
        if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
    }
    return `${clean.slice(0, 8)}:***`;
};

/**
 * Resolve dynamic watermark text & styling for a specific viewer session,
 * enforcing tenant privacy settings.
 */
const buildWatermarkRenderSpec = ({ policy, viewer, companyName, docCode, ipAddress, forceActive = false }) => {
    const active = (policy?.enabled || forceActive) && !!(forceActive || policy?.enabled);
    const empId = policy?.privacy_hide_employee_id
        ? "ID-HIDDEN"
        : viewer.employee_code || `EMP-${viewer.id}`;
    const email = policy?.privacy_mask_email ? maskEmail(viewer.email) : viewer.email || "";
    const ip = policy?.privacy_mask_ip ? maskIp(ipAddress) : String(ipAddress || "").replace(/^::ffff:/, "");
    const ts = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";

    const template = policy?.template_text || DEFAULT_WATERMARK_TEMPLATE;
    const resolvedText = template
        .replace(/\{user_name\}/gi, viewer.name || viewer.username || "User")
        .replace(/\{user_id\}/gi, empId)
        .replace(/\{employee_id\}/gi, empId)
        .replace(/\{company_name\}/gi, companyName || "Enterprise")
        .replace(/\{email\}/gi, email)
        .replace(/\{doc_code\}/gi, docCode || "DOC")
        .replace(/\{timestamp\}/gi, ts)
        .replace(/\{ip_address\}/gi, ip);

    return {
        active,
        text: resolvedText,
        opacity: Number(policy?.opacity_percent || 22) / 100,
        opacity_percent: Number(policy?.opacity_percent || 22),
        rotation_deg: Number(policy?.rotation_deg ?? -30),
        font_size_px: Number(policy?.font_size_px || 14),
        color_hex: policy?.color_hex || "#17365D",
        density: policy?.density || "medium"
    };
};

module.exports = {
    getWatermarkPolicy,
    upsertWatermarkPolicy,
    buildWatermarkRenderSpec
};
