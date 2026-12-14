const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const nodemailer = require("nodemailer");
const {
    MailProviderError,
    PROVIDER_METADATA,
    sanitizeEmailHtml,
    buildPlainTextSnippet
} = require("./adapterInterface.js");

function buildImapClient(config, secrets) {
    return new ImapFlow({
        host: config.imapHost,
        port: Number(config.imapPort) || 993,
        secure: config.imapSecure !== false,
        auth: {
            user: config.imapUser || config.emailAddress,
            pass: secrets.password
        },
        logger: false,
        tls: {
            rejectUnauthorized: config.rejectUnauthorized !== false
        },
        connectionTimeout: 12000,
        greetingTimeout: 10000
    });
}

function buildSmtpTransport(config, secrets) {
    const port = Number(config.smtpPort) || 465;
    return nodemailer.createTransport({
        host: config.smtpHost || config.imapHost,
        port,
        secure: typeof config.smtpSecure === "boolean" ? config.smtpSecure : port === 465,
        auth: {
            user: config.smtpUser || config.imapUser || config.emailAddress,
            pass: secrets.smtpPassword || secrets.password
        },
        tls: {
            rejectUnauthorized: config.rejectUnauthorized !== false
        },
        connectionTimeout: 12000,
        greetingTimeout: 10000
    });
}

function mapImapError(err) {
    const msg = String(err?.message || err || "IMAP/SMTP error");
    if (err?.authenticationFailed || /authentication|invalid credentials|login failed|535/i.test(msg)) {
        return new MailProviderError(
            "Authentication failed. Verify username and password / app-specific password.",
            "INVALID_CREDENTIALS",
            { status: 401, raw: msg }
        );
    }
    if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|timeout/i.test(msg)) {
        return new MailProviderError(`Could not reach mail server: ${msg}`, "NETWORK_TIMEOUT", { status: 504, raw: msg });
    }
    return new MailProviderError(msg, "PROVIDER_ERROR", { status: 502, raw: msg });
}

async function validateConnection({ config, secrets, providerType = "generic_imap" }) {
    const client = buildImapClient(config, secrets);
    let imapCaps = new Set();
    let mailboxes = [];
    try {
        await client.connect();
        imapCaps = client.capabilities || new Set();
        mailboxes = await client.list();
    } catch (err) {
        throw mapImapError(err);
    } finally {
        await client.logout().catch(() => {});
    }

    // Verify SMTP
    const transport = buildSmtpTransport(config, secrets);
    try {
        await transport.verify();
    } catch (err) {
        throw mapImapError(err);
    }

    const baseCaps = {
        ...(PROVIDER_METADATA[providerType]?.defaultCapabilities || PROVIDER_METADATA.generic_imap.defaultCapabilities)
    };
    const hasArchiveFolder = mailboxes.some(
        (m) => m.specialUse === "\\Archive" || String(m.name || "").toLowerCase() === "archive"
    );
    baseCaps.supportsArchive = hasArchiveFolder || imapCaps.has("MOVE");
    baseCaps.imapDetectedExtensions = {
        MOVE: imapCaps.has("MOVE"),
        UIDPLUS: imapCaps.has("UIDPLUS"),
        IDLE: imapCaps.has("IDLE"),
        NAMESPACE: imapCaps.has("NAMESPACE"),
        QUOTA: imapCaps.has("QUOTA"),
        SPECIAL_USE: imapCaps.has("SPECIAL-USE")
    };

    return {
        valid: true,
        emailAddress: config.emailAddress,
        capabilities: baseCaps
    };
}

function mapImapFolderRole(specialUse = "", pathName = "") {
    if (specialUse === "\\Inbox" || pathName.toUpperCase() === "INBOX") return "INBOX";
    if (specialUse === "\\Sent" || /^sent/i.test(pathName)) return "SENT";
    if (specialUse === "\\Drafts" || /^draft/i.test(pathName)) return "DRAFTS";
    if (specialUse === "\\Archive" || /^archive/i.test(pathName)) return "ARCHIVE";
    if (specialUse === "\\Junk" || /spam|junk/i.test(pathName)) return "SPAM";
    if (specialUse === "\\Trash" || /trash|deleted/i.test(pathName)) return "TRASH";
    return "CUSTOM";
}

async function listFolders({ config, secrets }) {
    const client = buildImapClient(config, secrets);
    try {
        await client.connect();
        const boxes = await client.list();
        const results = [];
        for (const b of boxes) {
            let unreadCount = 0;
            let totalCount = 0;
            try {
                const st = await client.status(b.path, { unseen: true, messages: true });
                unreadCount = st.unseen || 0;
                totalCount = st.messages || 0;
            } catch (_) {}
            results.push({
                externalId: b.path,
                name: b.name,
                systemRole: mapImapFolderRole(b.specialUse, b.path),
                parentExternalId: b.parentPath || null,
                unreadCount,
                totalCount
            });
        }
        return results;
    } catch (err) {
        throw mapImapError(err);
    } finally {
        await client.logout().catch(() => {});
    }
}

function mapParsedAddresses(addrObj) {
    if (!addrObj || !Array.isArray(addrObj.value)) return [];
    return addrObj.value
        .map((a) => ({ name: a.name || "", email: String(a.address || "").toLowerCase() }))
        .filter((a) => a.email);
}

async function syncMessages({ config, secrets, connection, cursor = null, syncWindowDays = 30, maxResults = 25 }) {
    const client = buildImapClient(config, secrets);
    try {
        await client.connect();
        const lock = await client.getMailboxLock("INBOX");
        const messages = [];
        let nextCursor = cursor;
        try {
            const sinceDate = new Date(Date.now() - Math.max(1, syncWindowDays) * 86400000);
            let uids = [];
            if (cursor && /^\d+:\d+$/.test(cursor)) {
                const [prevValidity, prevLastUid] = cursor.split(":").map(Number);
                if (Number(client.mailbox.uidValidity) === prevValidity && prevLastUid > 0) {
                    uids = await client.search({ uid: `${prevLastUid + 1}:*` }, { uid: true });
                    uids = uids.filter((u) => u > prevLastUid);
                }
            }
            if (uids.length === 0 && !cursor) {
                uids = await client.search({ since: sinceDate }, { uid: true });
            }

            const sliceUids = uids.slice(-maxResults);
            if (sliceUids.length > 0) {
                for await (const msg of client.fetch(sliceUids, { uid: true, flags: true, source: true }, { uid: true })) {
                    const parsed = await simpleParser(msg.source);
                    const from = mapParsedAddresses(parsed.from)[0] || { name: "", email: "" };
                    const htmlSanitized = sanitizeEmailHtml(parsed.html || "");
                    const bodyText = parsed.text || buildPlainTextSnippet(htmlSanitized, 5000);
                    const flags = msg.flags || new Set();
                    const hMap = parsed.headers;
                    const getH = (k) => (hMap && typeof hMap.get === "function" ? hMap.get(k) || null : null);

                    messages.push({
                        externalMessageId: `INBOX:${msg.uid}`,
                        externalThreadId: parsed.references?.[0] || parsed.inReplyTo || parsed.messageId || `INBOX:${msg.uid}`,
                        internetMessageId: parsed.messageId || null,
                        inReplyTo: parsed.inReplyTo || null,
                        referencesHeader: Array.isArray(parsed.references) ? parsed.references.join(" ") : parsed.references || null,
                        direction:
                            connection.email_address && from.email === connection.email_address.toLowerCase()
                                ? "OUTBOUND"
                                : "INBOUND",
                        fromName: from.name,
                        fromEmail: from.email,
                        to: mapParsedAddresses(parsed.to),
                        cc: mapParsedAddresses(parsed.cc),
                        bcc: mapParsedAddresses(parsed.bcc),
                        subject: parsed.subject || "(No Subject)",
                        snippet: buildPlainTextSnippet(bodyText || htmlSanitized, 220),
                        bodyHtmlSanitized: htmlSanitized,
                        bodyText,
                        isRead: flags.has("\\Seen"),
                        isStarred: flags.has("\\Flagged"),
                        isDraft: flags.has("\\Draft"),
                        isArchived: false,
                        labels: [],
                        headers: {
                            "auto-submitted": getH("auto-submitted") ? String(getH("auto-submitted")) : null,
                            precedence: getH("precedence") ? String(getH("precedence")) : null,
                            "list-unsubscribe": getH("list-unsubscribe") ? String(getH("list-unsubscribe")) : null,
                            "x-auto-response-suppress": getH("x-auto-response-suppress")
                                ? String(getH("x-auto-response-suppress"))
                                : null
                        },
                        deliveryMetadata: { uid: msg.uid, mailbox: "INBOX" },
                        attachments: (parsed.attachments || []).map((a, idx) => ({
                            externalAttachmentId: String(idx),
                            filename: a.filename || `attachment-${idx + 1}`,
                            mimeType: a.contentType || "application/octet-stream",
                            sizeBytes: a.size || (a.content ? a.content.length : 0),
                            isInline: a.contentDisposition === "inline",
                            contentId: a.cid || null
                        })),
                        receivedAt: parsed.date || new Date(),
                        sentAt: parsed.date || new Date()
                    });
                }
                const maxUid = Math.max(...sliceUids);
                nextCursor = `${client.mailbox.uidValidity}:${maxUid}`;
            } else if (!cursor && client.mailbox?.uidValidity) {
                const maxUid = Math.max(0, (client.mailbox.uidNext || 1) - 1);
                nextCursor = `${client.mailbox.uidValidity}:${maxUid}`;
            }
        } finally {
            lock.release();
        }
        return { messages, nextCursor };
    } catch (err) {
        throw mapImapError(err);
    } finally {
        await client.logout().catch(() => {});
    }
}

async function getMessage({ config, secrets, externalMessageId }) {
    const [mailbox, uidStr] = String(externalMessageId).includes(":")
        ? String(externalMessageId).split(":")
        : ["INBOX", String(externalMessageId)];
    const uid = Number(uidStr);
    const client = buildImapClient(config, secrets);
    try {
        await client.connect();
        const lock = await client.getMailboxLock(mailbox);
        try {
            const msg = await client.fetchOne(String(uid), { uid: true, flags: true, source: true }, { uid: true });
            if (!msg) throw new MailProviderError("Message not found on IMAP server", "NOT_FOUND", { status: 404 });
            const parsed = await simpleParser(msg.source);
            const htmlSanitized = sanitizeEmailHtml(parsed.html || "");
            return {
                externalMessageId,
                bodyHtmlSanitized: htmlSanitized,
                bodyText: parsed.text || buildPlainTextSnippet(htmlSanitized, 8000),
                attachments: (parsed.attachments || []).map((a, idx) => ({
                    externalAttachmentId: String(idx),
                    filename: a.filename || `attachment-${idx + 1}`,
                    mimeType: a.contentType || "application/octet-stream",
                    sizeBytes: a.size || 0,
                    isInline: a.contentDisposition === "inline",
                    contentId: a.cid || null
                }))
            };
        } finally {
            lock.release();
        }
    } catch (err) {
        if (err instanceof MailProviderError) throw err;
        throw mapImapError(err);
    } finally {
        await client.logout().catch(() => {});
    }
}

async function getAttachment({ config, secrets, externalMessageId, externalAttachmentId }) {
    const [mailbox, uidStr] = String(externalMessageId).includes(":")
        ? String(externalMessageId).split(":")
        : ["INBOX", String(externalMessageId)];
    const uid = Number(uidStr);
    const idx = Number(externalAttachmentId) || 0;
    const client = buildImapClient(config, secrets);
    try {
        await client.connect();
        const lock = await client.getMailboxLock(mailbox);
        try {
            const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
            const parsed = await simpleParser(msg.source);
            const att = (parsed.attachments || [])[idx];
            if (!att) throw new MailProviderError("Attachment not found", "NOT_FOUND", { status: 404 });
            return att.content;
        } finally {
            lock.release();
        }
    } finally {
        await client.logout().catch(() => {});
    }
}

async function sendMessage({ config, secrets, connection, payload }) {
    const transport = buildSmtpTransport(config, secrets);
    const fmt = (arr = []) => arr.map((a) => (a.name ? `"${a.name}" <${a.email}>` : a.email));
    try {
        const info = await transport.sendMail({
            from: connection.display_name ? `"${connection.display_name}" <${connection.email_address}>` : connection.email_address,
            to: fmt(payload.to),
            cc: fmt(payload.cc),
            bcc: fmt(payload.bcc),
            subject: payload.subject || "",
            text: payload.text || buildPlainTextSnippet(payload.html || "", 8000),
            html: payload.html || undefined,
            inReplyTo: payload.inReplyTo || undefined,
            references: payload.references || undefined,
            headers: payload.headers || undefined,
            attachments: payload.attachments || undefined
        });
        return {
            externalMessageId: info.messageId || `smtp-${Date.now()}`,
            deliveryMetadata: {
                smtpMessageId: info.messageId,
                smtpResponse: info.response,
                accepted: info.accepted,
                rejected: info.rejected
            }
        };
    } catch (err) {
        throw mapImapError(err);
    }
}

async function updateMessageState({ config, secrets, externalMessageId, isRead, isStarred }) {
    const [mailbox, uidStr] = String(externalMessageId).includes(":")
        ? String(externalMessageId).split(":")
        : ["INBOX", String(externalMessageId)];
    const uid = Number(uidStr);
    const client = buildImapClient(config, secrets);
    try {
        await client.connect();
        const lock = await client.getMailboxLock(mailbox);
        try {
            if (isRead === true) await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
            if (isRead === false) await client.messageFlagsRemove(String(uid), ["\\Seen"], { uid: true });
            if (isStarred === true) await client.messageFlagsAdd(String(uid), ["\\Flagged"], { uid: true });
            if (isStarred === false) await client.messageFlagsRemove(String(uid), ["\\Flagged"], { uid: true });
        } finally {
            lock.release();
        }
        return { updated: true };
    } catch (err) {
        throw mapImapError(err);
    } finally {
        await client.logout().catch(() => {});
    }
}

module.exports = {
    providerKey: "imap_smtp",
    validateConnection,
    listFolders,
    syncMessages,
    getMessage,
    getAttachment,
    sendMessage,
    updateMessageState
};
