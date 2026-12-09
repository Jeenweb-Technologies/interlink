const db = require("../config/db.js");
const { getConnectionRuntimeContext } = require("./mailProviders/providerFactory.js");
const {
    getOrCreateTenantPolicy,
    logMailActivity,
    safeJsonParse
} = require("../models/mailModel.js");
const { evaluateInboundTriageRules } = require("./mailRuleEngineService.js");
const { executeFallbackAutoReply } = require("./mailAutoReplyService.js");
const { notifyUser } = require("../models/notificationModel.js");

/**
 * Determine whether message body content may be cached/indexed for a mailbox.
 */
function canIndexMessageBodies(policy, connection) {
    if (!policy) return false;
    if (policy.indexing_mode === "METADATA_ONLY") return false;
    if (policy.indexing_mode === "POLICY_ENABLED") return true;
    return Boolean(connection.indexing_opt_in);
}

/**
 * Sync folders and recent/delta messages for a single mailbox connection.
 */
async function syncConnection(connectionId, { io = null, actorUserId = null, manual = false } = {}) {
    const [rows] = await db.execute(
        "SELECT * FROM mail_connections WHERE id = ? AND deleted_at IS NULL LIMIT 1",
        [connectionId]
    );
    if (rows.length === 0) return { skipped: true, reason: "not_found" };
    const conn = rows[0];

    if (conn.status === "DISCONNECTED" || conn.status === "TOKEN_REVOKED") {
        return { skipped: true, reason: conn.status };
    }
    if (!manual && conn.backoff_until && new Date(conn.backoff_until).getTime() > Date.now()) {
        return { skipped: true, reason: "rate_limit_backoff" };
    }

    const policy = await getOrCreateTenantPolicy(conn.organization_id, conn.company_id);
    const indexBodies = canIndexMessageBodies(policy, conn);
    const retentionDays = Math.max(1, Number(policy.body_cache_retention_days) || 30);

    await db.execute("UPDATE mail_connections SET status = 'SYNCING' WHERE id = ?", [conn.id]);
    if (io && conn.owner_user_id) {
        io.to(`user_${conn.owner_user_id}`).emit("mail_sync_status", {
            connectionId: conn.id,
            status: "SYNCING"
        });
    }

    try {
        const runtimeCtx = await getConnectionRuntimeContext(conn);

        // 1. Sync Folders / Labels
        const folders = await runtimeCtx.adapter.listFolders({
            config: runtimeCtx.config,
            secrets: runtimeCtx.secrets,
            connection: conn
        });

        const folderMap = new Map();
        for (const f of folders) {
            await db.execute(
                `INSERT INTO mail_folders
                 (connection_id, external_id, name, system_role, parent_external_id, unread_count, total_count)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   name = VALUES(name),
                   system_role = VALUES(system_role),
                   unread_count = VALUES(unread_count),
                   total_count = VALUES(total_count)`,
                [
                    conn.id,
                    f.externalId,
                    f.name,
                    f.systemRole || "CUSTOM",
                    f.parentExternalId || null,
                    f.unreadCount || 0,
                    f.totalCount || 0
                ]
            );
        }
        const [folderRows] = await db.execute(
            "SELECT id, external_id, system_role FROM mail_folders WHERE connection_id = ?",
            [conn.id]
        );
        for (const fr of folderRows) {
            folderMap.set(fr.external_id, fr.id);
            folderMap.set(`ROLE:${fr.system_role}`, fr.id);
        }

        // 2. Sync Messages (Delta / Window)
        const { messages, nextCursor } = await runtimeCtx.adapter.syncMessages({
            config: runtimeCtx.config,
            secrets: runtimeCtx.secrets,
            connection: conn,
            cursor: conn.sync_cursor,
            syncWindowDays: policy.sync_window_days || 30,
            maxResults: 25
        });

        // Fetch auto-reply config if fallback mode is active
        const [arRows] = await db.execute(
            "SELECT * FROM mail_auto_reply_configs WHERE connection_id = ? LIMIT 1",
            [conn.id]
        );
        const autoReplyCfg = arRows[0] || null;

        let newCount = 0;
        for (const msg of messages) {
            // Upsert thread
            await db.execute(
                `INSERT INTO mail_threads
                 (organization_id, company_id, connection_id, external_thread_id, subject, participant_summary_json, last_message_at, has_unread, is_archived, is_starred)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   last_message_at = GREATEST(COALESCE(last_message_at, VALUES(last_message_at)), VALUES(last_message_at)),
                   has_unread = VALUES(has_unread),
                   is_archived = VALUES(is_archived)`,
                [
                    conn.organization_id,
                    conn.company_id,
                    conn.id,
                    msg.externalThreadId || msg.externalMessageId,
                    String(msg.subject || "(No Subject)").slice(0, 500),
                    JSON.stringify([
                        { name: msg.fromName, email: msg.fromEmail },
                        ...(msg.to || []).slice(0, 3)
                    ]),
                    msg.receivedAt || new Date(),
                    msg.isRead ? 0 : 1,
                    msg.isArchived ? 1 : 0,
                    msg.isStarred ? 1 : 0
                ]
            );
            const [tRows] = await db.execute(
                "SELECT id FROM mail_threads WHERE connection_id = ? AND external_thread_id = ? LIMIT 1",
                [conn.id, msg.externalThreadId || msg.externalMessageId]
            );
            const threadId = tRows[0]?.id || null;

            const folderId =
                (msg.direction === "OUTBOUND" ? folderMap.get("ROLE:SENT") : folderMap.get("ROLE:INBOX")) ||
                folderMap.get("ROLE:INBOX") ||
                null;

            const [existingMsg] = await db.execute(
                "SELECT id FROM mail_messages WHERE connection_id = ? AND external_message_id = ? LIMIT 1",
                [conn.id, msg.externalMessageId]
            );
            const isNew = existingMsg.length === 0;

            const retentionDate = indexBodies ? new Date(Date.now() + retentionDays * 86400000) : null;

            await db.execute(
                `INSERT INTO mail_messages (
                    organization_id, company_id, connection_id, thread_id, folder_id,
                    external_message_id, internet_message_id, in_reply_to, references_header,
                    direction, from_name, from_email, to_json, cc_json, bcc_json, subject,
                    snippet, body_html_sanitized, body_text, is_indexed,
                    is_read, is_starred, is_draft, is_archived, has_attachments,
                    labels_json, headers_json, delivery_metadata_json, sent_at, received_at, retention_expires_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                    is_read = VALUES(is_read),
                    is_starred = VALUES(is_starred),
                    is_archived = VALUES(is_archived),
                    labels_json = VALUES(labels_json)`,
                [
                    conn.organization_id,
                    conn.company_id,
                    conn.id,
                    threadId,
                    folderId,
                    msg.externalMessageId,
                    msg.internetMessageId || null,
                    msg.inReplyTo || null,
                    msg.referencesHeader || null,
                    msg.direction || "INBOUND",
                    msg.fromName || null,
                    msg.fromEmail || null,
                    JSON.stringify(msg.to || []),
                    JSON.stringify(msg.cc || []),
                    JSON.stringify(msg.bcc || []),
                    String(msg.subject || "(No Subject)").slice(0, 500),
                    indexBodies ? String(msg.snippet || "").slice(0, 500) : null,
                    indexBodies ? msg.bodyHtmlSanitized || null : null,
                    indexBodies ? msg.bodyText || null : null,
                    indexBodies ? 1 : 0,
                    msg.isRead ? 1 : 0,
                    msg.isStarred ? 1 : 0,
                    msg.isDraft ? 1 : 0,
                    msg.isArchived ? 1 : 0,
                    Array.isArray(msg.attachments) && msg.attachments.length > 0 ? 1 : 0,
                    JSON.stringify(msg.labels || []),
                    JSON.stringify(msg.headers || {}),
                    JSON.stringify(msg.deliveryMetadata || {}),
                    msg.sentAt || new Date(),
                    msg.receivedAt || new Date(),
                    retentionDate
                ]
            );

            if (isNew) {
                newCount++;
                const [mRows] = await db.execute(
                    "SELECT id FROM mail_messages WHERE connection_id = ? AND external_message_id = ? LIMIT 1",
                    [conn.id, msg.externalMessageId]
                );
                const msgId = mRows[0]?.id;
                if (msgId && Array.isArray(msg.attachments)) {
                    for (const att of msg.attachments) {
                        await db.execute(
                            `INSERT INTO mail_attachments
                             (message_id, external_attachment_id, filename, mime_type, size_bytes, is_inline, content_id)
                             VALUES (?, ?, ?, ?, ?, ?, ?)`,
                            [
                                msgId,
                                att.externalAttachmentId || null,
                                String(att.filename || "attachment").slice(0, 255),
                                att.mimeType || "application/octet-stream",
                                Number(att.sizeBytes) || 0,
                                att.isInline ? 1 : 0,
                                att.contentId || null
                            ]
                        );
                    }
                }

                // Inbound triage rules & fallback auto-reply only for freshly synced inbound mail
                if (msg.direction === "INBOUND" && !msg.isDraft) {
                    await evaluateInboundTriageRules({
                        organizationId: conn.organization_id,
                        companyId: conn.company_id,
                        connection: conn,
                        message: msg
                    });

                    if (
                        autoReplyCfg &&
                        autoReplyCfg.is_enabled &&
                        autoReplyCfg.sync_mode === "INTERLINK_FALLBACK" &&
                        policy.allow_auto_reply_fallback
                    ) {
                        await executeFallbackAutoReply({
                            connection: conn,
                            runtimeCtx,
                            config: autoReplyCfg,
                            message: msg
                        }).catch(() => {});
                    }
                }
            }
        }

        const freqMins = Math.max(1, Number(conn.sync_frequency_minutes) || 5);
        await db.execute(
            `UPDATE mail_connections
             SET status = 'CONNECTED',
                 sync_cursor = ?,
                 last_sync_at = NOW(),
                 next_sync_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
                 backoff_until = NULL,
                 last_error_code = NULL,
                 last_error_message = NULL
             WHERE id = ?`,
            [nextCursor || conn.sync_cursor || null, freqMins, conn.id]
        );

        await logMailActivity({
            organizationId: conn.organization_id,
            companyId: conn.company_id,
            connectionId: conn.id,
            actorUserId,
            eventCategory: "SYNC",
            severity: "INFO",
            eventCode: "SYNC_COMPLETED",
            summary: `Synced ${conn.email_address}: ${newCount} new message(s), indexing=${indexBodies ? "opt-in" : "metadata-only"}.`
        });

        if (io && conn.owner_user_id) {
            io.to(`user_${conn.owner_user_id}`).emit("mail_sync_status", {
                connectionId: conn.id,
                status: "CONNECTED",
                newCount
            });
            if (newCount > 0) {
                io.to(`user_${conn.owner_user_id}`).emit("mail_new_message", {
                    connectionId: conn.id,
                    newCount
                });
            }
        }

        return { synced: true, newCount, indexBodies };
    } catch (err) {
        const isRateLimit = err.code === "RATE_LIMITED" || err.status === 429;
        const isRevoked = err.code === "AUTH_REVOKED" || err.status === 401;
        const nextStatus = isRevoked ? "TOKEN_REVOKED" : isRateLimit ? "RATE_LIMITED" : "ERROR";
        const backoffSecs = isRateLimit ? err.retryAfterSeconds || 120 : 300;

        await db.execute(
            `UPDATE mail_connections
             SET status = ?,
                 backoff_until = DATE_ADD(NOW(), INTERVAL ? SECOND),
                 next_sync_at = DATE_ADD(NOW(), INTERVAL ? SECOND),
                 last_error_code = ?,
                 last_error_message = ?
             WHERE id = ?`,
            [nextStatus, backoffSecs, backoffSecs, err.code || "SYNC_ERROR", err.message, conn.id]
        );

        await logMailActivity({
            organizationId: conn.organization_id,
            companyId: conn.company_id,
            connectionId: conn.id,
            actorUserId,
            eventCategory: "ERROR",
            severity: isRateLimit ? "WARNING" : "ERROR",
            eventCode: err.code || "SYNC_ERROR",
            summary: `Sync failed for ${conn.email_address}: ${err.message}`
        });

        if (isRevoked && conn.owner_user_id) {
            if (io) {
                io.to(`user_${conn.owner_user_id}`).emit("mail_token_alert", {
                    connectionId: conn.id,
                    emailAddress: conn.email_address,
                    status: "TOKEN_REVOKED"
                });
            }
            await notifyUser({
                io,
                organization_id: conn.organization_id,
                company_id: conn.company_id,
                user_id: conn.owner_user_id,
                type: "system",
                title: "Mailbox Re-authentication Required",
                message: `Access to ${conn.email_address} expired or was revoked. Please reconnect in Mailbox Connections.`,
                source_type: "mail_connection",
                source_id: conn.id,
                deep_link: "/mail/connections"
            }).catch(() => {});
        }

        return { synced: false, status: nextStatus, error: err.message };
    }
}

module.exports = {
    canIndexMessageBodies,
    syncConnection
};
