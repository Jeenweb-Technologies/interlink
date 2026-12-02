const db = require("../config/db.js");
const { ensureDefaultDlpPolicies } = require("../models/docAuditDlpModel.js");
const { syncDeviceMdmPosture } = require("../services/mdmIntegrationService.js");
const { recordDocAuditEvent } = require("../services/docAuditService.js");

const getCtx = (req) => {
    const organizationId = Number(req.user?.organization_id || req.user?.tenant_id || 1);
    const companyId = Number(req.user?.company_id || 1);
    const userId = Number(req.user?.id);
    const role = String(req.user?.role || "").toLowerCase();
    const isPrivileged = role === "admin" || role === "super admin" || role === "super_admin" || role === "developer";
    return {
        organizationId,
        companyId,
        userId,
        userName: req.user?.name || req.user?.username || "User",
        ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
        deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null,
        isPrivileged
    };
};

// ─── Document Audit Center (DOC-13) ─────────────────────────────────────────

exports.getDocAuditLogsHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const where = ["l.organization_id = ?", "l.company_id = ?"];
        const params = [ctx.organizationId, ctx.companyId];

        if (req.query.action) {
            where.push("l.action = ?");
            params.push(String(req.query.action));
        }
        if (req.query.outcome) {
            where.push("l.outcome = ?");
            params.push(String(req.query.outcome));
        }
        if (req.query.q) {
            const term = `%${String(req.query.q).trim()}%`;
            where.push("(l.actor_name LIKE ? OR l.doc_code LIKE ? OR l.action LIKE ? OR l.ip_address LIKE ?)");
            params.push(term, term, term, term);
        }
        if (req.query.dateFrom) {
            where.push("DATE(l.created_at) >= ?");
            params.push(req.query.dateFrom);
        }
        if (req.query.dateTo) {
            where.push("DATE(l.created_at) <= ?");
            params.push(req.query.dateTo);
        }

        const [logs] = await db.execute(
            `SELECT l.id, l.actor_user_id, l.actor_name, l.document_id, l.version_id, l.doc_code,
                    l.action, l.outcome, l.ip_address, l.device_id, l.device_trust_status,
                    l.metadata_json, l.created_at,
                    d.title AS document_title, d.classification_key
             FROM doc_audit_logs l
             LEFT JOIN documents d ON d.id = l.document_id
             WHERE ${where.join(" AND ")}
             ORDER BY l.created_at DESC
             LIMIT 300`,
            params
        );

        return res.status(200).json({
            success: true,
            logs,
            governanceNotice: {
                retentionDays: Number(process.env.DOC_AUDIT_RETENTION_DAYS || 365),
                contentStored: false,
                monitoringDisclosure:
                    "Audit events record actor, tenant, resource, action, timestamp, device trust, and outcome only. Document contents are never stored in audit records."
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── DLP Policies & Security Alerts (DOC-14) ────────────────────────────────

exports.getDlpDashboardHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensureDefaultDlpPolicies(ctx.organizationId, ctx.companyId);

        const [alerts] = await db.execute(
            `SELECT a.*, u.name AS user_name, u.email AS user_email, d.title AS document_title
             FROM doc_security_alerts a
             LEFT JOIN users u ON u.id = a.user_id
             LEFT JOIN documents d ON d.id = a.document_id
             WHERE a.organization_id = ? AND a.company_id = ?
             ORDER BY FIELD(a.status, 'open', 'investigating', 'resolved', 'false_positive'), a.created_at DESC
             LIMIT 200`,
            [ctx.organizationId, ctx.companyId]
        );

        const [policies] = await db.execute(
            `SELECT * FROM doc_dlp_policies
             WHERE organization_id = ? AND company_id = ?
             ORDER BY id ASC`,
            [ctx.organizationId, ctx.companyId]
        );

        const [mdmDevices] = await db.execute(
            `SELECT m.*, u.name AS user_name
             FROM device_mdm_posture m
             LEFT JOIN users u ON u.id = m.user_id
             WHERE m.organization_id = ? AND m.company_id = ?
             ORDER BY m.synced_at DESC
             LIMIT 100`,
            [ctx.organizationId, ctx.companyId]
        );

        return res.status(200).json({ success: true, alerts, policies, mdmDevices });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateDlpPolicyHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const policyId = Number(req.params.policyId);
        const b = req.body || {};

        await db.execute(
            `UPDATE doc_dlp_policies
             SET enabled = COALESCE(?, enabled),
                 min_classification = COALESCE(?, min_classification),
                 threshold_count = COALESCE(?, threshold_count),
                 window_minutes = COALESCE(?, window_minutes),
                 enforcement_action = COALESCE(?, enforcement_action),
                 updated_by = ?
             WHERE id = ? AND organization_id = ? AND company_id = ?`,
            [
                b.enabled !== undefined ? (b.enabled ? 1 : 0) : null,
                b.min_classification || null,
                b.threshold_count ? Number(b.threshold_count) : null,
                b.window_minutes ? Number(b.window_minutes) : null,
                b.enforcement_action || null,
                ctx.userId,
                policyId,
                ctx.organizationId,
                ctx.companyId
            ]
        );

        return res.status(200).json({ success: true, message: "DLP rule updated." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateSecurityAlertStatusHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const alertId = Number(req.params.alertId);
        const status = ["open", "investigating", "resolved", "false_positive"].includes(req.body?.status)
            ? req.body.status
            : "resolved";
        const notes = req.body?.resolutionNotes || null;

        await db.execute(
            `UPDATE doc_security_alerts
             SET status = ?, resolved_by = ?, resolution_notes = ?, resolved_at = NOW()
             WHERE id = ? AND organization_id = ? AND company_id = ?`,
            [status, ctx.userId, notes, alertId, ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true, status });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.revokeUserDocSessionsHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const targetUserId = Number(req.params.userId);
        const [activeDocs] = await db.execute(
            `SELECT DISTINCT document_id FROM doc_viewer_sessions
             WHERE organization_id = ? AND user_id = ? AND revoked_at IS NULL`,
            [ctx.organizationId, targetUserId]
        );

        await db.execute(
            `UPDATE doc_viewer_sessions SET revoked_at = NOW()
             WHERE organization_id = ? AND user_id = ? AND revoked_at IS NULL`,
            [ctx.organizationId, targetUserId]
        );

        const io = req.app.get("io");
        if (io) {
            for (const row of activeDocs) {
                io.to(`user_${targetUserId}`).emit("doc_access_revoked", {
                    documentId: Number(row.document_id),
                    reason: "security_admin_session_kill",
                    revokedAt: new Date().toISOString()
                });
            }
        }

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            action: "sessions_revoked_by_security",
            outcome: "success",
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId,
            metadata: { targetUserId, affectedSessions: activeDocs.length }
        });

        return res.status(200).json({ success: true, message: "All active document viewer sessions revoked for user." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── MDM Device Posture Sync ────────────────────────────────────────────────

exports.syncMdmDeviceHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const b = req.body || {};
        if (!b.deviceId) {
            return res.status(400).json({ success: false, message: "deviceId is required." });
        }
        await syncDeviceMdmPosture({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            deviceId: b.deviceId,
            userId: b.userId,
            provider: b.provider || "custom_mdm",
            deviceName: b.deviceName || null,
            osVersion: b.osVersion || null,
            isManaged: b.isManaged !== false,
            isCompliant: b.isCompliant !== false,
            diskEncrypted: b.diskEncrypted !== false,
            compromisedFlag: !!b.compromisedFlag
        });
        return res.status(200).json({ success: true, message: "Endpoint MDM posture synced." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 8 Enterprise Reports ───────────────────────────────────────────────────

exports.getDocumentReportHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const reportType = String(req.params.reportType || "storage");
        let rows = [];
        let summary = {};

        if (reportType === "storage") {
            const [spaces] = await db.execute(
                `SELECT s.id, s.name, s.space_type, s.quota_bytes,
                        COALESCE(SUM(CASE WHEN d.deleted_at IS NULL THEN v.size_bytes ELSE 0 END), 0) AS used_bytes,
                        COUNT(DISTINCT CASE WHEN d.deleted_at IS NULL THEN d.id END) AS doc_count
                 FROM doc_spaces s
                 LEFT JOIN documents d ON d.space_id = s.id
                 LEFT JOIN document_versions v ON v.id = d.current_version_id
                 WHERE s.organization_id = ? AND s.company_id = ?
                 GROUP BY s.id
                 ORDER BY used_bytes DESC`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = spaces;
            summary = {
                total_used_bytes: spaces.reduce((a, s) => a + Number(s.used_bytes || 0), 0),
                total_quota_bytes: spaces.reduce((a, s) => a + Number(s.quota_bytes || 0), 0),
                space_count: spaces.length
            };
        } else if (reportType === "access_history") {
            const [logs] = await db.execute(
                `SELECT l.id, l.created_at, l.actor_name, l.doc_code, d.title AS document_title,
                        l.action, l.outcome, l.ip_address, l.device_trust_status
                 FROM doc_audit_logs l
                 LEFT JOIN documents d ON d.id = l.document_id
                 WHERE l.organization_id = ? AND l.company_id = ?
                   AND l.action IN ('view_granted', 'view_denied', 'download_attempt', 'download_completed', 'download_denied')
                 ORDER BY l.created_at DESC
                 LIMIT 250`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = logs;
        } else if (reportType === "sharing") {
            const [links] = await db.execute(
                `SELECT l.id, d.doc_code, d.title AS document_title, l.link_type, l.recipient_email,
                        l.allow_download, l.require_otp_mfa, l.view_count, l.max_views, l.expires_at, l.revoked_at,
                        u.name AS created_by_name
                 FROM doc_share_links l
                 JOIN documents d ON d.id = l.document_id
                 LEFT JOIN users u ON u.id = l.created_by
                 WHERE l.organization_id = ? AND l.company_id = ?
                 ORDER BY l.created_at DESC
                 LIMIT 250`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = links;
        } else if (reportType === "expiring") {
            const [exp] = await db.execute(
                `SELECT d.id, d.doc_code, d.title, d.classification_key, d.expires_at, d.is_archived,
                        rp.name AS policy_name, rp.post_retention_action, u.name AS owner_name
                 FROM documents d
                 LEFT JOIN doc_retention_policies rp ON rp.id = d.retention_policy_id
                 LEFT JOIN users u ON u.id = d.owner_id
                 WHERE d.organization_id = ? AND d.company_id = ? AND d.deleted_at IS NULL AND d.expires_at IS NOT NULL
                 ORDER BY d.expires_at ASC
                 LIMIT 250`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = exp;
        } else if (reportType === "pending_approvals") {
            const [wf] = await db.execute(
                `SELECT w.id, d.doc_code, d.title AS document_title, d.classification_key,
                        w.current_step, w.total_steps, w.status, u.name AS submitted_by_name, w.created_at
                 FROM doc_approval_workflows w
                 JOIN documents d ON d.id = w.document_id
                 LEFT JOIN users u ON u.id = w.submitted_by
                 WHERE w.organization_id = ? AND w.company_id = ? AND w.status = 'pending'
                 ORDER BY w.created_at ASC`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = wf;
        } else if (reportType === "version_activity") {
            const [vers] = await db.execute(
                `SELECT v.id, d.doc_code, d.title AS document_title, v.version_number, v.original_filename,
                        v.size_bytes, v.scan_status, v.revision_notes, u.name AS uploaded_by_name, v.created_at
                 FROM document_versions v
                 JOIN documents d ON d.id = v.document_id
                 LEFT JOIN users u ON u.id = v.uploaded_by
                 WHERE v.organization_id = ? AND v.company_id = ?
                 ORDER BY v.created_at DESC
                 LIMIT 250`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = vers;
        } else if (reportType === "classification_inventory") {
            const [inv] = await db.execute(
                `SELECT d.classification_key,
                        COUNT(DISTINCT d.id) AS doc_count,
                        COALESCE(SUM(v.size_bytes), 0) AS total_bytes,
                        SUM(CASE WHEN d.is_archived = 1 THEN 1 ELSE 0 END) AS archived_count
                 FROM documents d
                 LEFT JOIN document_versions v ON v.id = d.current_version_id
                 WHERE d.organization_id = ? AND d.company_id = ? AND d.deleted_at IS NULL
                 GROUP BY d.classification_key
                 ORDER BY doc_count DESC`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = inv;
        } else if (reportType === "security_incidents") {
            const [inc] = await db.execute(
                `SELECT a.id, a.created_at, a.severity, a.rule_type, a.summary, a.status,
                        a.doc_code, u.name AS user_name, a.ip_address
                 FROM doc_security_alerts a
                 LEFT JOIN users u ON u.id = a.user_id
                 WHERE a.organization_id = ? AND a.company_id = ?
                 ORDER BY a.created_at DESC
                 LIMIT 250`,
                [ctx.organizationId, ctx.companyId]
            );
            rows = inc;
        } else {
            return res.status(400).json({ success: false, message: "Unknown report type." });
        }

        return res.status(200).json({ success: true, reportType, summary, rows });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
