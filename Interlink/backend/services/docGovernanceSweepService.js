const db = require("../config/db.js");
const { notifyUser } = require("../models/notificationModel.js");
const { sendReminderEmail } = require("../services/emailService.js");
const { archiveDocument, permanentlyPurgeDocument } = require("../models/documentModel.js");
const { isDocumentUnderLegalHold } = require("../models/docLifecycleModel.js");

let lastSweepAt = 0;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

const parseJsonSafe = (val, fallback = []) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== "string") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

/**
 * Periodic retention, expiry reminder, archival, and legal-hold-safe purge sweep.
 */
const runDocumentGovernanceSweep = async (io = null, force = false) => {
    const now = Date.now();
    if (!force && now - lastSweepAt < SWEEP_INTERVAL_MS) return;
    lastSweepAt = now;

    try {
        // 1. Expiry Reminders for active documents with expires_at
        const [expiringDocs] = await db.execute(
            `SELECT d.id, d.organization_id, d.company_id, d.doc_code, d.title, d.owner_id,
                    d.expires_at, d.expiry_reminded_days_json,
                    rp.expiry_reminder_days_json,
                    u.name AS owner_name, u.email AS owner_email
             FROM documents d
             LEFT JOIN doc_retention_policies rp ON rp.id = d.retention_policy_id
             LEFT JOIN users u ON u.id = d.owner_id
             WHERE d.deleted_at IS NULL
               AND d.expires_at IS NOT NULL
               AND d.expires_at > NOW()
               AND d.expires_at <= DATE_ADD(NOW(), INTERVAL 30 DAY)
             LIMIT 100`
        );

        for (const doc of expiringDocs) {
            const daysRemaining = Math.max(0, Math.ceil((new Date(doc.expires_at).getTime() - now) / (86400 * 1000)));
            const thresholds = parseJsonSafe(doc.expiry_reminder_days_json, [30, 7, 1])
                .map(Number)
                .filter((n) => Number.isFinite(n))
                .sort((a, b) => a - b);
            const alreadySent = new Set(parseJsonSafe(doc.expiry_reminded_days_json, []).map(Number));

            const matchedThreshold = thresholds.find((t) => daysRemaining <= t && !alreadySent.has(t));
            if (matchedThreshold !== undefined) {
                for (const t of thresholds) {
                    if (t >= daysRemaining) alreadySent.add(t);
                }
                await db.execute(`UPDATE documents SET expiry_reminded_days_json = ? WHERE id = ?`, [
                    JSON.stringify(Array.from(alreadySent)),
                    doc.id
                ]);

                await notifyUser({
                    io,
                    organization_id: doc.organization_id,
                    company_id: doc.company_id,
                    user_id: doc.owner_id,
                    type: "doc_expiry_reminder",
                    title: `Document Expiring Soon: ${doc.title}`,
                    message: `${doc.doc_code} expires in ${daysRemaining} day(s) (${new Date(doc.expires_at).toLocaleDateString()}).`,
                    source_type: "document",
                    source_id: doc.id,
                    deep_link: `/documents/${doc.id}`
                }).catch(() => {});

                if (doc.owner_email) {
                    sendReminderEmail({
                        to: doc.owner_email,
                        userName: doc.owner_name || "",
                        title: `Document Expiry Alert: ${doc.title}`,
                        description: `${doc.doc_code} is scheduled to reach retention expiry on ${new Date(doc.expires_at).toLocaleDateString()}.`,
                        deepLinkUrl: `/documents/${doc.id}`,
                        triggerAt: doc.expires_at
                    }).catch(() => {});
                }
            }
        }

        // 2. Execute Post-Retention Actions on Expired Documents (Strictly Skipping Legal Holds)
        const [expiredDocs] = await db.execute(
            `SELECT d.id, d.organization_id, d.company_id, d.doc_code, d.title, d.owner_id, d.is_archived, d.status,
                    COALESCE(rp.post_retention_action, 'archive') AS post_retention_action
             FROM documents d
             LEFT JOIN doc_retention_policies rp ON rp.id = d.retention_policy_id
             WHERE d.deleted_at IS NULL
               AND d.expires_at IS NOT NULL
               AND d.expires_at <= NOW()
             LIMIT 100`
        );

        for (const doc of expiredDocs) {
            const holdCheck = await isDocumentUnderLegalHold({
                organizationId: doc.organization_id,
                documentId: doc.id
            });
            if (holdCheck.held) {
                continue; // Legal hold strictly blocks retention archival or secure deletion
            }

            if (doc.post_retention_action === "archive" && !doc.is_archived) {
                await archiveDocument({
                    organizationId: doc.organization_id,
                    companyId: doc.company_id,
                    documentId: doc.id,
                    userId: doc.owner_id,
                    archived: true
                });
            } else if (doc.post_retention_action === "require_review" && doc.status === "active") {
                await db.execute(`UPDATE documents SET status = 'pending_approval' WHERE id = ?`, [doc.id]);
                await notifyUser({
                    io,
                    organization_id: doc.organization_id,
                    company_id: doc.company_id,
                    user_id: doc.owner_id,
                    type: "doc_retention_review",
                    title: `Retention Review Required: ${doc.title}`,
                    message: `${doc.doc_code} has reached its retention expiry and requires review.`,
                    source_type: "document",
                    source_id: doc.id,
                    deep_link: `/documents/${doc.id}`
                }).catch(() => {});
            } else if (doc.post_retention_action === "secure_delete") {
                await permanentlyPurgeDocument({
                    organizationId: doc.organization_id,
                    companyId: doc.company_id,
                    documentId: doc.id
                });
            }
        }
    } catch (err) {
        if (err.code !== "ER_NO_SUCH_TABLE") {
            console.warn("[DocGovernanceSweep] Warning:", err.message);
        }
    }
};

module.exports = {
    runDocumentGovernanceSweep
};
