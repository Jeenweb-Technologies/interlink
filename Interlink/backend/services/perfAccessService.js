const db = require("../config/db.js");
const { safeJsonParse } = require("../models/performanceModel.js");

/**
 * Resolve user's permission map for performance masters.
 */
const getPerformancePermissions = async (req) => {
    const role = String(req.user?.role || "").toLowerCase();
    const isAdmin = ["admin", "super admin", "super_admin", "developer"].includes(role);
    if (isAdmin) {
        return {
            isAdmin: true,
            performance: { read: true, write: true, update: true, delete: true },
            performance_reviews: { read: true, write: true, update: true, delete: true },
            performance_admin: { read: true, write: true, update: true, delete: true },
            performance_reports: { read: true, write: true, update: true, delete: true }
        };
    }

    const [userRows] = await db.execute("SELECT user_type_id FROM users WHERE id = ?", [req.user.id]);
    const userTypeId = userRows[0]?.user_type_id;
    const base = {
        isAdmin: false,
        performance: { read: false, write: false, update: false, delete: false },
        performance_reviews: { read: false, write: false, update: false, delete: false },
        performance_admin: { read: false, write: false, update: false, delete: false },
        performance_reports: { read: false, write: false, update: false, delete: false }
    };

    if (!userTypeId) return base;

    const [permRows] = await db.execute(
        `SELECT master_name, can_read, can_write, can_update, can_delete
         FROM user_type_permissions
         WHERE user_type_id = ?
           AND master_name IN ('performance', 'performance_reviews', 'performance_admin', 'performance_reports')`,
        [userTypeId]
    );

    for (const p of permRows) {
        base[p.master_name] = {
            read: !!p.can_read,
            write: !!p.can_write,
            update: !!p.can_update,
            delete: !!p.can_delete
        };
    }
    return base;
};

/**
 * Get IDs of users who directly report to `managerUserId` or belong to departments headed by `managerUserId`.
 */
const getManagedUserIds = async (managerUserId, organizationId, companyId) => {
    const [rows] = await db.execute(
        `SELECT DISTINCT u.id
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE u.organization_id = ?
           AND (u.company_id = ? OR u.company_id IS NULL)
           AND u.id <> ?
           AND (u.manager_id = ? OR d.head_user_id = ?)`,
        [organizationId, companyId, managerUserId, managerUserId, managerUserId]
    );
    return rows.map((r) => Number(r.id));
};

const isDirectOrDeptManager = async (managerUserId, targetUserId, organizationId, companyId) => {
    if (Number(managerUserId) === Number(targetUserId)) return false;
    const [rows] = await db.execute(
        `SELECT u.id
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE u.id = ?
           AND u.organization_id = ?
           AND (u.company_id = ? OR u.company_id IS NULL)
           AND (u.manager_id = ? OR d.head_user_id = ?)
         LIMIT 1`,
        [targetUserId, organizationId, companyId, managerUserId, managerUserId]
    );
    return rows.length > 0;
};

/**
 * Redact sensitive review fields strictly based on the viewer's relationship and role.
 * - Employees never see private_manager_notes or hr_confidential_notes.
 * - Employees do not see manager_ratings_json, manager_summary, or calibrated_score until released_to_employee = 1.
 * - Managers do not see hr_confidential_notes unless they hold performance_admin / admin role.
 */
const redactReviewForViewer = (reviewRow, viewerContext) => {
    if (!reviewRow) return null;
    const { userId, isHrAdmin, isAssignedManager } = viewerContext;
    const isEmployeeSubject = Number(reviewRow.employee_id) === Number(userId);
    const isReleased = Boolean(reviewRow.released_to_employee);

    const dto = {
        id: reviewRow.id,
        organization_id: reviewRow.organization_id,
        company_id: reviewRow.company_id,
        cycle_id: reviewRow.cycle_id,
        cycle_name: reviewRow.cycle_name || null,
        cycle_type: reviewRow.cycle_type || null,
        cycle_status: reviewRow.cycle_status || null,
        self_review_deadline: reviewRow.self_review_deadline || null,
        manager_review_deadline: reviewRow.manager_review_deadline || null,
        employee_id: reviewRow.employee_id,
        employee_name: reviewRow.employee_name || null,
        employee_designation: reviewRow.employee_designation || null,
        employee_code: reviewRow.employee_code || null,
        manager_id: reviewRow.manager_id,
        manager_name: reviewRow.manager_name || null,
        department_id: reviewRow.department_id,
        department_name: reviewRow.department_name || null,
        status: reviewRow.status,
        self_ratings_json: safeJsonParse(reviewRow.self_ratings_json, {}),
        self_summary: reviewRow.self_summary || "",
        self_submitted_at: reviewRow.self_submitted_at || null,
        released_to_employee: isReleased,
        released_at: reviewRow.released_at || null,
        acknowledged_at: reviewRow.acknowledged_at || null,
        employee_acknowledgement_comment: reviewRow.employee_acknowledgement_comment || "",
        legal_hold: Boolean(reviewRow.legal_hold),
        retained_until: reviewRow.retained_until || null,
        created_at: reviewRow.created_at,
        updated_at: reviewRow.updated_at
    };

    if (isHrAdmin || isAssignedManager || (isEmployeeSubject && isReleased)) {
        dto.manager_ratings_json = safeJsonParse(reviewRow.manager_ratings_json, {});
        dto.manager_summary = reviewRow.manager_summary || "";
        dto.calculated_score = reviewRow.calculated_score !== null ? Number(reviewRow.calculated_score) : null;
        dto.calibrated_score = reviewRow.calibrated_score !== null ? Number(reviewRow.calibrated_score) : null;
        dto.final_rating_label = reviewRow.final_rating_label || null;
    } else {
        dto.manager_ratings_json = null;
        dto.manager_summary = null;
        dto.calculated_score = null;
        dto.calibrated_score = null;
        dto.final_rating_label = null;
    }

    if (isHrAdmin || isAssignedManager) {
        dto.private_manager_notes = reviewRow.private_manager_notes || "";
    }

    if (isHrAdmin) {
        dto.hr_confidential_notes = reviewRow.hr_confidential_notes || "";
    }

    return dto;
};

/**
 * Enforce peer feedback controlled anonymity, disclosure timing, and minimum-response threshold.
 */
const redactPeerFeedbackList = ({
    entries = [],
    viewerUserId,
    isHrAdmin = false,
    isManagerOfSubject = false,
    minAnonymousResponses = 3,
    cycleStatus = "ACTIVE",
    reviewReleased = false
}) => {
    const visibleEntries = [];
    let withheldCount = 0;

    // Count anonymous 360 entries per subject+cycle to enforce minimum response threshold
    const anonCount = entries.filter(
        (e) =>
            e.feedback_type === "PEER_360" &&
            (e.anonymity_mode === "ANONYMOUS_TO_SUBJECT" || e.anonymity_mode === "DOUBLE_BLIND_AGGREGATE")
    ).length;

    for (const entry of entries) {
        const isAuthor = Number(entry.author_user_id) === Number(viewerUserId);
        const isSubject = Number(entry.subject_user_id) === Number(viewerUserId);

        if (entry.visibility_scope === "PRIVATE_TO_AUTHOR" && !isAuthor && !isHrAdmin) {
            continue;
        }
        if (entry.visibility_scope === "MANAGER_ONLY" && isSubject && !isHrAdmin && !isManagerOfSubject) {
            continue;
        }

        // Enforce disclosure timing for subject
        if (isSubject && !isHrAdmin && !isAuthor && entry.feedback_type === "PEER_360") {
            const timing = entry.disclosure_timing || "ON_MANAGER_RELEASE";
            if (timing === "ON_MANAGER_RELEASE" && !reviewReleased && !entry.is_disclosed_to_subject) {
                withheldCount++;
                continue;
            }
            if (timing === "AFTER_CYCLE_LOCK" && !["RELEASED", "ARCHIVED"].includes(cycleStatus) && !entry.is_disclosed_to_subject) {
                withheldCount++;
                continue;
            }
            if (
                (entry.anonymity_mode === "ANONYMOUS_TO_SUBJECT" || entry.anonymity_mode === "DOUBLE_BLIND_AGGREGATE") &&
                anonCount < Number(minAnonymousResponses || 3)
            ) {
                withheldCount++;
                continue;
            }
        }

        const hideAuthor =
            !isHrAdmin &&
            !isAuthor &&
            ((entry.anonymity_mode === "ANONYMOUS_TO_SUBJECT" && isSubject) ||
                entry.anonymity_mode === "DOUBLE_BLIND_AGGREGATE");

        visibleEntries.push({
            id: entry.id,
            request_id: entry.request_id,
            cycle_id: entry.cycle_id,
            cycle_name: entry.cycle_name || null,
            subject_user_id: entry.subject_user_id,
            subject_name: entry.subject_name || null,
            author_user_id: hideAuthor ? null : entry.author_user_id,
            author_name: hideAuthor ? "Anonymous Reviewer" : entry.author_name || "Team Member",
            relationship_type: entry.relationship_type || "PEER",
            feedback_type: entry.feedback_type,
            anonymity_mode: entry.anonymity_mode,
            visibility_scope: entry.visibility_scope,
            ratings_json: safeJsonParse(entry.ratings_json, {}),
            strengths: entry.strengths || "",
            growth_areas: entry.growth_areas || "",
            is_disclosed_to_subject: Boolean(entry.is_disclosed_to_subject),
            is_anonymized: hideAuthor,
            created_at: entry.created_at
        });
    }

    return {
        entries: visibleEntries,
        withheldForPrivacyCount: withheldCount,
        minAnonymousThreshold: Number(minAnonymousResponses || 3)
    };
};

module.exports = {
    getPerformancePermissions,
    getManagedUserIds,
    isDirectOrDeptManager,
    redactReviewForViewer,
    redactPeerFeedbackList
};
