const path = require("path");
const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const {
    getAccessibleSpaces,
    canUserAccessSpace,
    listTeams,
    createTeamWithSpace,
    getEffectiveStoragePolicy,
    listStoragePolicies,
    upsertStoragePolicy,
    getQuotaSummary,
    createFolder,
    getFolderBreadcrumbs,
    moveFolder,
    createDocumentWithInitialVersion,
    getDocumentById,
    listSpaceItems,
    searchAllAccessibleDocuments,
    updateDocumentMetadata,
    moveDocumentToFolder,
    archiveDocument,
    softDeleteDocument,
    restoreDocument,
    permanentlyPurgeDocument,
    listClassifications,
    buildUserDocAccessClause
} = require("../models/documentModel.js");
const {
    storeTempFileInVault,
    openVaultReadStream,
    secureDeleteVaultObject
} = require("../services/vaultStorageService.js");
const { evaluateUploadPolicy } = require("../services/docUploadPolicyService.js");
const { cleanupTempFiles } = require("../middleware/docUploadMiddleware.js");
const {
    resolveEffectiveDocumentPermissions,
    hasVerifiedMfaForDocument,
    hashToken
} = require("../services/docPermissionService.js");
const { getWatermarkPolicy, buildWatermarkRenderSpec } = require("../services/docWatermarkService.js");
const { prepareWatermarkedDownload } = require("../services/docRenderService.js");
const { isDocumentUnderLegalHold } = require("../models/docLifecycleModel.js");
const { recordDocAuditEvent } = require("../services/docAuditService.js");
const { evaluateDlpForAction } = require("../services/docDlpService.js");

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
        email: req.user?.email || "",
        departmentId,
        deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null,
        isPrivileged
    };
};

const parseLabelsInput = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
        } catch {
            return raw.split(",").map((x) => x.trim()).filter(Boolean);
        }
    }
    return [];
};

const parseMetadataInput = (raw) => {
    if (!raw) return {};
    if (typeof raw === "object" && !Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
        } catch {
            return {};
        }
    }
    return {};
};

exports.getRepositoryOverview = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [spaces, classifications, quota, teams] = await Promise.all([
            getAccessibleSpaces(ctx),
            listClassifications(ctx),
            getQuotaSummary(ctx),
            listTeams(ctx)
        ]);

        const accessClause = !ctx.isPrivileged ? buildUserDocAccessClause(ctx.userId) : null;
        const [countsRows] = await db.execute(
            `SELECT
                SUM(CASE WHEN d.deleted_at IS NULL AND d.is_archived = 0 THEN 1 ELSE 0 END) AS active_count,
                SUM(CASE WHEN d.deleted_at IS NULL AND d.is_archived = 1 THEN 1 ELSE 0 END) AS archived_count,
                SUM(CASE WHEN d.deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trash_count
             FROM documents d
             LEFT JOIN doc_spaces s ON s.id = d.space_id
             WHERE d.organization_id = ? AND d.company_id = ?${accessClause ? ` AND ${accessClause.sql}` : ""}`,
            accessClause ? [ctx.organizationId, ctx.companyId, ...accessClause.params] : [ctx.organizationId, ctx.companyId]
        );

        return res.status(200).json({
            success: true,
            spaces,
            classifications,
            quota,
            teams,
            counts: countsRows[0] || { active_count: 0, archived_count: 0, trash_count: 0 }
        });
    } catch (err) {
        console.error("getRepositoryOverview error:", err);
        return res.status(500).json({ success: false, message: "Failed to load document repository", error: err.message });
    }
};

exports.getTeamsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const teams = await listTeams(ctx);
        return res.status(200).json({ success: true, teams });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to load teams", error: err.message });
    }
};

exports.createTeamHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const { name, description, leadUserId, memberIds } = req.body;
        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Team name is required." });
        }

        const result = await createTeamWithSpace({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            name: String(name).trim(),
            description,
            leadUserId: leadUserId ? Number(leadUserId) : ctx.userId,
            memberIds: Array.isArray(memberIds) ? memberIds : [],
            createdBy: ctx.userId
        });

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "CREATE_TEAM_SPACE",
            null,
            { teamId: result.teamId, spaceId: result.spaceId, name },
            null,
            ctx.companyId
        ).catch(() => {});

        return res.status(201).json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to create team space", error: err.message });
    }
};

exports.browseSpaceHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const spaceId = req.params.spaceId ? Number(req.params.spaceId) : null;
        const folderId = req.query.folderId ? Number(req.query.folderId) : null;
        const viewMode = ["active", "archived", "trash"].includes(req.query.viewMode) ? req.query.viewMode : "active";

        if (spaceId) {
            const access = await canUserAccessSpace({ ...ctx, spaceId });
            if (!access.space) {
                return res.status(404).json({ success: false, message: "Space not found." });
            }
            if (!access.allowed) {
                return res.status(403).json({ success: false, message: "Access denied to this document space." });
            }
        } else if (viewMode === "active") {
            return res.status(400).json({ success: false, message: "spaceId is required for folder browsing." });
        }

        const [listing, breadcrumbs, quota] = await Promise.all([
            listSpaceItems({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                spaceId,
                folderId,
                userId: ctx.userId,
                isPrivileged: ctx.isPrivileged,
                viewMode,
                search: req.query.q || "",
                classificationKey: req.query.classification || "",
                priority: req.query.priority || "",
                label: req.query.label || "",
                mimeGroup: req.query.mimeGroup || ""
            }),
            folderId ? getFolderBreadcrumbs(folderId) : Promise.resolve([]),
            getQuotaSummary({ ...ctx, spaceId })
        ]);

        return res.status(200).json({
            success: true,
            folders: listing.folders,
            documents: listing.documents,
            breadcrumbs,
            quota
        });
    } catch (err) {
        console.error("browseSpaceHandler error:", err);
        return res.status(500).json({ success: false, message: "Failed to browse documents", error: err.message });
    }
};

exports.createFolderHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const { spaceId, parentFolderId, name } = req.body;
        if (!spaceId || !name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "spaceId and folder name are required." });
        }

        const access = await canUserAccessSpace({ ...ctx, spaceId: Number(spaceId) });
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied to create folders in this space." });
        }

        const folder = await createFolder({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            spaceId: Number(spaceId),
            parentFolderId: parentFolderId ? Number(parentFolderId) : null,
            name: String(name).trim(),
            createdBy: ctx.userId
        });

        return res.status(201).json({ success: true, folder });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message || "Failed to create folder" });
    }
};

exports.renameFolderHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const folderId = Number(req.params.folderId);
        const { name } = req.body;
        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Folder name is required." });
        }

        const [rows] = await db.execute(
            `SELECT * FROM doc_folders WHERE id = ? AND organization_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
            [folderId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Folder not found." });

        const access = await canUserAccessSpace({ ...ctx, spaceId: rows[0].space_id });
        if (!access.allowed) return res.status(403).json({ success: false, message: "Access denied." });

        await db.execute(`UPDATE doc_folders SET name = ? WHERE id = ?`, [String(name).trim(), folderId]);
        return res.status(200).json({ success: true, message: "Folder renamed." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.moveFolderHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const folderId = Number(req.params.folderId);
        const targetParentFolderId = req.body.targetParentFolderId ? Number(req.body.targetParentFolderId) : null;

        const [rows] = await db.execute(
            `SELECT space_id FROM doc_folders WHERE id = ? AND organization_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
            [folderId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Folder not found." });

        const access = await canUserAccessSpace({ ...ctx, spaceId: rows[0].space_id });
        if (!access.allowed) return res.status(403).json({ success: false, message: "Access denied." });

        await moveFolder({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            folderId,
            targetParentFolderId
        });

        return res.status(200).json({ success: true, message: "Folder moved." });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message || "Failed to move folder." });
    }
};

exports.deleteFolderHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const folderId = Number(req.params.folderId);
        const [rows] = await db.execute(
            `SELECT * FROM doc_folders WHERE id = ? AND organization_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
            [folderId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Folder not found." });

        const access = await canUserAccessSpace({ ...ctx, spaceId: rows[0].space_id });
        if (!access.allowed) return res.status(403).json({ success: false, message: "Access denied." });

        const [subtreeFolders] = await db.execute(
            `SELECT id FROM doc_folders
             WHERE space_id = ? AND organization_id = ? AND company_id = ?
               AND deleted_at IS NULL AND materialized_path LIKE ?`,
            [rows[0].space_id, ctx.organizationId, ctx.companyId, `${rows[0].materialized_path}%`]
        );
        const folderIdsToDelete = subtreeFolders.map((f) => f.id);
        if (!folderIdsToDelete.includes(folderId)) folderIdsToDelete.push(folderId);
        const placeholders = folderIdsToDelete.map(() => "?").join(",");

        await db.execute(
            `UPDATE doc_folders SET deleted_at = NOW() WHERE id IN (${placeholders}) AND organization_id = ? AND company_id = ?`,
            [...folderIdsToDelete, ctx.organizationId, ctx.companyId]
        );
        await db.execute(
            `UPDATE documents
             SET deleted_at = NOW(), deleted_by = ?, purge_after_at = DATE_ADD(NOW(), INTERVAL 30 DAY)
             WHERE folder_id IN (${placeholders}) AND organization_id = ? AND company_id = ? AND deleted_at IS NULL`,
            [ctx.userId, ...folderIdsToDelete, ctx.organizationId, ctx.companyId]
        );
        return res.status(200).json({ success: true, message: "Folder moved to trash." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.uploadDocumentsBatchHandler = async (req, res) => {
    const uploadedFiles = req.files || [];
    try {
        const ctx = await getCtx(req);
        const spaceId = Number(req.body.spaceId);
        const folderId = req.body.folderId ? Number(req.body.folderId) : null;

        if (!spaceId || uploadedFiles.length === 0) {
            cleanupTempFiles(uploadedFiles);
            return res.status(400).json({ success: false, message: "spaceId and at least one file are required." });
        }

        const access = await canUserAccessSpace({ ...ctx, spaceId });
        if (!access.allowed || !access.space) {
            cleanupTempFiles(uploadedFiles);
            return res.status(403).json({ success: false, message: "Access denied to upload to this space." });
        }

        const quota = await getQuotaSummary({ ...ctx, spaceId });
        const policy = quota.policy;

        const totalBatchBytes = uploadedFiles.reduce((acc, f) => acc + Number(f.size || 0), 0);
        const usedAgainstPolicy =
            policy.scope_type === "user" ? quota.user_used_bytes : quota.tenant_used_bytes;
        if (usedAgainstPolicy + totalBatchBytes > policy.max_storage_bytes) {
            cleanupTempFiles(uploadedFiles);
            return res.status(413).json({
                success: false,
                code: "TENANT_QUOTA_EXCEEDED",
                message: "Upload exceeds tenant/user storage quota."
            });
        }
        if (quota.space_quota_bytes > 0 && quota.space_used_bytes + totalBatchBytes > quota.space_quota_bytes) {
            cleanupTempFiles(uploadedFiles);
            return res.status(413).json({
                success: false,
                code: "SPACE_QUOTA_EXCEEDED",
                message: "Upload exceeds space storage quota."
            });
        }

        const classificationKey = req.body.classificationKey || "internal";
        const priority = ["low", "medium", "high", "urgent"].includes(req.body.priority) ? req.body.priority : "medium";
        const labels = parseLabelsInput(req.body.labels);
        const customMetadata = parseMetadataInput(req.body.customMetadata);
        const customTitle = uploadedFiles.length === 1 && req.body.title ? String(req.body.title).trim() : null;
        const description = req.body.description || null;
        const revisionNotes = req.body.revisionNotes || "Initial upload";

        const results = [];
        const rejected = [];

        for (const file of uploadedFiles) {
            const evalRes = evaluateUploadPolicy({
                originalName: file.originalname,
                mimeType: file.mimetype,
                sizeBytes: file.size,
                policy
            });

            if (!evalRes.allowed) {
                cleanupTempFiles([file]);
                rejected.push({ filename: file.originalname, code: evalRes.code, message: evalRes.message });
                continue;
            }

            const vaultObj = await storeTempFileInVault({
                tempFilePath: file.path,
                organizationId: ctx.organizationId,
                companyId: ctx.companyId
            });

            let created;
            try {
                created = await createDocumentWithInitialVersion({
                    organizationId: ctx.organizationId,
                    companyId: ctx.companyId,
                    spaceId,
                    folderId,
                    title: customTitle || path.parse(file.originalname).name || file.originalname,
                    description,
                    classificationKey,
                    priority,
                    labels,
                    customMetadata,
                    ownerId: ctx.userId,
                    departmentId: access.space.department_id || null,
                    teamId: access.space.team_id || null,
                    projectId: access.space.project_id || null,
                    storageKey: vaultObj.storageKey,
                    originalFilename: file.originalname,
                    mimeType: file.mimetype || "application/octet-stream",
                    extension: evalRes.extension,
                    sizeBytes: vaultObj.sizeBytes,
                    sha256Hash: vaultObj.sha256Hash,
                    isEncrypted: false,
                    isPreviewSupported: evalRes.isPreviewSupported,
                    status: !evalRes.isPreviewSupported && evalRes.unsupportedMode === "quarantine" ? "quarantined" : "active",
                    revisionNotes
                });
            } catch (dbErr) {
                await secureDeleteVaultObject(vaultObj.storageKey);
                throw dbErr;
            }

            results.push({
                id: created.documentId,
                doc_code: created.docCode,
                version_id: created.versionId,
                original_filename: file.originalname,
                is_preview_supported: evalRes.isPreviewSupported
            });
        }

        await createAuditLog(
            ctx.userId,
            ctx.userName,
            ctx.deviceId,
            "documents",
            "UPLOAD_BATCH",
            null,
            { spaceId, uploadedCount: results.length, rejectedCount: rejected.length },
            null,
            ctx.companyId
        ).catch(() => {});

        const statusCode = results.length > 0 ? 201 : 400;
        return res.status(statusCode).json({
            success: results.length > 0,
            uploaded: results,
            rejected,
            message: results.length > 0
                ? `${results.length} document(s) stored in private vault${rejected.length ? `, ${rejected.length} rejected` : ""}.`
                : rejected[0]?.message || "All files failed upload policy checks."
        });
    } catch (err) {
        cleanupTempFiles(uploadedFiles);
        console.error("uploadDocumentsBatchHandler error:", err);
        return res.status(500).json({ success: false, message: "Upload failed", error: err.message });
    }
};

exports.getDocumentDetailHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            documentId
        });
        if (!doc) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.view) {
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
                    owner_name: doc.owner_name,
                    space_name: doc.space_name
                }
            });
        }

        if (eff.mfaRequiredForView) {
            const verified = await hasVerifiedMfaForDocument({
                organizationId: ctx.organizationId,
                userId: ctx.userId,
                documentId
            });
            if (!verified) {
                return res.status(403).json({
                    success: false,
                    code: "MFA_REQUIRED",
                    message: `MFA verification is required to access ${eff.policy.display_name || doc.classification_key} documents.`,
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
        }

        const breadcrumbs = doc.folder_id ? await getFolderBreadcrumbs(doc.folder_id) : [];
        const legalHold = await isDocumentUnderLegalHold({ organizationId: ctx.organizationId, documentId });
        return res.status(200).json({
            success: true,
            document: { ...doc, is_under_legal_hold: legalHold.held, legal_holds: legalHold.holds },
            breadcrumbs,
            permissions: eff.permissions,
            policy: eff.policy
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateDocumentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            documentId
        });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.edit) {
            return res.status(403).json({ success: false, message: "You do not have edit permission for this document." });
        }

        if (req.body.title !== undefined && !String(req.body.title).trim()) {
            return res.status(400).json({ success: false, message: "Document title cannot be empty." });
        }
        if (req.body.priority !== undefined && !["low", "medium", "high", "urgent"].includes(req.body.priority)) {
            return res.status(400).json({ success: false, message: "Invalid priority value." });
        }
        if (req.body.classificationKey !== undefined && req.body.classificationKey !== doc.classification_key) {
            if (!eff.isOwner && !ctx.isPrivileged && !eff.permissions.manage_permissions) {
                return res.status(403).json({
                    success: false,
                    message: "Only the document owner, ACL managers, or admins can change classification."
                });
            }
            const validClasses = await listClassifications(ctx);
            if (!validClasses.some((c) => c.level_key === req.body.classificationKey)) {
                return res.status(400).json({ success: false, message: "Invalid classification key." });
            }
        }

        await updateDocumentMetadata({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            documentId,
            title: req.body.title,
            description: req.body.description,
            classificationKey: req.body.classificationKey,
            priority: req.body.priority,
            labels: req.body.labels !== undefined ? parseLabelsInput(req.body.labels) : undefined,
            customMetadata: req.body.customMetadata !== undefined ? parseMetadataInput(req.body.customMetadata) : undefined
        });

        const updated = await getDocumentById({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            documentId
        });
        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "metadata_edited",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: {
                classificationKey: req.body.classificationKey || updated?.classification_key || doc.classification_key,
                priority: req.body.priority || updated?.priority || doc.priority,
                titleChanged: req.body.title !== undefined && req.body.title !== doc.title
            }
        });
        return res.status(200).json({ success: true, document: updated });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.moveDocumentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const targetSpaceId = Number(req.body.targetSpaceId);
        const targetFolderId = req.body.targetFolderId ? Number(req.body.targetFolderId) : null;

        const doc = await getDocumentById({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            documentId
        });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.edit) {
            return res.status(403).json({ success: false, message: "Edit permission is required to move this document." });
        }

        const resolvedTargetSpaceId = targetSpaceId || doc.space_id;
        const [srcAccess, dstAccess] = await Promise.all([
            canUserAccessSpace({ ...ctx, spaceId: doc.space_id }),
            canUserAccessSpace({ ...ctx, spaceId: resolvedTargetSpaceId })
        ]);
        if (!srcAccess.allowed || !dstAccess.allowed) {
            return res.status(403).json({ success: false, message: "Access denied to move document." });
        }

        if (targetFolderId) {
            const [fRows] = await db.execute(
                `SELECT id FROM doc_folders WHERE id = ? AND space_id = ? AND organization_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
                [targetFolderId, resolvedTargetSpaceId, ctx.organizationId, ctx.companyId]
            );
            if (fRows.length === 0) {
                return res.status(400).json({ success: false, message: "Target folder not found in destination space." });
            }
        }

        await moveDocumentToFolder({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            documentId,
            targetSpaceId: resolvedTargetSpaceId,
            targetFolderId
        });

        return res.status(200).json({ success: true, message: "Document moved." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.archiveDocumentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const archived = req.body?.archived !== false;
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.edit) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        await archiveDocument({ ...ctx, documentId, archived });
        return res.status(200).json({ success: true, message: archived ? "Document archived." : "Document unarchived." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.trashDocumentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.delete) {
            return res.status(403).json({ success: false, message: "Delete permission is required." });
        }

        const holdCheck = await isDocumentUnderLegalHold({ organizationId: ctx.organizationId, documentId });
        if (holdCheck.held) {
            return res.status(423).json({
                success: false,
                code: "LEGAL_HOLD_ACTIVE",
                message: `Cannot delete document while active Legal Hold (${holdCheck.holds[0]?.matter_name || "Hold"}) is applied.`
            });
        }

        await softDeleteDocument({ ...ctx, documentId });
        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "deleted",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { softDelete: true }
        });
        return res.status(200).json({ success: true, message: "Document moved to trash." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.restoreDocumentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });
        if (!eff.permissions.restore) {
            return res.status(403).json({ success: false, message: "Restore permission is required." });
        }

        await restoreDocument({ ...ctx, documentId });
        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "restored",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId
        });
        return res.status(200).json({ success: true, message: "Document restored." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.purgeDocumentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const doc = await getDocumentById({ ...ctx, documentId });
        if (!doc) return res.status(404).json({ success: false, message: "Document not found." });

        if (!ctx.isPrivileged && Number(doc.owner_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Only owners or admins can permanently purge documents." });
        }

        const holdCheck = await isDocumentUnderLegalHold({ organizationId: ctx.organizationId, documentId });
        if (holdCheck.held) {
            return res.status(423).json({
                success: false,
                code: "LEGAL_HOLD_ACTIVE",
                message: `Cannot purge document while active Legal Hold (${holdCheck.holds[0]?.matter_name || "Hold"}) is applied.`
            });
        }

        await permanentlyPurgeDocument({ ...ctx, documentId });
        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "purged",
            outcome: "success",
            ipAddress: req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
            deviceId: ctx.deviceId,
            metadata: { classificationKey: doc.classification_key }
        });
        return res.status(200).json({ success: true, message: "Document permanently destroyed from private vault." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.searchDocumentsHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documents = await searchAllAccessibleDocuments({
            ...ctx,
            query: req.query.q || "",
            spaceType: req.query.spaceType || "",
            classificationKey: req.query.classification || "",
            priority: req.query.priority || "",
            label: req.query.label || "",
            mimeGroup: req.query.mimeGroup || "",
            viewMode: req.query.viewMode || "active",
            dateFrom: req.query.dateFrom || "",
            dateTo: req.query.dateTo || ""
        });
        return res.status(200).json({ success: true, documents });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

/**
 * Authenticated, cache-blocked content stream (zero public URLs).
 * Restricted downloads are strictly blocked at API level.
 */
exports.streamDocumentContentHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const documentId = Number(req.params.id);
        const mode = req.query.mode === "download" ? "download" : "preview";

        const [rows] = await db.execute(
            `SELECT d.*, v.storage_key, v.original_filename, v.mime_type, v.extension, v.scan_status, v.is_preview_supported
             FROM documents d
             JOIN document_versions v ON v.id = d.current_version_id
             WHERE d.id = ? AND d.organization_id = ? AND d.company_id = ? AND d.deleted_at IS NULL
             LIMIT 1`,
            [documentId, ctx.organizationId, ctx.companyId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Document not found." });
        }
        const doc = rows[0];

        const ipAddress = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || req.socket?.remoteAddress || "";
        const eff = await resolveEffectiveDocumentPermissions({ ...ctx, document: doc });

        const shareToken = String(req.headers["x-share-token"] || req.query.shareToken || "").trim();
        let validShareLink = null;
        if (shareToken) {
            const [sRows] = await db.execute(
                `SELECT * FROM doc_share_links WHERE token_hash = ? AND document_id = ? AND organization_id = ? LIMIT 1`,
                [hashToken(shareToken), documentId, ctx.organizationId]
            );
            const l = sRows[0];
            if (
                l &&
                !l.revoked_at &&
                (!l.expires_at || new Date(l.expires_at) >= new Date()) &&
                (!l.max_views || Number(l.view_count) <= Number(l.max_views)) &&
                (!l.recipient_email || ctx.isPrivileged || (ctx.email && l.recipient_email.toLowerCase() === ctx.email.toLowerCase()))
            ) {
                validShareLink = l;
            }
        }

        if (!eff.permissions.view && !validShareLink) {
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId,
                docCode: doc.doc_code,
                action: "view_denied",
                outcome: "denied",
                ipAddress,
                deviceId: ctx.deviceId,
                metadata: { reason: "permission_denied", mode }
            });
            return res.status(403).json({ success: false, message: "Access denied to document content." });
        }

        const needsMfa =
            eff.mfaRequiredForView ||
            (mode === "download" && eff.mfaRequiredForDownload) ||
            (validShareLink && !!validShareLink.require_otp_mfa && !ctx.isPrivileged);
        if (needsMfa) {
            const verified = await hasVerifiedMfaForDocument({
                organizationId: ctx.organizationId,
                userId: ctx.userId,
                documentId
            });
            if (!verified) {
                await recordDocAuditEvent({
                    organizationId: ctx.organizationId,
                    companyId: ctx.companyId,
                    actorUserId: ctx.userId,
                    actorName: ctx.userName,
                    documentId,
                    docCode: doc.doc_code,
                    action: mode === "download" ? "download_denied" : "view_denied",
                    outcome: "denied",
                    ipAddress,
                    deviceId: ctx.deviceId,
                    metadata: { reason: "mfa_required", mode }
                });
                return res.status(403).json({
                    success: false,
                    code: "MFA_REQUIRED",
                    message: "MFA verification required before accessing this document."
                });
            }
        }

        const canDownloadViaShare = validShareLink && !!validShareLink.allow_download && !eff.policy.force_rendered_preview_only;
        if (mode === "download" && !eff.permissions.download_original && !canDownloadViaShare) {
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId,
                docCode: doc.doc_code,
                action: "download_denied",
                outcome: "denied",
                ipAddress,
                deviceId: ctx.deviceId,
                metadata: { reason: "permission_denied" }
            });
            return res.status(403).json({
                success: false,
                code: "DOWNLOAD_FORBIDDEN",
                message: "You do not have download permission for this document."
            });
        }

        const dlpResult = await evaluateDlpForAction({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            userId: ctx.userId,
            userName: ctx.userName,
            document: doc,
            actionType: mode === "download" ? "download" : "view",
            ipAddress,
            deviceId: ctx.deviceId,
            requireManagedDeviceByTier: eff.policy?.require_managed_device,
            io: req.app?.get("io")
        });
        if (!dlpResult.allowed) {
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId,
                docCode: doc.doc_code,
                action: mode === "download" ? "download_denied" : "view_denied",
                outcome: "blocked",
                ipAddress,
                deviceId: ctx.deviceId,
                deviceTrustStatus: dlpResult.deviceTrustStatus,
                metadata: { code: dlpResult.code, reason: dlpResult.reason }
            });
            return res.status(403).json({
                success: false,
                code: dlpResult.code || "DLP_BLOCKED",
                message: dlpResult.reason || "Blocked by Enterprise Data Loss Prevention policy."
            });
        }

        if (mode === "preview" && !doc.is_preview_supported) {
            return res.status(415).json({
                success: false,
                code: "PREVIEW_UNSUPPORTED",
                message: "Preview is not supported for this format."
            });
        }

        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("X-Content-Type-Options", "nosniff");
        const disposition = mode === "download" ? "attachment" : "inline";
        const safeName = encodeURIComponent(doc.original_filename || doc.title);
        res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${safeName}`);

        if (mode === "download") {
            await recordDocAuditEvent({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                actorUserId: ctx.userId,
                actorName: ctx.userName,
                documentId,
                docCode: doc.doc_code,
                action: "download_attempt",
                outcome: "success",
                ipAddress,
                deviceId: ctx.deviceId,
                deviceTrustStatus: dlpResult.deviceTrustStatus,
                metadata: { extension: doc.extension }
            });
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
                ipAddress,
                forceActive: !!eff.policy.require_watermark
            });

            const dl = await prepareWatermarkedDownload({
                storageKey: doc.storage_key,
                extension: doc.extension,
                mimeType: doc.mime_type,
                watermarkSpec
            });

            await createAuditLog(
                ctx.userId,
                ctx.userName,
                ctx.deviceId,
                "documents",
                "DOWNLOAD_COMPLETED",
                null,
                { documentId: doc.id, docCode: doc.doc_code, watermarked: dl.isWatermarked },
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
                action: "download_completed",
                outcome: "success",
                ipAddress,
                deviceId: ctx.deviceId,
                deviceTrustStatus: dlpResult.deviceTrustStatus,
                metadata: { watermarked: dl.isWatermarked, extension: doc.extension }
            });

            res.setHeader("Content-Type", dl.contentType || doc.mime_type || "application/octet-stream");
            if (dl.buffer) {
                return res.status(200).send(dl.buffer);
            }
            dl.stream.on("error", (streamErr) => {
                console.error("Vault stream error:", streamErr.message);
                if (!res.headersSent) {
                    res.status(500).json({ success: false, message: "Failed to stream document." });
                }
            });
            return dl.stream.pipe(res);
        }

        await recordDocAuditEvent({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorName: ctx.userName,
            documentId,
            docCode: doc.doc_code,
            action: "view_granted",
            outcome: "success",
            ipAddress,
            deviceId: ctx.deviceId,
            deviceTrustStatus: dlpResult.deviceTrustStatus,
            metadata: { mode }
        });

        const [userRows] = await db.execute(
            `SELECT id, name, username, email, employee_code FROM users WHERE id = ? LIMIT 1`,
            [ctx.userId]
        );
        const [compRows] = await db.execute(`SELECT name FROM companies WHERE id = ? LIMIT 1`, [ctx.companyId]);
        const wmPolicy = await getWatermarkPolicy(ctx);
        const previewWatermarkSpec = buildWatermarkRenderSpec({
            policy: wmPolicy,
            viewer: userRows[0] || { id: ctx.userId, name: ctx.userName },
            companyName: compRows[0]?.name || "Interlink",
            docCode: doc.doc_code,
            ipAddress,
            forceActive: !!eff.policy.require_watermark
        });

        if (previewWatermarkSpec.active || eff.policy.force_rendered_preview_only) {
            const dl = await prepareWatermarkedDownload({
                storageKey: doc.storage_key,
                extension: doc.extension,
                mimeType: doc.mime_type,
                watermarkSpec: previewWatermarkSpec
            });
            res.setHeader("Content-Type", dl.contentType || doc.mime_type || "application/octet-stream");
            if (dl.buffer) {
                return res.status(200).send(dl.buffer);
            }
            dl.stream.on("error", (streamErr) => {
                console.error("Vault stream error:", streamErr.message);
                if (!res.headersSent) {
                    res.status(500).json({ success: false, message: "Failed to stream document." });
                }
            });
            return dl.stream.pipe(res);
        }

        const stream = await openVaultReadStream(doc.storage_key);
        res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
        stream.on("error", (streamErr) => {
            console.error("Vault stream error:", streamErr.message);
            if (!res.headersSent) {
                res.status(500).json({ success: false, message: "Failed to stream document." });
            }
        });
        stream.pipe(res);
    } catch (err) {
        console.error("streamDocumentContentHandler error:", err);
        return res.status(500).json({ success: false, message: "Content stream error." });
    }
};

exports.getSharedWithMeHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const [userRows] = await db.execute(`SELECT user_type_id, department_id FROM users WHERE id = ? LIMIT 1`, [ctx.userId]);
        const userTypeId = userRows[0]?.user_type_id || 0;
        const primaryDeptId = userRows[0]?.department_id || 0;

        const [rows] = await db.execute(
            `SELECT DISTINCT d.*,
                    v.version_number, v.original_filename, v.mime_type, v.extension,
                    v.size_bytes, v.is_preview_supported, v.scan_status,
                    u.name AS owner_name, s.name AS space_name, s.space_type,
                    cp.display_name AS classification_label, cp.badge_color AS classification_color
             FROM document_permissions dp
             JOIN documents d ON dp.resource_type = 'document' AND dp.resource_id = d.id
             JOIN doc_spaces s ON s.id = d.space_id
             LEFT JOIN document_versions v ON v.id = d.current_version_id
             LEFT JOIN users u ON u.id = d.owner_id
             LEFT JOIN doc_classification_policies cp
                    ON cp.organization_id = d.organization_id AND cp.company_id = d.company_id AND cp.level_key = d.classification_key
             WHERE dp.organization_id = ? AND dp.company_id = ?
               AND dp.revoked_at IS NULL
               AND (dp.expires_at IS NULL OR dp.expires_at > NOW())
               AND dp.can_view = 1
               AND d.deleted_at IS NULL AND d.is_archived = 0
               AND d.owner_id != ?
               AND (
                   (dp.principal_type = 'user' AND dp.principal_id = ?)
                   OR (dp.principal_type = 'user_type' AND dp.principal_id = ?)
                   OR (dp.principal_type = 'department' AND (dp.principal_id = ? OR EXISTS (SELECT 1 FROM user_departments ud WHERE ud.user_id = ? AND ud.department_id = dp.principal_id)))
                   OR (dp.principal_type = 'team' AND EXISTS (SELECT 1 FROM doc_team_members tm WHERE tm.user_id = ? AND tm.team_id = dp.principal_id))
                   OR (dp.principal_type = 'project' AND EXISTS (SELECT 1 FROM project_members pm WHERE pm.user_id = ? AND pm.project_id = dp.principal_id))
               )
             ORDER BY d.updated_at DESC
             LIMIT 200`,
            [ctx.organizationId, ctx.companyId, ctx.userId, ctx.userId, userTypeId, primaryDeptId, ctx.userId, ctx.userId, ctx.userId]
        );

        const formatted = rows.map((r) => ({
            ...r,
            labels: (() => {
                try {
                    return typeof r.labels_json === "string" ? JSON.parse(r.labels_json) : r.labels_json || [];
                } catch {
                    return [];
                }
            })(),
            is_preview_supported: !!r.is_preview_supported,
            is_archived: !!r.is_archived
        }));

        return res.status(200).json({ success: true, documents: formatted });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getStoragePoliciesHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const policies = await listStoragePolicies(ctx);
        return res.status(200).json({ success: true, policies });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.upsertStoragePolicyHandler = async (req, res) => {
    try {
        const ctx = await getCtx(req);
        const {
            scopeType,
            scopeId,
            maxStorageBytes,
            maxFileSizeBytes,
            allowedExtensions,
            blockedExtensions,
            unsupportedHandlingMode
        } = req.body;

        if (!["tenant", "company", "department", "user"].includes(scopeType)) {
            return res.status(400).json({ success: false, message: "Invalid policy scopeType." });
        }

        await upsertStoragePolicy({
            organizationId: ctx.organizationId,
            companyId: scopeType === "tenant" ? 0 : ctx.companyId,
            scopeType,
            scopeId: Number(scopeId || (scopeType === "tenant" ? ctx.organizationId : scopeType === "company" ? ctx.companyId : 0)),
            maxStorageBytes: Number(maxStorageBytes || 10 * 1024 * 1024 * 1024),
            maxFileSizeBytes: Number(maxFileSizeBytes || 50 * 1024 * 1024),
            allowedExtensions: Array.isArray(allowedExtensions) ? allowedExtensions : [],
            blockedExtensions: Array.isArray(blockedExtensions) ? blockedExtensions : [],
            unsupportedHandlingMode: unsupportedHandlingMode || "store_no_preview",
            updatedBy: ctx.userId
        });

        return res.status(200).json({ success: true, message: "Storage & file policy updated." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
