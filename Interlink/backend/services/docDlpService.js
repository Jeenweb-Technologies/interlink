const db = require("../config/db.js");
const { ensureDefaultDlpPolicies } = require("../models/docAuditDlpModel.js");
const { getDeviceTrustPosture } = require("./mdmIntegrationService.js");
const { invalidateDocumentSessions, hasVerifiedMfaForDocument } = require("./docPermissionService.js");
const { recordDocAuditEvent } = require("./docAuditService.js");

const CLASSIFICATION_RANK = {
    public: 1,
    internal: 2,
    confidential: 3,
    highly_confidential: 4,
    restricted: 5
};

const raiseSecurityAlert = async ({
    organizationId,
    companyId,
    rule,
    severity = "medium",
    userId,
    documentId,
    docCode,
    ipAddress,
    deviceId,
    summary,
    details,
    io = null
}) => {
    const [insRes] = await db.execute(
        `INSERT INTO doc_security_alerts
            (organization_id, company_id, rule_id, rule_type, severity, user_id, document_id,
             doc_code, ip_address, device_id, summary, details_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            organizationId,
            companyId,
            rule?.id || null,
            rule?.rule_type || "security_anomaly",
            severity,
            userId || null,
            documentId || null,
            docCode || null,
            ipAddress || null,
            deviceId || null,
            summary,
            details ? JSON.stringify(details) : null
        ]
    );

    if (io) {
        const [admins] = await db.execute(
            `SELECT id FROM users WHERE organization_id = ? AND role IN ('admin', 'super admin') AND active = 1`,
            [organizationId]
        );
        for (const a of admins) {
            io.to(`user_${a.id}`).emit("doc_security_alert", {
                alertId: insRes.insertId,
                severity,
                ruleType: rule?.rule_type,
                summary,
                documentId,
                docCode,
                createdAt: new Date().toISOString()
            });
        }
    }

    return insRes.insertId;
};

/**
 * Evaluate tenant DLP rules before permitting view, download, or external share.
 * Returns { allowed: boolean, action?: string, reason?: string, deviceTrustStatus: string }.
 */
const evaluateDlpForAction = async ({
    organizationId,
    companyId,
    userId,
    userName,
    document,
    actionType, // 'view' | 'download' | 'external_share'
    ipAddress = "",
    deviceId = null,
    requireManagedDeviceByTier = false,
    io = null
}) => {
    await ensureDefaultDlpPolicies(organizationId, companyId);
    const [rules] = await db.execute(
        `SELECT * FROM doc_dlp_policies
         WHERE organization_id = ? AND company_id = ? AND enabled = 1`,
        [organizationId, companyId]
    );

    const posture = await getDeviceTrustPosture({ organizationId, userId, deviceId });
    const docRank = CLASSIFICATION_RANK[String(document?.classification_key || "internal").toLowerCase()] || 2;

    if (posture.isCompromised) {
        await raiseSecurityAlert({
            organizationId,
            companyId,
            rule: { rule_type: "unmanaged_device" },
            severity: "critical",
            userId,
            documentId: document?.id,
            docCode: document?.doc_code,
            ipAddress,
            deviceId,
            summary: `Compromised endpoint blocked from accessing ${document?.doc_code}`,
            details: { actionType, trustStatus: posture.trustStatus },
            io
        });
        return {
            allowed: false,
            code: "DLP_COMPROMISED_DEVICE",
            reason: "Access blocked: endpoint is flagged as compromised by MDM posture.",
            deviceTrustStatus: posture.trustStatus
        };
    }

    if (requireManagedDeviceByTier && !(posture.isMdmManaged && posture.isMdmCompliant)) {
        await raiseSecurityAlert({
            organizationId,
            companyId,
            rule: { rule_type: "unmanaged_device" },
            severity: "high",
            userId,
            documentId: document?.id,
            docCode: document?.doc_code,
            ipAddress,
            deviceId,
            summary: `Unmanaged/non-compliant device blocked by classification policy on ${document?.doc_code}`,
            details: { actionType, trustStatus: posture.trustStatus },
            io
        });
        return {
            allowed: false,
            code: "DLP_MANAGED_DEVICE_REQUIRED",
            reason: "This classification tier requires an MDM-managed compliant device.",
            deviceTrustStatus: posture.trustStatus
        };
    }

    for (const rule of rules) {
        const minRank = CLASSIFICATION_RANK[rule.min_classification] || 2;
        if (docRank < minRank) continue;

        let triggered = false;
        let summary = "";
        let severity = "medium";

        if (rule.rule_type === "unmanaged_device") {
            if (!posture.isApprovedDevice && !(posture.isMdmManaged && posture.isMdmCompliant)) {
                triggered = true;
                severity = "high";
                summary = `Unmanaged device (${posture.trustStatus}) attempted ${actionType} on ${document?.doc_code}`;
            }
        } else if (rule.rule_type === "external_share_high_risk" && actionType === "external_share") {
            triggered = true;
            severity = "high";
            summary = `External share attempted on high-risk document ${document?.doc_code}`;
        } else if (rule.rule_type === "download_velocity" && actionType === "download") {
            const [cntRows] = await db.execute(
                `SELECT COUNT(*) AS cnt FROM doc_audit_logs
                 WHERE organization_id = ? AND actor_user_id = ?
                   AND action IN ('download_attempt', 'download_completed')
                   AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
                [organizationId, userId, Number(rule.window_minutes || 10)]
            );
            if ((cntRows[0]?.cnt || 0) >= Number(rule.threshold_count || 15)) {
                triggered = true;
                severity = "critical";
                summary = `Download velocity anomaly (${cntRows[0].cnt} downloads in ${rule.window_minutes}m) by ${userName || userId}`;
            }
        } else if (rule.rule_type === "view_velocity" && actionType === "view") {
            const [cntRows] = await db.execute(
                `SELECT COUNT(*) AS cnt FROM doc_audit_logs
                 WHERE organization_id = ? AND actor_user_id = ?
                   AND action = 'view_granted'
                   AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)`,
                [organizationId, userId, Number(rule.window_minutes || 10)]
            );
            if ((cntRows[0]?.cnt || 0) >= Number(rule.threshold_count || 25)) {
                triggered = true;
                severity = "high";
                summary = `Burst document viewing (${cntRows[0].cnt} views in ${rule.window_minutes}m) by ${userName || userId}`;
            }
        }

        if (triggered) {
            await raiseSecurityAlert({
                organizationId,
                companyId,
                rule,
                severity,
                userId,
                documentId: document?.id,
                docCode: document?.doc_code,
                ipAddress,
                deviceId,
                summary,
                details: {
                    actionType,
                    enforcement: rule.enforcement_action,
                    classification: document?.classification_key,
                    trustStatus: posture.trustStatus
                },
                io
            });

            if (rule.enforcement_action === "auto_revoke_session" && document?.id) {
                await invalidateDocumentSessions({
                    organizationId,
                    documentId: document.id,
                    userId,
                    io,
                    reason: "dlp_auto_revoked"
                });
            }

            if (rule.enforcement_action === "require_mfa" && document?.id && userId) {
                const mfaOk = await hasVerifiedMfaForDocument({
                    organizationId,
                    userId,
                    documentId: document.id
                });
                if (!mfaOk) {
                    await recordDocAuditEvent({
                        organizationId,
                        companyId,
                        actorUserId: userId,
                        actorName: userName,
                        documentId: document?.id,
                        docCode: document?.doc_code,
                        action: "dlp_mfa_required",
                        outcome: "denied",
                        ipAddress,
                        deviceId,
                        deviceTrustStatus: posture.trustStatus,
                        metadata: { ruleKey: rule.rule_key, actionType }
                    });
                    return {
                        allowed: false,
                        code: "MFA_REQUIRED",
                        reason: `MFA verification required by DLP policy: ${rule.rule_name}`,
                        deviceTrustStatus: posture.trustStatus
                    };
                }
            }

            if (rule.enforcement_action === "block_and_alert" || rule.enforcement_action === "auto_revoke_session") {
                await recordDocAuditEvent({
                    organizationId,
                    companyId,
                    actorUserId: userId,
                    actorName: userName,
                    documentId: document?.id,
                    docCode: document?.doc_code,
                    action: "dlp_blocked",
                    outcome: "blocked",
                    ipAddress,
                    deviceId,
                    deviceTrustStatus: posture.trustStatus,
                    metadata: { ruleKey: rule.rule_key, actionType }
                });
                return {
                    allowed: false,
                    code: "DLP_POLICY_BLOCKED",
                    reason: `Blocked by DLP policy: ${rule.rule_name}`,
                    deviceTrustStatus: posture.trustStatus
                };
            }
        }
    }

    return { allowed: true, deviceTrustStatus: posture.trustStatus };
};

module.exports = {
    evaluateDlpForAction,
    raiseSecurityAlert
};
