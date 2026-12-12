const crypto = require("crypto");
const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { notifyUser } = require("../models/notificationModel.js");
const { sendOtpEmail } = require("../services/emailService.js");
const { getDocumentById, listClassifications, ensureDefaultClassifications, listTeams } = require("../models/documentModel.js");
const {
    GRANULAR_PERMISSIONS,
    resolveEffectiveDocumentPermissions,
    hasVerifiedMfaForDocument,
    invalidateDocumentSessions,
    hashToken
} = require("../services/docPermissionService.js");
const { recordDocAuditEvent } = require("../services/docAuditService.js");
const { evaluateDlpForAction } = require("../services/docDlpService.js");
const {
    syncModuleSubmissionToWorkflow,
    syncModuleDecisionToWorkflow
} = require("../services/workflowAdapters.js");

const getCtx = async (req) => {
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
        email: req.user?.email || "",
        deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null,
        isPrivileged
    };
};

// ─── Classification Policies (DOC-07) ───────────────────────────────────────

exports.getClassificationPoliciesHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const policies = await listClassifications(ctx);
        return res.status(200).json({ success: true, policies });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateClassificationPolicyHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const levelKey = String(req.params.levelKey || "").trim();
        await ensureDefaultClassifications(ctx.organizationId, ctx.companyId);

        const [existing] = await db.execute(
            `SELECT * FROM doc_classification_policies
             WHERE organization_id = ? AND company_id = ? AND level_key = ? LIMIT 1`,
            [ctx.organizationId, ctx.companyId, levelKey]
        );
        if (existing.length === 0) {
            return res.status(404).json({ success: false, message: "Classification tier not found." });
        }

        const b = req.body || {};
        await db.execute(
            `UPDATE doc_classification_policies
             SET display_name = ?,
                 description = ?,
                 badge_color = ?,
                 require_watermark = ?,
                 allow_download_default = ?,
                 allow_print_default = ?,
                 allow_copy_default = ?,
                 allow_external_share = ?,
                 require_mfa_view = ?,
                 require_mfa_download = ?,
                 require_managed_device = ?,
                 force_rendered_preview_only = ?,
                 session_ttl_seconds = ?,
                 updated_by = ?
             WHERE id = ?`,
            [
                b.display_name ?? existing[0].display_name,
                b.description ?? existing[0].description,
                b.badge_color ?? existing[0].badge_color,
                b.require_watermark !== undefined ? (b.require_watermark ? 1 : 0) : existing[0].require_watermark,
                b.allow_download_default !== undefined ? (b.allow_download_default ? 1 : 0) : existing[0].allow_download_default,
                b.allow_print_default !== undefined ? (b.allow_print_default ? 1 : 0) : existing[0].allow_print_default,
                b.allow_copy_default !== undefined ? (b.allow_copy_default ? 1 : 0) : existing[0].allow_copy_default,
                b.allow_external_share !== undefined ? (b.allow_external_share ? 1 : 0) : existing[0].allow_external_share,
                b.require_mfa_view !== undefined ? (b.require_mfa_view ? 1 : 0) : existing[0].require_mfa_view,
                b.require_mfa_download !== undefined ? (b.require_mfa_download ? 1 : 0) : existing[0].require_mfa_download,
                b.require_managed_device !== undefined ? (b.require_managed_device ? 1 : 0) : existing[0].require_managed_device,
                b.force_rendered_preview_only !== undefined
                    ? (b.force_rendered_preview_only ? 1 : 0)
                    : existing[0].force_rendered_preview_only,
                Number(b.session_ttl_seconds || existing[0].session_ttl_seconds || 900),
                ctx.userId,
                existing[0].id
            ]
        );

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "document_policies",
            "UPDATE_CLASSIFICATION_POLICY",
            existing[0],
            b,
            null,
            ctx.companyId
        ).catch(() => {});

        const policies = await listClassifications(ctx);
        return res.status(200).json({ success: true, policies, message: "Classification policy updated." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Granular Permissions Matrix (DOC-06) & Immediate Revocation ────────────

exports.getPrincipalDirectoryHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [users] = await db.execute(
            `SELECT id, name, email, employee_code FROM users
             WHERE active = 1 AND organization_id = ? AND (company_id = ? OR id IN (SELECT user_id FROM user_companies WHERE company_id = ?))
             ORDER BY name ASC LIMIT 300`,
            [ctx.organizationId, ctx.companyId, ctx.companyId]
        );
        const [departments] = await db.execute(
            `SELECT id, department_name AS name FROM departments WHERE company_id = ? AND status = 'ACTIVE' ORDER BY department_name ASC`,
            [ctx.companyId]
        );
        const teams = await listTeams(ctx);
        const [projects] = await db.execute(
            `SELECT id, name, code FROM projects WHERE company_id = ? AND deleted_at IS NULL ORDER BY name ASC`,
            [ctx.companyId]
        );
        const [userTypes] = await db.execute(
            `SELECT id, type_name AS name FROM user_types ORDER BY type_name ASC`
        );

        return res.status(200).json({
            success: true,
            directory: { users, departments, teams, projects, userTypes }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getDocumentPermissionsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view && !eff.permissions.manage_permissions) {
            return res.status(403).json({ success: false, message: "Access denied to view document permissions." });
        }

        const [grants] = await db.execute(
            `SELECT p.*,
                    u.name AS user_name, u.email AS user_email,
                    d.department_name,
                    t.name AS team_name,
                    pr.name AS project_name,
                    ut.type_name AS user_type_name,
                    gb.name AS granted_by_name
             FROM document_permissions p
             LEFT JOIN users u ON p.principal_type = 'user' AND u.id = p.principal_id
             LEFT JOIN departments d ON p.principal_type = 'department' AND d.id = p.principal_id
             LEFT JOIN doc_teams t ON p.principal_type = 'team' AND t.id = p.principal_id
             LEFT JOIN projects pr ON p.principal_type = 'project' AND pr.id = p.principal_id
             LEFT JOIN user_types ut ON p.principal_type = 'user_type' AND ut.id = p.principal_id
             LEFT JOIN users gb ON gb.id = p.granted_by
             WHERE p.organization_id = ? AND p.company_id = ?
               AND p.resource_type = 'document' AND p.resource_id = ?
               AND p.revoked_at IS NULL
             ORDER BY p.created_at DESC`,
            [ctx.organizationId, ctx.companyId, documentId]
        );

        return res.status(200).json({
            success: true,
            effective: eff.permissions,
            policy: eff.policy,
            grants
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.upsertDocumentPermissionHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.manage_permissions) {
            return res.status(403).json({ success: false, message: "You do not have permission to manage ACLs on this document." });
        }

        const {
            resourceType = "document",
            resourceId,
            principalType,
            principalId,
            permissions = {},
            expiresAt = null
        } = req.body;

        const targetResType = resourceType === "folder" ? "folder" : "document";
        const targetResId = targetResType === "folder" ? Number(resourceId || doc.folder_id) : documentId;

        if (!["user", "department", "team", "project", "user_type"].includes(principalType) || !Number(principalId)) {
            return res.status(400).json({ success: false, message: "Valid principalType and principalId are required." });
        }

        const [existing] = await db.execute(
            `SELECT id FROM document_permissions
             WHERE organization_id = ? AND company_id = ?
               AND resource_type = ? AND resource_id = ?
               AND principal_type = ? AND principal_id = ?
               AND revoked_at IS NULL
             LIMIT 1`,
            [ctx.organizationId, ctx.companyId, targetResType, targetResId, principalType, Number(principalId)]
        );

        const cols = GRANULAR_PERMISSIONS.map((k) => (permissions[k] ? 1 : 0));

        if (existing.length > 0) {
            await db.execute(
                `UPDATE document_permissions
                 SET ${GRANULAR_PERMISSIONS.map((k) => `can_${k} = ?`).join(", ")},
                     expires_at = ?, granted_by = ?
                 WHERE id = ?`,
                [...cols, expiresAt || null, ctx.userId, existing[0].id]
            );
        } else {
            await db.execute(
                `INSERT INTO document_permissions
                    (organization_id, company_id, resource_type, resource_id, principal_type, principal_id,
                     ${GRANULAR_PERMISSIONS.map((k) => `can_${k}`).join(", ")}, expires_at, granted_by)
                 VALUES (?, ?, ?, ?, ?, ?, ${GRANULAR_PERMISSIONS.map(() => "?").join(", ")}, ?, ?)`,
                [ctx.organizationId, ctx.companyId, targetResType, targetResId, principalType, Number(principalId), ...cols, expiresAt || null, ctx.userId]
            );
        }

        // If view or download was narrowed, immediately refresh/invalidate active viewer sessions
        const io = req.app.get("io");
        await invalidateDocumentSessions({
            organizationId: ctx.organizationId,
            documentId,
            userId: principalType === "user" ? Number(principalId) : null,
            io,
            reason: "permissions_updated"
        });

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "PERMISSION_GRANTED",
            null,
            { documentId, principalType, principalId, permissions, expiresAt },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "permission_changed",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { principalType, principalId, expiresAt }
        });

        return res.status(200).json({ success: true, message: "Permissions saved." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.revokeDocumentPermissionHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const permissionId = Number(req.params.permId);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.manage_permissions) {
            return res.status(403).json({ success: false, message: "Insufficient permissions to revoke grants." });
        }

        const [rows] = await db.execute(
            `SELECT * FROM document_permissions WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [permissionId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Permission grant not found." });

        await db.execute(`UPDATE document_permissions SET revoked_at = NOW(), revoked_by = ? WHERE id = ?`, [
            ctx.userId,
            permissionId
        ]);

        const io = req.app.get("io");
        await invalidateDocumentSessions({
            organizationId: ctx.organizationId,
            documentId,
            userId: rows[0].principal_type === "user" ? Number(rows[0].principal_id) : null,
            io,
            reason: "permission_revoked"
        });

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "PERMISSION_REVOKED",
            rows[0],
            { revoked_by: ctx.userId },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "permission_revoked",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { permissionId, principalType: rows[0].principal_type, principalId: rows[0].principal_id }
        });

        return res.status(200).json({ success: true, message: "Permission revoked immediately and active sessions invalidated." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── MFA Step-Up Verification ───────────────────────────────────────────────

exports.requestDocumentMfaHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const purpose = req.body?.purpose || "doc_view";

        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc || doc.deleted_at) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view) {
            const [activeLinks] = await db.execute(
                `SELECT id, recipient_email FROM doc_share_links
                 WHERE organization_id = ? AND company_id = ? AND document_id = ?
                   AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
                   AND (max_views IS NULL OR view_count < max_views)
                 LIMIT 20`,
                [ctx.organizationId, ctx.companyId, documentId]
            );
            const hasMatchingShare = activeLinks.some(
                (l) => !l.recipient_email || (ctx.email && l.recipient_email.toLowerCase() === ctx.email.toLowerCase())
            );
            if (!hasMatchingShare) {
                return res.status(403).json({ success: false, message: "Access denied for MFA verification on this document." });
            }
        }

        const [uRows] = await db.execute(`SELECT email, name FROM users WHERE id = ? LIMIT 1`, [ctx.userId]);
        const targetEmail = uRows[0]?.email || ctx.email;
        if (!targetEmail) {
            return res.status(400).json({ success: false, message: "No email address on account for MFA verification." });
        }

        const otp = String(crypto.randomInt(100000, 999999));
        const otpHash = hashToken(otp);

        await db.execute(
            `INSERT INTO doc_mfa_challenges
                (organization_id, user_id, document_id, purpose, email, otp_hash, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
            [ctx.organizationId, ctx.userId, documentId, purpose, targetEmail, otpHash]
        );

        let emailSent = false;
        try {
            const mailRes = await sendOtpEmail({
                to: targetEmail,
                otp,
                purpose: "verification",
                userName: uRows[0]?.name || ctx.userName
            });
            emailSent = !!mailRes?.success;
        } catch (mailErr) {
            console.warn("[EDMS MFA] Email dispatch warning:", mailErr.message);
        }

        return res.status(200).json({
            success: true,
            emailSent,
            maskedEmail: targetEmail.replace(/(.{2}).*(@.*)/, "$1***$2"),
            message: emailSent
                ? "Verification code sent to your email."
                : "MFA challenge created. Configure SMTP in backend/.env to deliver OTP emails."
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.verifyDocumentMfaHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const otp = String(req.body?.otp || "").trim();
        if (!otp) return res.status(400).json({ success: false, message: "OTP code is required." });

        const [rows] = await db.execute(
            `SELECT * FROM doc_mfa_challenges
             WHERE organization_id = ? AND user_id = ? AND document_id = ?
               AND verified_at IS NULL AND expires_at > NOW()
             ORDER BY id DESC LIMIT 1`,
            [ctx.organizationId, ctx.userId, documentId]
        );

        if (rows.length === 0) {
            return res.status(400).json({ success: false, message: "No active MFA challenge found or code expired." });
        }
        const ch = rows[0];
        if (ch.attempts >= 5) {
            return res.status(429).json({ success: false, message: "Too many invalid attempts. Request a new code." });
        }

        if (hashToken(otp) !== ch.otp_hash) {
            await db.execute(`UPDATE doc_mfa_challenges SET attempts = attempts + 1 WHERE id = ?`, [ch.id]);
            return res.status(401).json({ success: false, message: "Invalid verification code." });
        }

        await db.execute(`UPDATE doc_mfa_challenges SET verified_at = NOW() WHERE id = ?`, [ch.id]);
        return res.status(200).json({ success: true, mfaVerified: true, message: "MFA verification complete." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Document Sharing & Share Links (DOC-11) ────────────────────────────────

exports.getDocumentShareLinksHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.share_internal && !eff.permissions.share_external && !eff.permissions.manage_permissions) {
            return res.status(403).json({ success: false, message: "Access denied to view share links." });
        }

        const [links] = await db.execute(
            `SELECT id, document_id, link_type, is_public_enabled, recipient_email, require_otp_mfa,
                    allow_download, expires_at, view_count, revoked_at, created_at
             FROM doc_share_links
             WHERE organization_id = ? AND company_id = ? AND document_id = ?
             ORDER BY created_at DESC`,
            [ctx.organizationId, ctx.companyId, documentId]
        );

        return res.status(200).json({ success: true, links });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.createDocumentShareLinkHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        const linkType = req.body.linkType === "external_authenticated" ? "external_authenticated" : "internal";

        const ipAddress = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "";
        if (linkType === "internal" && !eff.permissions.share_internal) {
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId,
                docCode: doc.doc_code,
                action: "share_attempt",
                outcome: "denied",
                ipAddress,
                deviceId: ctx.deviceId,
                metadata: { linkType, reason: "internal_share_forbidden" }
            });
            return res.status(403).json({ success: false, message: "Internal sharing is not permitted for you." });
        }
        if (linkType === "external_authenticated") {
            if (!eff.policy.allow_external_share || !eff.permissions.share_external) {
                await recordDocAuditEvent({
                    organizationId: ctx.organizationId,
                    companyId: ctx.companyId,
                    actorUserId: ctx.userId,
                    actorName: ctx.userName,
                    documentId,
                    docCode: doc.doc_code,
                    action: "share_attempt",
                    outcome: "denied",
                    ipAddress,
                    deviceId: ctx.deviceId,
                    metadata: { linkType, reason: "policy_disallows_external" }
                });
                return res.status(403).json({
                    success: false,
                    message: `External sharing is disabled for ${eff.policy.display_name || doc.classification_key} documents.`
                });
            }
            const dlpRes = await evaluateDlpForAction({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                userId: ctx.userId,
                userName: ctx.userName,
                document: doc,
                actionType: "external_share",
                ipAddress,
                deviceId: ctx.deviceId,
                requireManagedDeviceByTier: eff.policy?.require_managed_device,
                io: req.app?.get("io")
            });
            if (!dlpRes.allowed) {
                await recordDocAuditEvent({
                    organizationId: ctx.organizationId,
                    companyId: ctx.companyId,
                    actorUserId: ctx.userId,
                    actorName: ctx.userName,
                    documentId,
                    docCode: doc.doc_code,
                    action: "share_attempt",
                    outcome: "blocked",
                    ipAddress,
                    deviceId: ctx.deviceId,
                    deviceTrustStatus: dlpRes.deviceTrustStatus,
                    metadata: { linkType, code: dlpRes.code, reason: dlpRes.reason }
                });
                return res.status(403).json({
                    success: false,
                    code: dlpRes.code || "DLP_BLOCKED",
                    message: dlpRes.reason || "External sharing blocked by DLP policy."
                });
            }
        }

        // Public unauthenticated links are disabled by default and strictly disallowed on Confidential+ tiers
        const requestedPublic = !!req.body.isPublicEnabled;
        const restrictedTier = ["confidential", "highly_confidential", "restricted"].includes(doc.classification_key);
        if (requestedPublic && (restrictedTier || !eff.policy.allow_external_share)) {
            return res.status(403).json({
                success: false,
                message: "Unauthenticated public links are disabled for restricted/confidential classifications."
            });
        }

        const allowDownload = !!req.body.allowDownload && eff.permissions.download_original && !eff.policy.force_rendered_preview_only;
        const requireOtpMfa = linkType === "external_authenticated" ? req.body.requireOtpMfa !== false : !!req.body.requireOtpMfa;
        const expiresAt =
            req.body.expiresAt ||
            (() => {
                const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
                const pad = (n) => String(n).padStart(2, "0");
                return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
            })();

        const rawToken = crypto.randomBytes(24).toString("hex");
        const tokenHash = hashToken(rawToken);

        const [resIns] = await db.execute(
            `INSERT INTO doc_share_links
                (organization_id, company_id, document_id, token_hash, link_type, is_public_enabled,
                 recipient_email, require_otp_mfa, allow_download, expires_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                documentId,
                tokenHash,
                linkType,
                requestedPublic ? 1 : 0,
                req.body.recipientEmail ? String(req.body.recipientEmail).trim() : null,
                requireOtpMfa ? 1 : 0,
                allowDownload ? 1 : 0,
                expiresAt,
                ctx.userId
            ]
        );

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "SHARE_LINK_CREATED",
            null,
            { documentId, linkId: resIns.insertId, linkType, recipientEmail: req.body.recipientEmail || null, expiresAt },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "share_created",
            outcome: "success",
            ipAddress,
            deviceId: ctx.deviceId,
            metadata: { linkId: resIns.insertId, linkType, allowDownload, requireOtpMfa }
        });

        return res.status(201).json({
            success: true,
            linkId: resIns.insertId,
            shareToken: rawToken,
            sharePath: `/documents/shared/${rawToken}`,
            message: "Share link created."
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.revokeShareLinkHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const linkId = Number(req.params.linkId);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.manage_permissions && !eff.permissions.share_internal && !eff.permissions.share_external) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        await db.execute(
            `UPDATE doc_share_links SET revoked_at = NOW(), revoked_by = ?
             WHERE id = ? AND document_id = ? AND organization_id = ?`,
            [ctx.userId, linkId, documentId, ctx.organizationId]
        );

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "share_revoked",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { linkId }
        });

        return res.status(200).json({ success: true, message: "Share link revoked immediately." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.accessSharedLinkHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const rawToken = String(req.params.token || "").trim();
        const tokenHash = hashToken(rawToken);

        const [links] = await db.execute(
            `SELECT * FROM doc_share_links WHERE token_hash = ? LIMIT 1`,
            [tokenHash]
        );
        if (links.length === 0) {
            return res.status(404).json({ success: false, message: "Share link not found." });
        }
        const link = links[0];

        if (link.revoked_at) {
            return res.status(403).json({ success: false, message: "This share link has been revoked." });
        }
        if (link.expires_at && new Date(link.expires_at) < new Date()) {
            return res.status(403).json({ success: false, message: "This share link has expired." });
        }
        if (link.max_views && Number(link.view_count) >= Number(link.max_views)) {
            return res.status(403).json({ success: false, message: "This share link has reached its maximum view limit." });
        }
        if (Number(link.organization_id) !== ctx.organizationId) {
            return res.status(403).json({ success: false, message: "Cross-tenant link access denied." });
        }
        if (link.recipient_email && ctx.email && link.recipient_email.toLowerCase() !== ctx.email.toLowerCase() && !ctx.isPrivileged) {
            return res.status(403).json({ success: false, message: "This share link is restricted to the designated recipient email." });
        }
        if (link.require_otp_mfa && !ctx.isPrivileged) {
            const verified = await hasVerifiedMfaForDocument({
                organizationId: ctx.organizationId,
                userId: ctx.userId,
                documentId: link.document_id
            });
            if (!verified) {
                return res.status(403).json({
                    success: false,
                    code: "MFA_REQUIRED",
                    documentId: link.document_id,
                    message: "MFA verification required before accessing this shared document."
                });
            }
        }

        const doc = await getDocumentById({
            organizationId: link.organization_id,
            companyId: link.company_id,
            documentId: link.document_id
        });
        if (!doc || doc.deleted_at) return res.status(404).json({ success: false, message: "Shared document no longer exists." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, companyId: link.company_id, document: doc });
        const ipAddress = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "";
        const dlpRes = await evaluateDlpForAction({
            organizationId: link.organization_id,
            companyId: link.company_id,
            userId: ctx.userId,
            userName: ctx.userName,
            document: doc,
            actionType: "view",
            ipAddress,
            deviceId: ctx.deviceId,
            requireManagedDeviceByTier: eff.policy?.require_managed_device,
            io: req.app?.get("io")
        });
        if (!dlpRes.allowed) {
            return res.status(403).json({
                success: false,
                code: dlpRes.code || "DLP_BLOCKED",
                message: dlpRes.reason || "Blocked by DLP policy."
            });
        }

        await db.execute(`UPDATE doc_share_links SET view_count = view_count + 1 WHERE id = ?`, [link.id]);

        return res.status(200).json({
            success: true,
            document: doc,
            policy: eff.policy,
            shareCapabilities: {
                allowDownload: !!link.allow_download && !eff.policy?.force_rendered_preview_only,
                linkType: link.link_type
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Access Request Workflow (DOC-12) ───────────────────────────────────────

exports.submitAccessRequestHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const justification = String(req.body?.justification || "").trim();
        if (!justification) {
            return res.status(400).json({ success: false, message: "Justification note is required." });
        }

        const requestedPerms = Array.isArray(req.body?.requestedPermissions) && req.body.requestedPermissions.length > 0
            ? req.body.requestedPermissions.filter((p) => GRANULAR_PERMISSIONS.includes(p))
            : ["view"];

        const [resIns] = await db.execute(
            `INSERT INTO doc_access_requests
                (organization_id, company_id, document_id, requester_id, requested_permissions_json, justification, requested_expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                documentId,
                ctx.userId,
                JSON.stringify(requestedPerms),
                justification,
                req.body?.requestedExpiresAt || null
            ]
        );

        const io = req.app.get("io");
        const startedWf = await syncModuleSubmissionToWorkflow({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            processType: "ACCESS_REQUEST",
            sourceEntityId: resIns.insertId,
            triggerEvent: "ON_SUBMIT",
            io,
            deviceId: ctx.deviceId
        });

        if (!startedWf) {
            await notifyUser({
                io,
                organization_id: ctx.organizationId,
                company_id: ctx.companyId,
                user_id: doc.owner_id,
                type: "doc_access_request",
                title: `Document Access Request: ${doc.title}`,
                message: `${ctx.userName} requested access (${requestedPerms.join(", ")})`,
                source_type: "document",
                source_id: documentId,
                deep_link: "/documents/access-requests"
            }).catch(() => {});
        }

        return res.status(201).json({
            success: true,
            requestId: resIns.insertId,
            message: "Access request submitted to document owner."
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.listAccessRequestsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);

        const [incoming] = await db.execute(
            `SELECT r.*,
                    d.title AS document_title, d.doc_code, d.classification_key, d.owner_id,
                    req_u.name AS requester_name, req_u.email AS requester_email,
                    app_u.name AS approver_name
             FROM doc_access_requests r
             JOIN documents d ON d.id = r.document_id
             JOIN users req_u ON req_u.id = r.requester_id
             LEFT JOIN users app_u ON app_u.id = r.approver_id
             WHERE r.organization_id = ? AND r.company_id = ?
               AND (
                   d.owner_id = ?
                   OR ? = 1
                   OR EXISTS (
                       SELECT 1 FROM document_permissions dp
                       WHERE dp.resource_type = 'document' AND dp.resource_id = d.id
                         AND dp.principal_type = 'user' AND dp.principal_id = ?
                         AND dp.revoked_at IS NULL AND (dp.can_manage_permissions = 1 OR dp.can_approve = 1)
                   )
               )
             ORDER BY FIELD(r.status, 'pending', 'approved', 'denied', 'expired'), r.created_at DESC`,
            [ctx.organizationId, ctx.companyId, ctx.userId, ctx.isPrivileged ? 1 : 0, ctx.userId]
        );

        const [outgoing] = await db.execute(
            `SELECT r.*,
                    d.title AS document_title, d.doc_code, d.classification_key,
                    own_u.name AS owner_name,
                    app_u.name AS approver_name
             FROM doc_access_requests r
             JOIN documents d ON d.id = r.document_id
             JOIN users own_u ON own_u.id = d.owner_id
             LEFT JOIN users app_u ON app_u.id = r.approver_id
             WHERE r.organization_id = ? AND r.company_id = ? AND r.requester_id = ?
             ORDER BY r.created_at DESC`,
            [ctx.organizationId, ctx.companyId, ctx.userId]
        );

        return res.status(200).json({ success: true, incoming, outgoing });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.decideAccessRequestHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const reqId = Number(req.params.reqId);
        const decision = req.body?.decision === "approve" ? "approved" : "denied";
        const decisionNote = req.body?.decisionNote || null;

        const [rows] = await db.execute(
            `SELECT * FROM doc_access_requests WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [reqId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Access request not found." });
        const requestRow = rows[0];

        const doc = await getDocumentById({ ...ctx, documentId: requestRow.document_id });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.manage_permissions && !eff.permissions.approve && !eff.isOwner && !ctx.isPrivileged) {
            return res.status(403).json({ success: false, message: "Not authorized to decide this access request." });
        }

        const grantExpiresAt = req.body?.grantExpiresAt || requestRow.requested_expires_at || null;
        await db.execute(
            `UPDATE doc_access_requests
             SET status = ?, approver_id = ?, decision_note = ?, grant_expires_at = ?, decided_at = NOW()
             WHERE id = ?`,
            [decision, ctx.userId, decisionNote, grantExpiresAt, reqId]
        );

        if (decision === "approved") {
            let perms = [];
            try {
                perms = typeof requestRow.requested_permissions_json === "string"
                    ? JSON.parse(requestRow.requested_permissions_json)
                    : requestRow.requested_permissions_json || ["view"];
            } catch {
                perms = ["view"];
            }

            const permCols = GRANULAR_PERMISSIONS.map((k) => (perms.includes(k) || k === "view" ? 1 : 0));
            await db.execute(
                `INSERT INTO document_permissions
                    (organization_id, company_id, resource_type, resource_id, principal_type, principal_id,
                     ${GRANULAR_PERMISSIONS.map((k) => `can_${k}`).join(", ")}, expires_at, granted_by)
                 VALUES (?, ?, 'document', ?, 'user', ?, ${GRANULAR_PERMISSIONS.map(() => "?").join(", ")}, ?, ?)`,
                [ctx.organizationId, ctx.companyId, doc.id, requestRow.requester_id, ...permCols, grantExpiresAt, ctx.userId]
            );
        }

        const io = req.app.get("io");
        await notifyUser({
            io,
            organization_id: ctx.organizationId,
            company_id: ctx.companyId,
            user_id: requestRow.requester_id,
            type: "doc_access_decision",
            title: `Document Access ${decision === "approved" ? "Approved" : "Denied"}`,
            message: `Your request for "${doc.title}" was ${decision}.`,
            source_type: "document",
            source_id: doc.id,
            deep_link: `/documents/${doc.id}`
        }).catch(() => {});

        await syncModuleDecisionToWorkflow({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            processType: "ACCESS_REQUEST",
            sourceEntityId: reqId,
            actorId: ctx.userId,
            action: decision === "approved" ? "APPROVE" : "REJECT",
            comment: decisionNote,
            finalOutcome: true,
            io,
            deviceId: ctx.deviceId
        });

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            `ACCESS_REQUEST_${decision.toUpperCase()}`,
            null,
            { reqId, documentId: doc.id, requesterId: requestRow.requester_id, decision },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId: doc.id,
            docCode: doc.doc_code,
            action: "access_request_decided",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { reqId, requesterId: requestRow.requester_id, decision }
        });

        return res.status(200).json({ success: true, status: decision, message: `Request ${decision}.` });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Periodic Access Reviews ────────────────────────────────────────────────

exports.listAccessReviewsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [campaigns] = await db.execute(
            `SELECT r.*, u.name AS reviewer_name,
                    (SELECT COUNT(*) FROM doc_access_review_items i WHERE i.review_id = r.id) AS total_items,
                    (SELECT COUNT(*) FROM doc_access_review_items i WHERE i.review_id = r.id AND i.decision = 'pending') AS pending_items
             FROM doc_access_reviews r
             LEFT JOIN users u ON u.id = r.reviewer_id
             WHERE r.organization_id = ? AND r.company_id = ?
             ORDER BY r.created_at DESC`,
            [ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true, campaigns });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.createAccessReviewCampaignHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const { campaignName, dueAt } = req.body;
        if (!campaignName || !String(campaignName).trim()) {
            return res.status(400).json({ success: false, message: "Campaign name is required." });
        }

        const [resCamp] = await db.execute(
            `INSERT INTO doc_access_reviews
                (organization_id, company_id, campaign_name, reviewer_id, due_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [ctx.organizationId, ctx.companyId, String(campaignName).trim(), ctx.userId, dueAt || null, ctx.userId]
        );
        const reviewId = resCamp.insertId;

        const [activeGrants] = await db.execute(
            `SELECT id, resource_id, principal_type, principal_id
             FROM document_permissions
             WHERE organization_id = ? AND company_id = ? AND resource_type = 'document' AND revoked_at IS NULL
             LIMIT 500`,
            [ctx.organizationId, ctx.companyId]
        );

        for (const g of activeGrants) {
            await db.execute(
                `INSERT INTO doc_access_review_items (review_id, permission_id, document_id, principal_type, principal_id)
                 VALUES (?, ?, ?, ?, ?)`,
                [reviewId, g.id, g.resource_id, g.principal_type, g.principal_id]
            );
        }

        return res.status(201).json({ success: true, reviewId, itemCount: activeGrants.length });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getAccessReviewItemsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const reviewId = Number(req.params.reviewId);
        const [items] = await db.execute(
            `SELECT i.*,
                    d.title AS document_title, d.doc_code, d.classification_key,
                    u.name AS user_name,
                    dep.department_name,
                    t.name AS team_name,
                    pr.name AS project_name
             FROM doc_access_review_items i
             JOIN doc_access_reviews r ON r.id = i.review_id
             JOIN documents d ON d.id = i.document_id
             LEFT JOIN users u ON i.principal_type = 'user' AND u.id = i.principal_id
             LEFT JOIN departments dep ON i.principal_type = 'department' AND dep.id = i.principal_id
             LEFT JOIN doc_teams t ON i.principal_type = 'team' AND t.id = i.principal_id
             LEFT JOIN projects pr ON i.principal_type = 'project' AND pr.id = i.principal_id
             WHERE i.review_id = ? AND r.organization_id = ? AND r.company_id = ?
             ORDER BY FIELD(i.decision, 'pending', 'revoke', 'keep'), i.id ASC`,
            [reviewId, ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true, items });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.decideAccessReviewItemHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const itemId = Number(req.params.itemId);
        const decision = req.body?.decision === "revoke" ? "revoke" : "keep";
        const notes = req.body?.notes || null;

        const [rows] = await db.execute(
            `SELECT i.*, r.organization_id, r.company_id FROM doc_access_review_items i
             JOIN doc_access_reviews r ON r.id = i.review_id
             WHERE i.id = ? AND r.organization_id = ? AND r.company_id = ? LIMIT 1`,
            [itemId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Review item not found." });
        const item = rows[0];

        await db.execute(
            `UPDATE doc_access_review_items SET decision = ?, decided_by = ?, decided_at = NOW(), notes = ? WHERE id = ?`,
            [decision, ctx.userId, notes, itemId]
        );

        if (decision === "revoke") {
            await db.execute(`UPDATE document_permissions SET revoked_at = NOW(), revoked_by = ? WHERE id = ?`, [
                ctx.userId,
                item.permission_id
            ]);
            const io = req.app.get("io");
            await invalidateDocumentSessions({
                organizationId: ctx.organizationId,
                documentId: item.document_id,
                userId: item.principal_type === "user" ? Number(item.principal_id) : null,
                io,
                reason: "access_review_revoked"
            });
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId: item.document_id,
                action: "permission_revoked",
                outcome: "success",
                ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
                deviceId: ctx.deviceId,
                metadata: { reviewItemId: itemId, permissionId: item.permission_id, source: "access_review" }
            });
        }

        // Check if campaign is fully reviewed
        const [rem] = await db.execute(
            `SELECT COUNT(*) AS cnt FROM doc_access_review_items WHERE review_id = ? AND decision = 'pending'`,
            [item.review_id]
        );
        if ((rem[0]?.cnt || 0) === 0) {
            await db.execute(`UPDATE doc_access_reviews SET status = 'completed', completed_at = NOW() WHERE id = ?`, [
                item.review_id
            ]);
        }

        return res.status(200).json({ success: true, decision });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
