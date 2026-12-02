const crypto = require("crypto");
const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { getDocumentById } = require("../models/documentModel.js");
const {
    resolveEffectiveDocumentPermissions,
    hasVerifiedMfaForDocument,
    hashToken
} = require("../services/docPermissionService.js");
const {
    getWatermarkPolicy,
    upsertWatermarkPolicy,
    buildWatermarkRenderSpec
} = require("../services/docWatermarkService.js");
const { getRenderManifest, renderControlledPage } = require("../services/docRenderService.js");
const { recordDocAuditEvent } = require("../services/docAuditService.js");
const { evaluateDlpForAction } = require("../services/docDlpService.js");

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
        ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || req.socket?.remoteAddress || "",
        deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null,
        isPrivileged
    };
};

// ─── Watermark Policy Settings (DOC-08) ─────────────────────────────────────

exports.getWatermarkPolicyHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const policy = await getWatermarkPolicy(ctx);
        return res.status(200).json({ success: true, policy });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateWatermarkPolicyHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const policy = await upsertWatermarkPolicy({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            updatedBy: ctx.userId,
            payload: req.body || {}
        });

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "document_policies",
            "UPDATE_WATERMARK_POLICY",
            null,
            {
                enabled: policy.enabled,
                opacity_percent: policy.opacity_percent,
                rotation_deg: policy.rotation_deg,
                privacy_mask_email: policy.privacy_mask_email,
                privacy_mask_ip: policy.privacy_mask_ip
            },
            null,
            ctx.companyId
        ).catch(() => {});

        return res.status(200).json({ success: true, policy, message: "Dynamic watermark settings updated." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Create Short-Lived Secure Viewer Session (DOC-04) ──────────────────────

exports.createViewerSessionHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc || doc.deleted_at) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view) {
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId: doc.id,
                docCode: doc.doc_code,
                action: "view_denied",
                outcome: "denied",
                ipAddress: ctx.ipAddress,
                deviceId: ctx.deviceId,
                metadata: { reason: "missing_view_permission" }
            });
            return res.status(403).json({
                success: false,
                code: "ACCESS_REQUEST_REQUIRED",
                message: "You do not have permission to view this document.",
                documentPreviewMeta: {
                    id: doc.id,
                    doc_code: doc.doc_code,
                    title: doc.title,
                    classification_key: doc.classification_key,
                    classification_label: doc.classification_label,
                    owner_name: doc.owner_name
                }
            });
        }

        const dlpCheck = await evaluateDlpForAction({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            userId: ctx.userId,
            userName: ctx.userName,
            document: doc,
            actionType: "view",
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId,
            requireManagedDeviceByTier: !!eff.policy.require_managed_device && !ctx.isPrivileged,
            io: req.app.get("io")
        });
        if (!dlpCheck.allowed) {
            return res.status(403).json({
                success: false,
                code: dlpCheck.code || "DLP_BLOCKED",
                message: dlpCheck.reason
            });
        }

        let mfaVerified = false;
        if (eff.mfaRequiredForView) {
            mfaVerified = await hasVerifiedMfaForDocument({
                organizationId: ctx.organizationId,
                userId: ctx.userId,
                documentId
            });
            if (!mfaVerified) {
                return res.status(403).json({
                    success: false,
                    code: "MFA_REQUIRED",
                    message: `MFA verification is required to open ${eff.policy.display_name || doc.classification_key} documents.`
                });
            }
        }

        if (doc.scan_status === "infected" || doc.status === "quarantined") {
            return res.status(423).json({
                success: false,
                message: "This document is quarantined by malware scanning and cannot be opened."
            });
        }

        const [verRows] = await db.execute(
            `SELECT * FROM document_versions WHERE id = ? AND document_id = ? LIMIT 1`,
            [doc.current_version_id, doc.id]
        );
        if (verRows.length === 0) {
            return res.status(404).json({ success: false, message: "Active document version not found." });
        }
        const version = verRows[0];

        const [userRows] = await db.execute(
            `SELECT id, name, username, email, employee_code FROM users WHERE id = ? LIMIT 1`,
            [ctx.userId]
        );
        const [compRows] = await db.execute(`SELECT name FROM companies WHERE id = ? LIMIT 1`, [ctx.companyId]);

        const wmPolicy = await getWatermarkPolicy(ctx);
        const watermark = buildWatermarkRenderSpec({
            policy: wmPolicy,
            viewer: userRows[0] || { id: ctx.userId, name: ctx.userName },
            companyName: compRows[0]?.name || "Interlink",
            docCode: doc.doc_code,
            ipAddress: ctx.ipAddress,
            forceActive: !!eff.policy.require_watermark
        });

        const manifest = await getRenderManifest({
            storageKey: version.storage_key,
            extension: version.extension,
            mimeType: version.mime_type,
            isPreviewSupported: !!version.is_preview_supported
        });

        const sessionId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
        const viewerToken = crypto.randomBytes(24).toString("hex");
        const ttlSeconds = Math.max(120, Math.min(3600, Number(eff.policy.session_ttl_seconds || 900)));
        const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

        const capabilities = {
            view: true,
            download: !!eff.permissions.download_original && !eff.policy.force_rendered_preview_only,
            print: !!eff.permissions.print && !eff.policy.force_rendered_preview_only,
            copyText: !!eff.permissions.copy_text && !eff.policy.force_rendered_preview_only,
            comment: !!eff.permissions.comment,
            uploadVersion: !!eff.permissions.upload_version,
            renderedPreviewOnly: !!eff.policy.force_rendered_preview_only || !eff.permissions.download_original
        };

        await db.execute(
            `INSERT INTO doc_viewer_sessions
                (id, organization_id, company_id, user_id, document_id, version_id, device_id, ip_address,
                 session_token_hash, granted_capabilities_json, mfa_verified, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                sessionId,
                ctx.organizationId,
                ctx.companyId,
                ctx.userId,
                doc.id,
                version.id,
                ctx.deviceId,
                ctx.ipAddress,
                hashToken(viewerToken),
                JSON.stringify(capabilities),
                mfaVerified ? 1 : 0,
                expiresAt
            ]
        );

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "SECURE_VIEW_OPENED",
            null,
            { documentId: doc.id, docCode: doc.doc_code, versionId: version.id, sessionId },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId: doc.id,
            versionId: version.id,
            docCode: doc.doc_code,
            action: "view_granted",
            outcome: "success",
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId,
            deviceTrustStatus: dlpCheck.deviceTrustStatus,
            metadata: { sessionId, classification: doc.classification_key }
        });

        return res.status(201).json({
            success: true,
            sessionId,
            viewerToken,
            expiresAt: expiresAt.toISOString(),
            capabilities,
            manifest,
            watermark,
            document: doc
        });
    } catch (err) {
        console.error("createViewerSessionHandler error:", err);
        return res.status(500).json({ success: false, message: "Failed to initialize secure viewer session." });
    }
};

// ─── Helper: Validate Active Viewer Session & Live ACL ──────────────────────

const validateActiveSession = async (req) => {
    const ctx = getCtx(req);
    const sessionId = String(req.params.sessionId || "").trim();
    const token = String(req.headers["x-viewer-token"] || req.query.vt || "").trim();

    if (!sessionId || !token) {
        return { ok: false, status: 401, message: "Missing viewer session token." };
    }

    const [rows] = await db.execute(
        `SELECT * FROM doc_viewer_sessions WHERE id = ? AND user_id = ? AND organization_id = ? LIMIT 1`,
        [sessionId, ctx.userId, ctx.organizationId]
    );
    if (rows.length === 0) {
        return { ok: false, status: 403, message: "Invalid viewer session." };
    }
    const sess = rows[0];
    if (sess.revoked_at) {
        return { ok: false, status: 403, code: "SESSION_REVOKED", message: "Viewer session has been revoked." };
    }
    if (new Date(sess.expires_at) < new Date()) {
        return { ok: false, status: 401, code: "SESSION_EXPIRED", message: "Viewer session expired." };
    }
    if (hashToken(token) !== sess.session_token_hash) {
        return { ok: false, status: 403, message: "Viewer session token mismatch." };
    }

    const doc = await getDocumentById({ ...ctx, documentId: sess.document_id });
    if (!doc || doc.deleted_at || doc.status === "quarantined") {
        return { ok: false, status: 403, message: "Document is no longer accessible." };
    }

    // Re-authorize against live permissions on every page request
    const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
    if (!eff.permissions.view) {
        await db.execute(`UPDATE doc_viewer_sessions SET revoked_at = NOW() WHERE id = ?`, [sess.id]);
        return { ok: false, status: 403, code: "PERMISSION_REVOKED", message: "Your permission to this document was revoked." };
    }

    return { ok: true, ctx, sess, doc, eff };
};

// ─── Stream Single Controlled Rendered Page ────────────────────────────────

exports.streamViewerPageHandler = async (req, res) => {
    try {
        const validation = await validateActiveSession(req);
        if (!validation.ok) {
            return res.status(validation.status).json({
                success: false,
                code: validation.code || "VIEWER_UNAUTHORIZED",
                message: validation.message
            });
        }

        const { ctx, sess, doc, eff } = validation;
        const pageNum = Math.max(1, Number(req.params.pageNum || 1));
        const sheetName = String(req.query.sheet || "");

        const [verRows] = await db.execute(
            `SELECT * FROM document_versions WHERE id = ? LIMIT 1`,
            [sess.version_id]
        );
        if (verRows.length === 0) {
            return res.status(404).json({ success: false, message: "Version not found." });
        }
        const version = verRows[0];

        const [userRows] = await db.execute(
            `SELECT id, name, username, email, employee_code FROM users WHERE id = ? LIMIT 1`,
            [ctx.userId]
        );
        const [compRows] = await db.execute(`SELECT name FROM companies WHERE id = ? LIMIT 1`, [ctx.companyId]);
        const wmPolicy = await getWatermarkPolicy(ctx);
        const watermarkSpec = buildWatermarkRenderSpec({
            policy: wmPolicy,
            viewer: userRows[0] || { id: ctx.userId, name: ctx.userName },
            companyName: compRows[0]?.name || "Interlink",
            docCode: doc.doc_code,
            ipAddress: ctx.ipAddress,
            forceActive: !!eff.policy.require_watermark
        });

        const rendered = await renderControlledPage({
            storageKey: version.storage_key,
            extension: version.extension,
            mimeType: version.mime_type,
            pageNum,
            sheetName,
            watermarkSpec
        });

        res.setHeader("Content-Type", rendered.contentType);
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Disposition", "inline");
        return res.status(200).send(rendered.body);
    } catch (err) {
        console.error("streamViewerPageHandler error:", err);
        return res.status(500).json({ success: false, message: "Failed to render secure page." });
    }
};

exports.viewerHeartbeatHandler = async (req, res) => {
    try {
        const validation = await validateActiveSession(req);
        if (!validation.ok) {
            return res.status(validation.status).json({
                success: false,
                code: validation.code || "VIEWER_UNAUTHORIZED",
                message: validation.message
            });
        }
        await db.execute(`UPDATE doc_viewer_sessions SET last_heartbeat_at = NOW() WHERE id = ?`, [validation.sess.id]);
        return res.status(200).json({ success: true, active: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.closeViewerSessionHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const sessionId = String(req.params.sessionId || "").trim();
        await db.execute(
            `UPDATE doc_viewer_sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND organization_id = ?`,
            [sessionId, ctx.userId, ctx.organizationId]
        );
        return res.status(200).json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Anti-Exfiltration Observable Telemetry ─────────────────────────────────

exports.recordViewerTelemetryHandler = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const sessionId = String(req.params.sessionId || "").trim();
        const eventType = String(req.body?.eventType || "").trim();
        const allowedEvents = new Set([
            "print_attempt",
            "copy_attempt",
            "context_menu",
            "share_attempt",
            "visibility_blur",
            "devtools_shortcut",
            "watermark_tamper"
        ]);
        if (!allowedEvents.has(eventType)) {
            return res.status(400).json({ success: false, message: "Unsupported telemetry event type." });
        }

        const [rows] = await db.execute(
            `SELECT id, document_id FROM doc_viewer_sessions WHERE id = ? AND user_id = ? AND organization_id = ? LIMIT 1`,
            [sessionId, ctx.userId, ctx.organizationId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Viewer session not found." });
        }

        const docId = rows[0].document_id;
        await db.execute(
            `INSERT INTO doc_viewer_telemetry
                (organization_id, company_id, session_id, user_id, document_id, event_type, detail_json, ip_address, device_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                sessionId,
                ctx.userId,
                docId,
                eventType,
                JSON.stringify(req.body?.detail || {}),
                ctx.ipAddress,
                ctx.deviceId
            ]
        );

        if (["print_attempt", "copy_attempt", "share_attempt", "watermark_tamper"].includes(eventType)) {
            await createAuditLog(
                ctx.userId,
                ctx.userName,
                ctx.deviceId,
                "documents",
                `VIEWER_${eventType.toUpperCase()}`,
                null,
                { documentId: docId, sessionId, ipAddress: ctx.ipAddress },
                null,
                ctx.companyId
            ).catch(() => {});
        }

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId: docId,
            action: eventType,
            outcome: "blocked",
            ipAddress: ctx.ipAddress,
            deviceId: ctx.deviceId,
            metadata: { sessionId, ...(req.body?.detail || {}) }
        });

        return res.status(201).json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
