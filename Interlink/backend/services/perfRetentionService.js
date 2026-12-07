const db = require("../config/db.js");
const { notifyUser } = require("../models/notificationModel.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { getIO } = require("../socket.js");

const sendPerfNotification = async ({
    organizationId = 1,
    companyId = 1,
    userId,
    type = "performance_update",
    title,
    message,
    sourceType = "performance",
    sourceId = null,
    deepLink = "/performance"
}) => {
    if (!userId || !title) return null;
    const io = getIO();
    return notifyUser({
        io,
        organization_id: organizationId,
        company_id: companyId,
        user_id: userId,
        type,
        title,
        message,
        source_type: sourceType,
        source_id: sourceId,
        deep_link: deepLink
    });
};

/**
 * Execute retention sweep for expired performance reviews, skipping any record under legal_hold.
 */
const runRetentionSweep = async ({ organizationId, companyId, actorUserId = null, actorUsername = "system", deviceId = null }) => {
    const [policyRows] = await db.execute(
        "SELECT * FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
        [organizationId, companyId]
    );
    const policy = policyRows[0];
    if (!policy) {
        return { processed: 0, action: "NONE" };
    }

    const [expired] = await db.execute(
        `SELECT id, cycle_id, employee_id, retained_until
         FROM perf_reviews
         WHERE organization_id = ?
           AND company_id = ?
           AND legal_hold = 0
           AND retained_until IS NOT NULL
           AND retained_until < CURDATE()`,
        [organizationId, companyId]
    );

    let processed = 0;
    const action = policy.post_retention_action || "ARCHIVE_READONLY";

    for (const rev of expired) {
        if (action === "PURGE_SENSITIVE_NOTES") {
            await db.execute(
                `UPDATE perf_reviews
                 SET private_manager_notes = NULL, hr_confidential_notes = NULL
                 WHERE id = ?`,
                [rev.id]
            );
            processed++;
        } else if (action === "ANONYMIZE_COMMENTS") {
            await db.execute(
                `UPDATE perf_reviews
                 SET self_summary = '[Archived per retention policy]',
                     manager_summary = '[Archived per retention policy]',
                     private_manager_notes = NULL,
                     hr_confidential_notes = NULL
                 WHERE id = ?`,
                [rev.id]
            );
            processed++;
        } else {
            // ARCHIVE_READONLY: mark cycle archived if not already
            await db.execute(
                `UPDATE perf_review_cycles SET status = 'ARCHIVED' WHERE id = ? AND status = 'RELEASED'`,
                [rev.cycle_id]
            );
            processed++;
        }
    }

    if (processed > 0) {
        await createAuditLog(
            actorUserId,
            actorUsername,
            deviceId,
            "performance_retention",
            "RETENTION_SWEEP",
            null,
            { action, processedCount: processed },
            null,
            companyId
        );
    }

    return { processed, action };
};

module.exports = {
    sendPerfNotification,
    runRetentionSweep
};
