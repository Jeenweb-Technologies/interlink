const db = require("../config/db.js");
const { safeJsonParse, logMailActivity } = require("../models/mailModel.js");
const { buildPlainTextSnippet } = require("./mailProviders/adapterInterface.js");

const AUTOMATED_SENDER_REGEX = /^(no-?reply|donotreply|mailer-daemon|postmaster|bounce|notifications?)\b/i;

/**
 * Evaluate RFC 3834 loop-protection headers, schedule, audience scope, and cooldown.
 */
async function shouldTriggerAutoReply({ config, connection, message }) {
    if (!config || !config.is_enabled) return { trigger: false, reason: "disabled" };
    if (!message || message.direction !== "INBOUND" || message.isDraft) {
        return { trigger: false, reason: "not_inbound" };
    }

    const fromEmail = String(message.fromEmail || "").trim().toLowerCase();
    if (!fromEmail || fromEmail === String(connection.email_address || "").toLowerCase()) {
        return { trigger: false, reason: "self_or_missing_sender" };
    }

    // Schedule window check
    const now = Date.now();
    if (config.start_at && now < new Date(config.start_at).getTime()) {
        return { trigger: false, reason: "before_schedule" };
    }
    if (config.end_at && now > new Date(config.end_at).getTime()) {
        return { trigger: false, reason: "after_schedule" };
    }

    // RFC 3834 Loop Protection & Bulk Mail Exclusion
    if (config.exclude_bulk_headers !== 0) {
        const headers = message.headers || {};
        const autoSubmitted = String(headers["auto-submitted"] || "").toLowerCase();
        const precedence = String(headers.precedence || "").toLowerCase();
        const listUnsub = headers["list-unsubscribe"];
        const autoSuppress = headers["x-auto-response-suppress"];

        if (autoSubmitted && autoSubmitted !== "no") {
            return { trigger: false, reason: `loop_protection_auto_submitted:${autoSubmitted}` };
        }
        if (["bulk", "list", "junk", "auto_reply"].includes(precedence)) {
            return { trigger: false, reason: `loop_protection_precedence:${precedence}` };
        }
        if (listUnsub) {
            return { trigger: false, reason: "loop_protection_mailing_list" };
        }
        if (autoSuppress) {
            return { trigger: false, reason: "loop_protection_suppress_header" };
        }
        if (AUTOMATED_SENDER_REGEX.test(fromEmail.split("@")[0] || "")) {
            return { trigger: false, reason: "loop_protection_automated_sender" };
        }
    }

    // Excluded domains
    const excludedDomains = safeJsonParse(config.exclude_list_domains_json, []) || [];
    const senderDomain = fromEmail.split("@")[1] || "";
    if (excludedDomains.some((d) => String(d).toLowerCase() === senderDomain)) {
        return { trigger: false, reason: "excluded_domain" };
    }

    // Audience scope check
    if (config.audience_scope === "INTERNAL_ONLY" || config.audience_scope === "EXTERNAL_ONLY") {
        const [dirRows] = await db.execute(
            `SELECT 1 FROM mail_directory_entries
             WHERE organization_id = ? AND company_id = ? AND LOWER(email_address) = ? AND is_active = 1
             LIMIT 1`,
            [connection.organization_id, connection.company_id, fromEmail]
        );
        const [usrRows] = await db.execute(
            `SELECT 1 FROM users WHERE organization_id = ? AND LOWER(email) = ? AND active = 1 LIMIT 1`,
            [connection.organization_id, fromEmail]
        );
        const isInternal = dirRows.length > 0 || usrRows.length > 0;
        if (config.audience_scope === "INTERNAL_ONLY" && !isInternal) {
            return { trigger: false, reason: "audience_internal_only" };
        }
        if (config.audience_scope === "EXTERNAL_ONLY" && isInternal) {
            return { trigger: false, reason: "audience_external_only" };
        }
    }

    // Cooldown check (prevent replying repeatedly to same sender)
    const cooldownHours = Math.max(1, Number(config.loop_protection_hours) || 24);
    const [sentRows] = await db.execute(
        `SELECT last_replied_at FROM mail_auto_reply_sent_log
         WHERE connection_id = ? AND recipient_email_normalized = ?
         LIMIT 1`,
        [connection.id, fromEmail]
    );
    if (sentRows.length > 0) {
        const elapsedHours = (Date.now() - new Date(sentRows[0].last_replied_at).getTime()) / 3600000;
        if (elapsedHours < cooldownHours) {
            return { trigger: false, reason: "cooldown_active" };
        }
    }

    return { trigger: true, reason: "matched" };
}

/**
 * Send fallback auto-reply when provider does not support native vacation responder.
 */
async function executeFallbackAutoReply({ connection, runtimeCtx, config, message }) {
    const check = await shouldTriggerAutoReply({ config, connection, message });
    if (!check.trigger) return { sent: false, reason: check.reason };

    const fromEmail = String(message.fromEmail || "").trim().toLowerCase();
    const subject = config.subject_template
        ? config.subject_template.replace(/\{\{subject\}\}/gi, message.subject || "")
        : `Re: ${message.subject || "Your email"}`;

    await runtimeCtx.adapter.sendMessage({
        config: runtimeCtx.config,
        secrets: runtimeCtx.secrets,
        connection,
        payload: {
            to: [{ name: message.fromName || "", email: fromEmail }],
            cc: [],
            bcc: [],
            subject,
            html: config.body_html || config.body_text || "",
            text: config.body_text || buildPlainTextSnippet(config.body_html || "", 2000),
            inReplyTo: message.internetMessageId || undefined,
            references: message.internetMessageId || undefined,
            headers: {
                "Auto-Submitted": "auto-replied",
                Precedence: "bulk",
                "X-Auto-Response-Suppress": "All"
            }
        }
    });

    await db.execute(
        `INSERT INTO mail_auto_reply_sent_log (connection_id, recipient_email_normalized, last_replied_at, subject_sent)
         VALUES (?, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE last_replied_at = NOW(), subject_sent = VALUES(subject_sent)`,
        [connection.id, fromEmail, subject.slice(0, 255)]
    );

    await logMailActivity({
        organizationId: connection.organization_id,
        companyId: connection.company_id,
        connectionId: connection.id,
        eventCategory: "AUTO_REPLY",
        severity: "INFO",
        eventCode: "AUTO_REPLY_SENT",
        summary: `Auto-reply sent to ${fromEmail} (loop cooldown: ${config.loop_protection_hours}h).`
    });

    return { sent: true };
}

module.exports = {
    shouldTriggerAutoReply,
    executeFallbackAutoReply
};
