const path = require("path");
const { PDFDocument } = require("pdf-lib");
const mammoth = require("mammoth");
const XLSX = require("xlsx");
const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { notifyUser } = require("../models/notificationModel.js");
const { getDocumentById, getQuotaSummary } = require("../models/documentModel.js");
const { isDocumentUnderLegalHold } = require("../models/docLifecycleModel.js");
const { resolveEffectiveDocumentPermissions } = require("../services/docPermissionService.js");
const { storeTempFileInVault, readVaultBuffer } = require("../services/vaultStorageService.js");
const { evaluateUploadPolicy } = require("../services/docUploadPolicyService.js");
const { cleanupTempFiles } = require("../middleware/docUploadMiddleware.js");
const { runDocumentGovernanceSweep } = require("../services/docGovernanceSweepService.js");
const { recordDocAuditEvent } = require("../services/docAuditService.js");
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
    let departmentId = req.user?.department_id || null;
    if (!departmentId && userId) {
        try {
            const [uRows] = await db.execute(`SELECT department_id FROM users WHERE id = ? LIMIT 1`, [userId]);
            departmentId = uRows[0]?.department_id || null;
        } catch (_) {}
    }
    return {
        organizationId,
        companyId,
        userId,
        userName: req.user?.name || req.user?.username || "User",
        departmentId,
        deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null,
        isPrivileged
    };
};

const computeNextVersion = (currentVer = "1.0", isMajor = false) => {
    const parts = String(currentVer || "1.0").split(".").map((n) => parseInt(n, 10) || 0);
    const major = parts[0] || 1;
    const minor = parts[1] || 0;
    return isMajor ? `${major + 1}.0` : `${major}.${minor + 1}`;
};

const extractComparableText = async (versionRow) => {
    const ext = String(versionRow.extension || "").toLowerCase();
    const mime = String(versionRow.mime_type || "").toLowerCase();
    try {
        const buf = await readVaultBuffer(versionRow.storage_key);
        if (ext === ".docx") {
            const res = await mammoth.extractRawText({ buffer: buf });
            return (res.value || "").slice(0, 25000);
        }
        if ([".xlsx", ".xls", ".csv"].includes(ext)) {
            const wb = XLSX.read(buf, { type: "buffer" });
            return wb.SheetNames.map((name) => {
                const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 }).slice(0, 60);
                return `[Sheet: ${name}]\n` + rows.map((r) => (r || []).join(" | ")).join("\n");
            })
                .join("\n\n")
                .slice(0, 25000);
        }
        if ([".txt", ".md"].includes(ext) || mime.startsWith("text/")) {
            return buf.toString("utf8").slice(0, 25000);
        }
        if (ext === ".pdf" || mime === "application/pdf") {
            const pdf = await PDFDocument.load(buf, { ignoreEncryption: true });
            return `PDF Document (${pdf.getPageCount()} page(s)) — File: ${versionRow.original_filename}, Size: ${versionRow.size_bytes} bytes`;
        }
        return `Binary File (${versionRow.original_filename}, ${versionRow.mime_type}, ${versionRow.size_bytes} bytes)`;
    } catch (err) {
        return `Unable to extract preview comparison (${err.message})`;
    }
};

// ─── Version History (DOC-09) ───────────────────────────────────────────────

exports.getDocumentVersionsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const [versions] = await db.execute(
            `SELECT v.id, v.document_id, v.version_number, v.original_filename, v.mime_type, v.extension,
                    v.size_bytes, v.is_encrypted, v.is_preview_supported, v.scan_status, v.scan_detail,
                    v.revision_notes, v.uploaded_by, v.created_at,
                    u.name AS uploaded_by_name,
                    (v.id = ?) AS is_current
             FROM document_versions v
             LEFT JOIN users u ON u.id = v.uploaded_by
             WHERE v.document_id = ? AND v.organization_id = ? AND v.company_id = ?
             ORDER BY v.id DESC`,
            [doc.current_version_id, documentId, ctx.organizationId, ctx.companyId]
        );

        return res.status(200).json({ success: true, versions });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.uploadNewVersionHandler = async (req, res) => {
    const file = req.file;
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        if (!file) return res.status(400).json({ success: false, message: "Version file is required." });

        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) {
            cleanupTempFiles([file]);
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.upload_version) {
            cleanupTempFiles([file]);
            return res.status(403).json({ success: false, message: "Upload version permission required." });
        }

        const quota = await getQuotaSummary({ ...ctx, spaceId: doc.space_id });
        const evalRes = evaluateUploadPolicy({
            originalName: file.originalname,
            mimeType: file.mimetype,
            sizeBytes: file.size,
            policy: quota.policy
        });
        if (!evalRes.allowed) {
            cleanupTempFiles([file]);
            return res.status(400).json({ success: false, message: evalRes.message });
        }
        if (quota.tenant_used_bytes + file.size > quota.policy.max_storage_bytes) {
            cleanupTempFiles([file]);
            return res.status(413).json({ success: false, message: "Tenant storage quota exceeded." });
        }
        if (quota.space_quota_bytes > 0 && quota.space_used_bytes + file.size > quota.space_quota_bytes) {
            cleanupTempFiles([file]);
            return res.status(413).json({ success: false, message: "Space storage quota exceeded." });
        }

        const vaultObj = await storeTempFileInVault({
            tempFilePath: file.path,
            organizationId: ctx.organizationId,
            companyId: ctx.companyId
        });

        const isMajor = req.body?.majorVersion === "true" || req.body?.majorVersion === true;
        const nextVer = computeNextVersion(doc.version_number, isMajor);
        const revisionNotes = String(req.body?.revisionNotes || "").trim() || `Uploaded v${nextVer}`;

        const [verRes] = await db.execute(
            `INSERT INTO document_versions
                (organization_id, company_id, document_id, version_number, storage_key, original_filename,
                 mime_type, extension, size_bytes, sha256_hash, is_encrypted, is_preview_supported,
                 scan_status, revision_notes, uploaded_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                documentId,
                nextVer,
                vaultObj.storageKey,
                file.originalname,
                file.mimetype || "application/octet-stream",
                evalRes.extension,
                vaultObj.sizeBytes,
                vaultObj.sha256Hash,
                0,
                evalRes.isPreviewSupported ? 1 : 0,
                evalRes.isPreviewSupported ? "clean" : "unsupported",
                revisionNotes,
                ctx.userId
            ]
        );
        const newVersionId = verRes.insertId;

        await db.execute(`UPDATE documents SET current_version_id = ?, updated_at = NOW() WHERE id = ?`, [
            newVersionId,
            documentId
        ]);
        await db.execute(`UPDATE doc_spaces SET used_bytes = used_bytes + ? WHERE id = ?`, [
            vaultObj.sizeBytes,
            doc.space_id
        ]);
        if (!evalRes.isPreviewSupported && evalRes.unsupportedMode === "quarantine") {
            await db.execute(`UPDATE documents SET status = 'quarantined' WHERE id = ?`, [documentId]);
        }

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "VERSION_UPLOADED",
            { previous_version: doc.version_number },
            { documentId, new_version: nextVer, versionId: newVersionId, revisionNotes },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            versionId: newVersionId,
            docCode: doc.doc_code,
            action: "version_uploaded",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { previousVersion: doc.version_number, newVersion: nextVer, isPreviewSupported: evalRes.isPreviewSupported }
        });

        return res.status(201).json({
            success: true,
            versionId: newVersionId,
            versionNumber: nextVer,
            message: `Uploaded version v${nextVer}.`
        });
    } catch (err) {
        cleanupTempFiles([file]);
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.compareDocumentVersionsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const v1Id = Number(req.query.v1);
        const v2Id = Number(req.query.v2);

        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view) return res.status(403).json({ success: false, message: "Access denied." });

        const [rows] = await db.execute(
            `SELECT v.*, u.name AS uploaded_by_name
             FROM document_versions v
             LEFT JOIN users u ON u.id = v.uploaded_by
             WHERE v.document_id = ? AND v.id IN (?, ?) AND v.organization_id = ?`,
            [documentId, v1Id, v2Id, ctx.organizationId]
        );
        const left = rows.find((r) => r.id === v1Id);
        const right = rows.find((r) => r.id === v2Id);
        if (!left || !right) {
            return res.status(404).json({ success: false, message: "Selected versions not found." });
        }

        const [leftText, rightText] = await Promise.all([extractComparableText(left), extractComparableText(right)]);
        return res.status(200).json({
            success: true,
            left: {
                id: left.id,
                version_number: left.version_number,
                original_filename: left.original_filename,
                size_bytes: left.size_bytes,
                uploaded_by_name: left.uploaded_by_name,
                created_at: left.created_at,
                revision_notes: left.revision_notes,
                text: leftText
            },
            right: {
                id: right.id,
                version_number: right.version_number,
                original_filename: right.original_filename,
                size_bytes: right.size_bytes,
                uploaded_by_name: right.uploaded_by_name,
                created_at: right.created_at,
                revision_notes: right.revision_notes,
                text: rightText
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.restoreDocumentVersionHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const targetVersionId = Number(req.params.versionId);

        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.edit && !eff.permissions.upload_version) {
            return res.status(403).json({ success: false, message: "Edit or upload version permission required to restore." });
        }

        const [targetRows] = await db.execute(
            `SELECT * FROM document_versions WHERE id = ? AND document_id = ? AND organization_id = ? LIMIT 1`,
            [targetVersionId, documentId, ctx.organizationId]
        );
        if (targetRows.length === 0) return res.status(404).json({ success: false, message: "Version not found." });
        const target = targetRows[0];

        const nextVer = computeNextVersion(doc.version_number, false);
        const [insRes] = await db.execute(
            `INSERT INTO document_versions
                (organization_id, company_id, document_id, version_number, storage_key, original_filename,
                 mime_type, extension, size_bytes, sha256_hash, is_encrypted, is_preview_supported,
                 scan_status, scan_detail, revision_notes, uploaded_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                documentId,
                nextVer,
                target.storage_key,
                target.original_filename,
                target.mime_type,
                target.extension,
                target.size_bytes,
                target.sha256_hash,
                0,
                target.is_preview_supported,
                target.scan_status,
                target.scan_detail,
                `Restored from v${target.version_number}`,
                ctx.userId
            ]
        );

        await db.execute(`UPDATE documents SET current_version_id = ?, updated_at = NOW() WHERE id = ?`, [
            insRes.insertId,
            documentId
        ]);

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "VERSION_RESTORED",
            { from_version: doc.version_number },
            { documentId, restored_from: target.version_number, new_version: nextVer },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            versionId: insRes.insertId,
            docCode: doc.doc_code,
            action: "version_restored",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { fromVersion: doc.version_number, restoredFrom: target.version_number, newVersion: nextVer }
        });

        return res.status(200).json({
            success: true,
            newVersionId: insRes.insertId,
            versionNumber: nextVer,
            message: `Restored v${target.version_number} as v${nextVer}.`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Document Comments ──────────────────────────────────────────────────────

exports.getDocumentCommentsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view) return res.status(403).json({ success: false, message: "Access denied." });

        const [comments] = await db.execute(
            `SELECT c.*, u.name AS author_name, ru.name AS resolved_by_name
             FROM doc_comments c
             JOIN users u ON u.id = c.user_id
             LEFT JOIN users ru ON ru.id = c.resolved_by
             WHERE c.document_id = ? AND c.organization_id = ?
             ORDER BY c.created_at ASC`,
            [documentId, ctx.organizationId]
        );

        return res.status(200).json({ success: true, comments });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.addDocumentCommentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.comment) {
            return res.status(403).json({ success: false, message: "Comment permission required." });
        }

        const body = String(req.body?.body || "").trim();
        if (!body) return res.status(400).json({ success: false, message: "Comment body cannot be empty." });

        const [insRes] = await db.execute(
            `INSERT INTO doc_comments
                (organization_id, company_id, document_id, version_id, page_number, user_id, parent_comment_id, body)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                documentId,
                req.body.versionId ? Number(req.body.versionId) : doc.current_version_id,
                req.body.pageNumber ? Number(req.body.pageNumber) : null,
                ctx.userId,
                req.body.parentCommentId ? Number(req.body.parentCommentId) : null,
                body
            ]
        );

        return res.status(201).json({ success: true, commentId: insRes.insertId });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.resolveDocumentCommentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const commentId = Number(req.params.commentId);
        const resolved = req.body?.resolved !== false;

        const [cRows] = await db.execute(
            `SELECT id, document_id FROM doc_comments WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [commentId, ctx.organizationId, ctx.companyId]
        );
        if (cRows.length === 0) {
            return res.status(404).json({ success: false, message: "Comment not found." });
        }
        const doc = await getDocumentById({ ...ctx, documentId: cRows[0].document_id });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }
        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.comment && !eff.permissions.edit && !eff.isOwner && !ctx.isPrivileged) {
            return res.status(403).json({ success: false, message: "Not authorized to resolve comments on this document." });
        }

        await db.execute(
            `UPDATE doc_comments SET is_resolved = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND organization_id = ? AND company_id = ?`,
            [resolved ? 1 : 0, resolved ? ctx.userId : null, resolved ? new Date() : null, commentId, ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Multi-Stage Document Approval Center (DOC-10) ──────────────────────────

exports.submitDocumentForApprovalHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.edit && !eff.isOwner && !ctx.isPrivileged) {
            return res.status(403).json({ success: false, message: "Not authorized to submit this document for approval." });
        }

        const approverIds = Array.isArray(req.body?.approverIds)
            ? req.body.approverIds.map((x) => Number(x)).filter((n) => n > 0)
            : [];
        if (approverIds.length === 0) {
            return res.status(400).json({ success: false, message: "Select at least one stage approver." });
        }

        const [existingPending] = await db.execute(
            `SELECT id FROM doc_approval_workflows
             WHERE document_id = ? AND organization_id = ? AND company_id = ? AND status = 'pending' LIMIT 1`,
            [documentId, ctx.organizationId, ctx.companyId]
        );
        if (existingPending.length > 0) {
            return res.status(409).json({
                success: false,
                message: "This document already has an active pending approval workflow."
            });
        }

        const [wfRes] = await db.execute(
            `INSERT INTO doc_approval_workflows
                (organization_id, company_id, document_id, version_id, title, notes, submitted_by, current_step, total_steps, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'pending')`,
            [
                ctx.organizationId,
                ctx.companyId,
                documentId,
                doc.current_version_id,
                req.body?.title || `Release Review: ${doc.title}`,
                req.body?.notes || null,
                ctx.userId,
                approverIds.length
            ]
        );
        const workflowId = wfRes.insertId;

        for (let i = 0; i < approverIds.length; i++) {
            await db.execute(
                `INSERT INTO doc_approval_steps (workflow_id, step_order, approver_type, approver_id, step_label, status)
                 VALUES (?, ?, 'user', ?, ?, 'pending')`,
                [workflowId, i + 1, approverIds[i], `Stage ${i + 1} Review`]
            );
        }

        await db.execute(`UPDATE documents SET status = 'pending_approval' WHERE id = ?`, [documentId]);

        const io = req.app.get("io");
        const startedWf = await syncModuleSubmissionToWorkflow({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            processType: "DOCUMENT_REVIEW",
            sourceEntityId: documentId,
            triggerEvent: "ON_SUBMIT",
            extraPayload: { legacy_doc_workflow_id: workflowId },
            io,
            deviceId: ctx.deviceId
        });

        if (!startedWf) {
            await notifyUser({
                io,
                organization_id: ctx.organizationId,
                company_id: ctx.companyId,
                user_id: approverIds[0],
                type: "doc_approval_assigned",
                title: `Document Approval Requested: ${doc.title}`,
                message: `${ctx.userName} submitted ${doc.doc_code} for Stage 1 review.`,
                source_type: "document",
                source_id: documentId,
                deep_link: "/documents/approvals"
            }).catch(() => {});
        }

        return res.status(201).json({ success: true, workflowId, message: "Submitted for multi-stage approval." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.listApprovalWorkflowsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [workflows] = await db.execute(
            `SELECT w.*, d.title AS document_title, d.doc_code, d.classification_key,
                    sub.name AS submitted_by_name
             FROM doc_approval_workflows w
             JOIN documents d ON d.id = w.document_id
             LEFT JOIN users sub ON sub.id = w.submitted_by
             WHERE w.organization_id = ? AND w.company_id = ?
               AND (
                   ? = 1
                   OR w.submitted_by = ?
                   OR EXISTS (
                       SELECT 1 FROM doc_approval_steps s
                       WHERE s.workflow_id = w.id AND s.approver_type = 'user' AND s.approver_id = ?
                   )
               )
             ORDER BY FIELD(w.status, 'pending', 'changes_requested', 'approved', 'rejected', 'cancelled'), w.created_at DESC
             LIMIT 150`,
            [ctx.organizationId, ctx.companyId, ctx.isPrivileged ? 1 : 0, ctx.userId, ctx.userId]
        );

        for (const wf of workflows) {
            const [steps] = await db.execute(
                `SELECT s.*, u.name AS approver_name, du.name AS decided_by_name
                 FROM doc_approval_steps s
                 LEFT JOIN users u ON s.approver_type = 'user' AND u.id = s.approver_id
                 LEFT JOIN users du ON du.id = s.decided_by
                 WHERE s.workflow_id = ?
                 ORDER BY s.step_order ASC`,
                [wf.id]
            );
            wf.steps = steps;
        }

        return res.status(200).json({ success: true, workflows });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.decideApprovalStepHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const workflowId = Number(req.params.workflowId);
        if (!["approved", "rejected", "changes_requested"].includes(req.body?.decision)) {
            return res.status(400).json({ success: false, message: "Invalid approval decision." });
        }
        const decision = req.body.decision;
        const decisionNote = req.body?.decisionNote || null;

        const [wfRows] = await db.execute(
            `SELECT * FROM doc_approval_workflows WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1`,
            [workflowId, ctx.organizationId, ctx.companyId]
        );
        if (wfRows.length === 0) return res.status(404).json({ success: false, message: "Workflow not found." });
        const wf = wfRows[0];
        if (wf.status !== "pending") {
            return res.status(400).json({ success: false, message: "This approval workflow is already closed." });
        }

        const [stepRows] = await db.execute(
            `SELECT * FROM doc_approval_steps WHERE workflow_id = ? AND step_order = ? LIMIT 1`,
            [workflowId, wf.current_step]
        );
        if (stepRows.length === 0) return res.status(404).json({ success: false, message: "Active step not found." });
        const activeStep = stepRows[0];

        if (!ctx.isPrivileged && Number(activeStep.approver_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "You are not the assigned reviewer for the current stage." });
        }

        await db.execute(
            `UPDATE doc_approval_steps SET status = ?, decision_note = ?, decided_by = ?, decided_at = NOW() WHERE id = ?`,
            [decision, decisionNote, ctx.userId, activeStep.id]
        );

        const io = req.app.get("io");
        if (decision === "approved") {
            if (wf.current_step < wf.total_steps) {
                const nextStepNum = wf.current_step + 1;
                await db.execute(`UPDATE doc_approval_workflows SET current_step = ? WHERE id = ?`, [nextStepNum, workflowId]);
                const [nextStepRows] = await db.execute(
                    `SELECT approver_id FROM doc_approval_steps WHERE workflow_id = ? AND step_order = ? LIMIT 1`,
                    [workflowId, nextStepNum]
                );
                if (nextStepRows[0]?.approver_id) {
                    await notifyUser({
                        io,
                        organization_id: ctx.organizationId,
                        company_id: ctx.companyId,
                        user_id: nextStepRows[0].approver_id,
                        type: "doc_approval_assigned",
                        title: `Stage ${nextStepNum} Approval Required`,
                        message: `Document approval advanced to Stage ${nextStepNum}.`,
                        source_type: "document",
                        source_id: wf.document_id,
                        deep_link: "/documents/approvals"
                    }).catch(() => {});
                }
            } else {
                await db.execute(
                    `UPDATE doc_approval_workflows SET status = 'approved', completed_at = NOW() WHERE id = ?`,
                    [workflowId]
                );
                await db.execute(`UPDATE documents SET status = 'active' WHERE id = ?`, [wf.document_id]);
                await notifyUser({
                    io,
                    organization_id: ctx.organizationId,
                    company_id: ctx.companyId,
                    user_id: wf.submitted_by,
                    type: "doc_approval_completed",
                    title: "Document Approved & Released",
                    message: "All approval stages completed.",
                    source_type: "document",
                    source_id: wf.document_id,
                    deep_link: `/documents/${wf.document_id}`
                }).catch(() => {});
            }
        } else {
            await db.execute(
                `UPDATE doc_approval_workflows SET status = ?, completed_at = NOW() WHERE id = ?`,
                [decision, workflowId]
            );
            await db.execute(`UPDATE documents SET status = ? WHERE id = ?`, [
                decision === "changes_requested" ? "pending_approval" : "rejected",
                wf.document_id
            ]);
            await notifyUser({
                io,
                organization_id: ctx.organizationId,
                company_id: ctx.companyId,
                user_id: wf.submitted_by,
                type: "doc_approval_rejected",
                title: decision === "changes_requested" ? "Document Changes Requested" : "Document Approval Rejected",
                message: decisionNote || "Reviewer requested updates.",
                source_type: "document",
                source_id: wf.document_id,
                deep_link: `/documents/${wf.document_id}`
            }).catch(() => {});
        }

        await syncModuleDecisionToWorkflow({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            processType: "DOCUMENT_REVIEW",
            sourceEntityId: wf.document_id,
            actorId: ctx.userId,
            action:
                decision === "approved"
                    ? "APPROVE"
                    : decision === "rejected"
                    ? "REJECT"
                    : "REQUEST_CHANGES",
            comment: decisionNote,
            finalOutcome: decision !== "approved" || wf.current_step >= wf.total_steps,
            io,
            deviceId: ctx.deviceId
        });

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "document_approvals",
            `APPROVAL_${decision.toUpperCase()}`,
            null,
            { workflowId, documentId: wf.document_id, step: wf.current_step, decision, decisionNote },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId: wf.document_id,
            action: "approval_decision",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { workflowId, step: wf.current_step, decision }
        });

        return res.status(200).json({ success: true, decision });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── Retention, Expiry & Legal Holds (DOC-15) ───────────────────────────────

exports.listRetentionPoliciesHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [policies] = await db.execute(
            `SELECT * FROM doc_retention_policies
             WHERE organization_id = ? AND company_id = ?
             ORDER BY created_at DESC`,
            [ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true, policies });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.createRetentionPolicyHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const { name, scopeType = "classification", scopeValue = "internal", retentionDays = 365, reminderDays = [30, 7, 1], postRetentionAction = "archive" } = req.body;
        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Policy name is required." });
        }
        const [resIns] = await db.execute(
            `INSERT INTO doc_retention_policies
                (organization_id, company_id, name, scope_type, scope_value, retention_days,
                 expiry_reminder_days_json, post_retention_action, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                String(name).trim(),
                scopeType,
                scopeValue,
                Math.max(1, Number(retentionDays)),
                JSON.stringify(Array.isArray(reminderDays) ? reminderDays.map(Number) : [30, 7, 1]),
                ["archive", "require_review", "secure_delete"].includes(postRetentionAction) ? postRetentionAction : "archive",
                ctx.userId
            ]
        );
        return res.status(201).json({ success: true, policyId: resIns.insertId });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.assignDocumentRetentionHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.edit && !ctx.isPrivileged) {
            return res.status(403).json({ success: false, message: "Edit permission required." });
        }

        let retentionPolicyId = req.body?.retentionPolicyId ? Number(req.body.retentionPolicyId) : null;
        let expiresAt = req.body?.expiresAt || null;

        if (retentionPolicyId && !expiresAt) {
            const [pRows] = await db.execute(
                `SELECT retention_days FROM doc_retention_policies WHERE id = ? AND organization_id = ? LIMIT 1`,
                [retentionPolicyId, ctx.organizationId]
            );
            if (pRows.length > 0) {
                expiresAt = new Date(Date.now() + Number(pRows[0].retention_days) * 86400 * 1000);
            }
        }

        await db.execute(
            `UPDATE documents SET retention_policy_id = ?, expires_at = ?, expiry_reminded_days_json = NULL WHERE id = ?`,
            [retentionPolicyId, expiresAt, documentId]
        );
        return res.status(200).json({ success: true, expiresAt });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getRetentionGovernanceDashboardHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [expiring] = await db.execute(
            `SELECT d.id, d.doc_code, d.title, d.classification_key, d.expires_at, d.is_archived,
                    rp.name AS policy_name, rp.post_retention_action,
                    u.name AS owner_name,
                    EXISTS (
                        SELECT 1 FROM doc_legal_hold_items lhi
                        JOIN doc_legal_holds lh ON lh.id = lhi.hold_id
                        WHERE lh.status = 'active' AND lhi.resource_type = 'document' AND lhi.resource_id = d.id
                    ) AS has_legal_hold
             FROM documents d
             LEFT JOIN doc_retention_policies rp ON rp.id = d.retention_policy_id
             LEFT JOIN users u ON u.id = d.owner_id
             WHERE d.organization_id = ? AND d.company_id = ? AND d.deleted_at IS NULL
               AND (d.expires_at IS NOT NULL OR d.is_archived = 1)
             ORDER BY d.expires_at ASC
             LIMIT 150`,
            [ctx.organizationId, ctx.companyId]
        );

        const [holds] = await db.execute(
            `SELECT lh.*, u.name AS placed_by_name, ru.name AS released_by_name,
                    (SELECT COUNT(*) FROM doc_legal_hold_items lhi WHERE lhi.hold_id = lh.id) AS item_count
             FROM doc_legal_holds lh
             LEFT JOIN users u ON u.id = lh.placed_by
             LEFT JOIN users ru ON ru.id = lh.released_by
             WHERE lh.organization_id = ? AND lh.company_id = ?
             ORDER BY FIELD(lh.status, 'active', 'released'), lh.created_at DESC`,
            [ctx.organizationId, ctx.companyId]
        );

        for (const h of holds) {
            const [items] = await db.execute(
                `SELECT lhi.*, d.title AS document_title, d.doc_code, f.name AS folder_name
                 FROM doc_legal_hold_items lhi
                 LEFT JOIN documents d ON lhi.resource_type = 'document' AND d.id = lhi.resource_id
                 LEFT JOIN doc_folders f ON lhi.resource_type = 'folder' AND f.id = lhi.resource_id
                 WHERE lhi.hold_id = ?`,
                [h.id]
            );
            h.items = items;
        }

        const [policies] = await db.execute(
            `SELECT * FROM doc_retention_policies WHERE organization_id = ? AND company_id = ? ORDER BY created_at DESC`,
            [ctx.organizationId, ctx.companyId]
        );

        return res.status(200).json({ success: true, expiring, holds, policies });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.createLegalHoldHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const { matterName, caseReference, reason, documentIds = [], folderIds = [] } = req.body;
        if (!matterName || !reason) {
            return res.status(400).json({ success: false, message: "Matter name and reason are required." });
        }

        const [holdRes] = await db.execute(
            `INSERT INTO doc_legal_holds (organization_id, company_id, matter_name, case_reference, reason, placed_by)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [ctx.organizationId, ctx.companyId, String(matterName).trim(), caseReference || null, reason, ctx.userId]
        );
        const holdId = holdRes.insertId;

        for (const docId of documentIds) {
            await db.execute(
                `INSERT IGNORE INTO doc_legal_hold_items (hold_id, organization_id, resource_type, resource_id, added_by)
                 VALUES (?, ?, 'document', ?, ?)`,
                [holdId, ctx.organizationId, Number(docId), ctx.userId]
            );
        }
        for (const fId of folderIds) {
            await db.execute(
                `INSERT IGNORE INTO doc_legal_hold_items (hold_id, organization_id, resource_type, resource_id, added_by)
                 VALUES (?, ?, 'folder', ?, ?)`,
                [holdId, ctx.organizationId, Number(fId), ctx.userId]
            );
        }

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "document_retention",
            "LEGAL_HOLD_PLACED",
            null,
            { holdId, matterName, caseReference, documentIds, folderIds },
            null,
            ctx.companyId
        ).catch(() => {});

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId: documentIds?.[0] ? Number(documentIds[0]) : null,
            action: "legal_hold_placed",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { holdId, matterName, caseReference, documentCount: documentIds.length, folderCount: folderIds.length }
        });

        return res.status(201).json({ success: true, holdId, message: "Legal hold placed." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.releaseLegalHoldHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const holdId = Number(req.params.holdId);
        await db.execute(
            `UPDATE doc_legal_holds SET status = 'released', released_by = ?, released_at = NOW()
             WHERE id = ? AND organization_id = ? AND company_id = ?`,
            [ctx.userId, holdId, ctx.organizationId, ctx.companyId]
        );
        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            action: "legal_hold_released",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { holdId }
        });
        return res.status(200).json({ success: true, message: "Legal hold released." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.triggerGovernanceSweepHandler = async (req, res) => {
    try {
        await runDocumentGovernanceSweep(req.app.get("io"), true);
        return res.status(200).json({ success: true, message: "Document retention & expiry sweep executed." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
