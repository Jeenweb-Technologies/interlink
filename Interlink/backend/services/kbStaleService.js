const db = require("../config/db.js");
const { sendEmail, wrapInterlinkTemplate } = require("./emailService.js");

let lastScanTimestamp = 0;
const SCAN_INTERVAL_MS = 60 * 60 * 1000; // 1 hour throttle when called from reminderDaemon

/**
 * Scan published KB articles for upcoming/overdue review dates or negative feedback spikes,
 * create deduplicated kb_stale_alerts, and emit Socket.IO notifications to article owners.
 */
const runKbStaleContentScan = async (io = null, force = false) => {
    const now = Date.now();
    if (!force && now - lastScanTimestamp < SCAN_INTERVAL_MS) {
        return { scanned: false, skipped: true };
    }
    lastScanTimestamp = now;

    try {
        // 1. Overdue or due-soon review dates
        const [dueArticles] = await db.execute(`
            SELECT
                a.id,
                a.title,
                a.owner_id,
                a.next_review_date,
                u.name AS owner_name,
                u.email AS owner_email,
                DATEDIFF(CURDATE(), a.next_review_date) AS overdue_days
            FROM kb_articles a
            JOIN users u ON u.id = a.owner_id
            WHERE a.deleted_at IS NULL
              AND a.status = 'published'
              AND a.next_review_date IS NOT NULL
              AND a.next_review_date <= DATE_ADD(CURDATE(), INTERVAL 7 DAY)
        `);

        let alertsCreated = 0;

        for (const art of dueArticles) {
            const isOverdue = Number(art.overdue_days) > 0;
            const alertType = isOverdue ? "review_overdue" : "review_due";
            const msg = isOverdue
                ? `Review overdue by ${art.overdue_days} day(s) (due ${new Date(art.next_review_date).toLocaleDateString()})`
                : `Scheduled review due on ${new Date(art.next_review_date).toLocaleDateString()}`;

            // Skip if an open or active snoozed alert already exists for this article & type
            const [existing] = await db.execute(
                `SELECT id, status, snoozed_until
                 FROM kb_stale_alerts
                 WHERE article_id = ?
                   AND alert_type = ?
                   AND (status = 'open' OR (status = 'snoozed' AND snoozed_until > NOW()))
                 LIMIT 1`,
                [art.id, alertType]
            );

            if (existing.length === 0) {
                const [ins] = await db.execute(
                    `INSERT INTO kb_stale_alerts (article_id, owner_id, alert_type, message, status)
                     VALUES (?, ?, ?, ?, 'open')`,
                    [art.id, art.owner_id, alertType, msg]
                );
                alertsCreated += 1;

                if (io) {
                    io.to(`user_${art.owner_id}`).emit("kb_stale_alert", {
                        alertId: ins.insertId,
                        articleId: art.id,
                        title: art.title,
                        alertType,
                        message: msg,
                        deepLinkUrl: `/knowledge/articles/${art.id}`,
                        timestamp: new Date().toISOString()
                    });
                }

                // Optionally send email notification for overdue articles when SMTP is active
                if (isOverdue && art.owner_email) {
                    try {
                        let baseUrl = process.env.FRONTEND_URL || "http://localhost:5173";
                        if (art.organization_id) {
                            const [orgRows] = await db.execute("SELECT slug FROM organizations WHERE id = ? LIMIT 1", [art.organization_id]);
                            if (orgRows[0]?.slug) {
                                const { buildTenantUrl } = require("../utils/tenantSlug.js");
                                baseUrl = buildTenantUrl(orgRows[0].slug);
                            }
                        }
                        const articleUrl = `${baseUrl.replace(/\/+$/, "")}/knowledge/articles/${art.id}`;
                        await sendEmail({
                            to: art.owner_email,
                            subject: `[Knowledge Base] Stale Content Alert: ${art.title}`,
                            text: `Hi ${art.owner_name},\n\nYour Knowledge Base article "${art.title}" is due for review (${msg}).\nReview it here: ${articleUrl}`,
                            html: wrapInterlinkTemplate({
                                title: "Knowledge Base Stale Content Alert",
                                preheader: `${art.title} needs review`,
                                contentHtml: `
                                    <h2 style="margin:0 0 12px 0;color:#ffffff;font-size:20px;">Article Review Required</h2>
                                    <p style="margin:0 0 14px 0;color:#cbd5e1;font-size:14px;line-height:1.6;">
                                        Hi <strong>${art.owner_name}</strong>, your article <strong>${art.title}</strong> has triggered a stale-content alert:
                                    </p>
                                    <div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:14px;margin-bottom:20px;color:#fbbf24;font-size:13px;">
                                        ${msg}
                                    </div>
                                    <a href="${articleUrl}" style="display:inline-block;padding:12px 22px;background:#2878C7;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:13px;">
                                        Review Article
                                    </a>
                                `
                            })
                        });
                    } catch (_) {
                        // Email errors are non-fatal for background stale check
                    }
                }
            }
        }

        // 2. Reactivate expired snoozed alerts
        await db.execute(`
            UPDATE kb_stale_alerts
            SET status = 'open', snoozed_until = NULL
            WHERE status = 'snoozed' AND snoozed_until IS NOT NULL AND snoozed_until <= NOW()
        `);

        return { scanned: true, alertsCreated };
    } catch (err) {
        if (err.code === "ER_NO_SUCH_TABLE") {
            return { scanned: false, skipped: true };
        }
        console.error("[KBStaleService] Scan error:", err.message);
        return { scanned: false, error: err.message };
    }
};

module.exports = {
    runKbStaleContentScan
};
