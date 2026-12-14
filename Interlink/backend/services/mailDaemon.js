const db = require("../config/db.js");
const { syncConnection } = require("./mailSyncService.js");
const { logMailActivity } = require("../models/mailModel.js");

let lastMailSweepAt = 0;
let lastRetentionSweepAt = 0;
const MAIL_SWEEP_INTERVAL_MS = 60 * 1000;
const RETENTION_SWEEP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Periodic sweep for due mailbox syncs and body-cache retention cleanup.
 * Invoked safely from reminderDaemon tick.
 */
const runMailSyncAndRetentionSweep = async (io = null, force = false) => {
    const nowMs = Date.now();
    if (!force && nowMs - lastMailSweepAt < MAIL_SWEEP_INTERVAL_MS) {
        return;
    }
    lastMailSweepAt = nowMs;

    try {
        // 1. Poll due connected mailboxes
        const [dueConns] = await db.execute(`
            SELECT id FROM mail_connections
            WHERE deleted_at IS NULL
              AND status IN ('CONNECTED', 'RATE_LIMITED', 'ERROR')
              AND (next_sync_at IS NULL OR next_sync_at <= NOW())
              AND (backoff_until IS NULL OR backoff_until <= NOW())
            ORDER BY COALESCE(last_sync_at, '1970-01-01') ASC
            LIMIT 5
        `);

        for (const c of dueConns) {
            await syncConnection(c.id, { io, manual: false }).catch(() => {});
        }

        // 2. Hourly retention purge for cached bodies past retention_expires_at
        if (force || nowMs - lastRetentionSweepAt >= RETENTION_SWEEP_INTERVAL_MS) {
            lastRetentionSweepAt = nowMs;
            const [purged] = await db.execute(`
                UPDATE mail_messages
                SET body_html_sanitized = NULL,
                    body_text = NULL,
                    snippet = NULL,
                    is_indexed = 0
                WHERE is_indexed = 1
                  AND retention_expires_at IS NOT NULL
                  AND retention_expires_at <= NOW()
            `);
            if (purged.affectedRows > 0) {
                await logMailActivity({
                    eventCategory: "POLICY",
                    severity: "INFO",
                    eventCode: "BODY_CACHE_RETENTION_PURGE",
                    summary: `Purged cached message body content for ${purged.affectedRows} message(s) past retention window.`
                });
            }
        }
    } catch (err) {
        if (err.code === "ER_NO_SUCH_TABLE") return;
        console.warn("[MailDaemon] Sweep warning:", err.message);
    }
};

module.exports = {
    runMailSyncAndRetentionSweep
};
