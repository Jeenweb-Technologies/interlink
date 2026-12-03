const crypto = require("crypto");
const db = require("../config/db.js");
const { canUserAccessSpace, ensureDefaultClassifications } = require("../models/documentModel.js");

const GRANULAR_PERMISSIONS = [
    "view",
    "download_original",
    "print",
    "copy_text",
    "edit",
    "comment",
    "share_internal",
    "share_external",
    "upload_version",
    "delete",
    "restore",
    "manage_permissions",
    "approve"
];

const permCol = (key) => `can_${key}`;

const buildEmptyPermissions = () => {
    const out = {};
    for (const k of GRANULAR_PERMISSIONS) out[k] = false;
    return out;
};

const getUserPrincipalContext = async (userId) => {
    const [userRows] = await db.execute(
        `SELECT id, user_type_id, department_id, email, name FROM users WHERE id = ? LIMIT 1`,
        [userId]
    );
    const user = userRows[0] || {};
    const [deptRows] = await db.execute(
        `SELECT department_id FROM user_departments WHERE user_id = ?`,
        [userId]
    );
    const [teamRows] = await db.execute(
        `SELECT team_id FROM doc_team_members WHERE user_id = ?`,
        [userId]
    );
    const [projRows] = await db.execute(
        `SELECT project_id FROM project_members WHERE user_id = ?`,
        [userId]
    );

    const departmentIds = new Set(deptRows.map((r) => Number(r.department_id)));
    if (user.department_id) departmentIds.add(Number(user.department_id));

    return {
        userId: Number(userId),
        userTypeId: user.user_type_id ? Number(user.user_type_id) : null,
        email: user.email || "",
        name: user.name || "",
        departmentIds: Array.from(departmentIds),
        teamIds: teamRows.map((r) => Number(r.team_id)),
        projectIds: projRows.map((r) => Number(r.project_id))
    };
};

const getClassificationPolicy = async ({ organizationId, companyId, classificationKey }) => {
    await ensureDefaultClassifications(organizationId, companyId);
    const [rows] = await db.execute(
        `SELECT * FROM doc_classification_policies
         WHERE organization_id = ? AND company_id = ? AND level_key = ?
         LIMIT 1`,
        [organizationId, companyId, classificationKey || "internal"]
    );
    return (
        rows[0] || {
            level_key: classificationKey || "internal",
            display_name: "Internal",
            require_watermark: 0,
            allow_download_default: 1,
            allow_print_default: 1,
            allow_copy_default: 1,
            allow_external_share: 0,
            require_mfa_view: 0,
            require_mfa_download: 0,
            require_managed_device: 0,
            force_rendered_preview_only: 0,
            session_ttl_seconds: 900
        }
    );
};

/**
 * Fetch active, non-revoked, non-expired grants matching user's principals
 * for the document and any ancestor folders.
 */
const getMatchingPermissionRows = async ({ organizationId, companyId, document, principalCtx }) => {
    let folderIds = [];
    if (document.folder_id) {
        const [fRows] = await db.execute(`SELECT materialized_path FROM doc_folders WHERE id = ? LIMIT 1`, [
            document.folder_id
        ]);
        if (fRows[0]?.materialized_path) {
            folderIds = fRows[0].materialized_path
                .split("/")
                .map((x) => Number(x))
                .filter((n) => n > 0);
        }
        if (!folderIds.includes(Number(document.folder_id))) {
            folderIds.push(Number(document.folder_id));
        }
    }

    const resourceClauses = ["(resource_type = 'document' AND resource_id = ?)"];
    const params = [organizationId, companyId, document.id];
    if (folderIds.length > 0) {
        resourceClauses.push(`(resource_type = 'folder' AND resource_id IN (${folderIds.map(() => "?").join(",")}))`);
        params.push(...folderIds);
    }

    const principalClauses = ["(principal_type = 'user' AND principal_id = ?)"];
    params.push(principalCtx.userId);

    if (principalCtx.userTypeId) {
        principalClauses.push("(principal_type = 'user_type' AND principal_id = ?)");
        params.push(principalCtx.userTypeId);
    }
    if (principalCtx.departmentIds.length > 0) {
        principalClauses.push(
            `(principal_type = 'department' AND principal_id IN (${principalCtx.departmentIds.map(() => "?").join(",")}))`
        );
        params.push(...principalCtx.departmentIds);
    }
    if (principalCtx.teamIds.length > 0) {
        principalClauses.push(
            `(principal_type = 'team' AND principal_id IN (${principalCtx.teamIds.map(() => "?").join(",")}))`
        );
        params.push(...principalCtx.teamIds);
    }
    if (principalCtx.projectIds.length > 0) {
        principalClauses.push(
            `(principal_type = 'project' AND principal_id IN (${principalCtx.projectIds.map(() => "?").join(",")}))`
        );
        params.push(...principalCtx.projectIds);
    }

    const [rows] = await db.execute(
        `SELECT * FROM document_permissions
         WHERE organization_id = ? AND company_id = ?
           AND (${resourceClauses.join(" OR ")})
           AND (${principalClauses.join(" OR ")})
           AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > NOW())`,
        params
    );
    return rows;
};

/**
 * Resolve effective 13-action permissions for (user, document),
 * intersected with tenant classification policy guardrails.
 */
const resolveEffectiveDocumentPermissions = async ({
    organizationId,
    companyId,
    userId,
    isPrivileged = false,
    document
}) => {
    const policy = await getClassificationPolicy({
        organizationId,
        companyId,
        classificationKey: document.classification_key
    });

    const effective = buildEmptyPermissions();
    const isOwner = Number(document.owner_id) === Number(userId);
    const isRestrictedTier = ["confidential", "highly_confidential", "restricted"].includes(
        String(document.classification_key || "").toLowerCase()
    );

    let grantSource = "none";

    if (isPrivileged || isOwner) {
        for (const k of GRANULAR_PERMISSIONS) effective[k] = true;
        grantSource = isPrivileged ? "admin" : "owner";
    } else {
        const principalCtx = await getUserPrincipalContext(userId);
        const explicitRows = await getMatchingPermissionRows({
            organizationId,
            companyId,
            document,
            principalCtx
        });

        if (explicitRows.length > 0) {
            grantSource = "acl";
            for (const row of explicitRows) {
                for (const k of GRANULAR_PERMISSIONS) {
                    if (row[permCol(k)] === 1) effective[k] = true;
                }
            }
        } else if (!isRestrictedTier) {
            // Non-restricted tiers (Public / Internal) inherit baseline read/collaborate from Space membership
            const spaceAccess = await canUserAccessSpace({
                organizationId,
                companyId,
                spaceId: document.space_id,
                userId,
                isPrivileged: false
            });
            if (spaceAccess.allowed) {
                grantSource = "space";
                effective.view = true;
                effective.comment = true;
                effective.edit = true;
                effective.upload_version = true;
                effective.share_internal = true;
                effective.download_original = !!policy.allow_download_default;
                effective.print = !!policy.allow_print_default;
                effective.copy_text = !!policy.allow_copy_default;
            }
        }
    }

    // Apply Classification Policy Guardrails (cannot be bypassed by space defaults;
    // restricted tiers enforce rendered preview & block external share unless policy allows)
    if (!policy.allow_external_share) {
        effective.share_external = false;
    }
    if (policy.force_rendered_preview_only && !isPrivileged) {
        effective.download_original = false;
        effective.print = false;
        effective.copy_text = false;
    } else if (!isPrivileged && !isOwner && grantSource !== "acl") {
        if (!policy.allow_download_default) effective.download_original = false;
        if (!policy.allow_print_default) effective.print = false;
        if (!policy.allow_copy_default) effective.copy_text = false;
    }

    return {
        permissions: effective,
        policy,
        grantSource,
        isOwner,
        mfaRequiredForView: !!policy.require_mfa_view && !isPrivileged,
        mfaRequiredForDownload: !!policy.require_mfa_download && !isPrivileged
    };
};

/**
 * Check whether user has a recently verified MFA challenge for this document.
 */
const hasVerifiedMfaForDocument = async ({ organizationId, userId, documentId }) => {
    const [rows] = await db.execute(
        `SELECT id FROM doc_mfa_challenges
         WHERE organization_id = ? AND user_id = ? AND document_id = ?
           AND verified_at IS NOT NULL
           AND verified_at >= DATE_SUB(NOW(), INTERVAL 30 MINUTE)
         ORDER BY verified_at DESC LIMIT 1`,
        [organizationId, userId, documentId]
    );
    return rows.length > 0;
};

/**
 * Immediately revoke active viewer sessions and notify affected clients over Socket.IO.
 */
const invalidateDocumentSessions = async ({ organizationId, documentId, userId = null, io = null, reason = "permission_revoked" }) => {
    const where = ["organization_id = ?", "document_id = ?", "revoked_at IS NULL"];
    const params = [organizationId, documentId];
    if (userId) {
        where.push("user_id = ?");
        params.push(userId);
    }

    const [activeSessions] = await db.execute(
        `SELECT DISTINCT user_id FROM doc_viewer_sessions WHERE ${where.join(" AND ")}`,
        params
    );

    await db.execute(`UPDATE doc_viewer_sessions SET revoked_at = NOW() WHERE ${where.join(" AND ")}`, params);

    if (io) {
        const targets = new Set(activeSessions.map((s) => Number(s.user_id)));
        if (userId) targets.add(Number(userId));
        for (const uid of targets) {
            io.to(`user_${uid}`).emit("doc_access_revoked", {
                documentId: Number(documentId),
                reason,
                revokedAt: new Date().toISOString()
            });
        }
    }
};

const hashToken = (token) => crypto.createHash("sha256").update(String(token || "")).digest("hex");

module.exports = {
    GRANULAR_PERMISSIONS,
    getClassificationPolicy,
    resolveEffectiveDocumentPermissions,
    hasVerifiedMfaForDocument,
    invalidateDocumentSessions,
    hashToken
};
