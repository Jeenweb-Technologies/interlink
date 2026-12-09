const {
    MailProviderError,
    PROVIDER_METADATA,
    sanitizeEmailHtml,
    parseRetryAfter,
    buildPlainTextSnippet
} = require("./adapterInterface.js");

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_DIR_API_BASE = "https://admin.googleapis.com/admin/directory/v1";

function getOAuthConfig() {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const backendUrl = (process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, "");
    const redirectUri = process.env.GOOGLE_MAIL_REDIRECT_URI || `${backendUrl}/api/mail/oauth/callback`;
    return { clientId, clientSecret, redirectUri };
}

function getAuthorizationUrl({ state, includeDirectoryScopes = false, loginHint = "" }) {
    const { clientId, redirectUri } = getOAuthConfig();
    if (!clientId) {
        throw new MailProviderError(
            "Google OAuth is not configured (missing GOOGLE_CLIENT_ID in backend .env).",
            "OAUTH_NOT_CONFIGURED",
            { status: 400 }
        );
    }
    const meta = PROVIDER_METADATA.google_oauth;
    const scopes = [
        ...meta.recommendedScopes,
        ...(includeDirectoryScopes ? meta.optionalDirectoryScopes : [])
    ];
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: scopes.join(" "),
        access_type: "offline",
        include_granted_scopes: "true",
        prompt: "consent",
        state
    });
    if (loginHint) params.set("login_hint", loginHint);
    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

async function exchangeCodeForTokens(code) {
    const { clientId, clientSecret, redirectUri } = getOAuthConfig();
    if (!clientId || !clientSecret) {
        throw new MailProviderError("Google OAuth client credentials missing.", "OAUTH_NOT_CONFIGURED", { status: 400 });
    }
    const res = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: "authorization_code"
        })
    });
    const data = await res.json();
    if (!res.ok) {
        throw new MailProviderError(data.error_description || data.error || "Google token exchange failed", "AUTH_FAILED", {
            status: 400,
            raw: data
        });
    }
    const userRes = await fetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${data.access_token}` }
    });
    const userInfo = userRes.ok ? await userRes.json() : {};
    const grantedScopes = data.scope ? String(data.scope).split(/\s+/) : PROVIDER_METADATA.google_oauth.recommendedScopes;
    return {
        emailAddress: userInfo.email || "",
        displayName: userInfo.name || userInfo.email || "",
        secrets: {
            access_token: data.access_token,
            refresh_token: data.refresh_token || null,
            token_type: data.token_type || "Bearer"
        },
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null,
        grantedScopes
    };
}

async function refreshAccessToken(secrets) {
    const { clientId, clientSecret } = getOAuthConfig();
    if (!secrets?.refresh_token) {
        throw new MailProviderError("No refresh token available. Re-authentication required.", "AUTH_REVOKED", { status: 401 });
    }
    if (!clientId || !clientSecret) {
        throw new MailProviderError("Google OAuth client credentials missing.", "OAUTH_NOT_CONFIGURED", { status: 400 });
    }
    const res = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: secrets.refresh_token,
            grant_type: "refresh_token"
        })
    });
    const data = await res.json();
    if (!res.ok) {
        const isRevoked = data.error === "invalid_grant" || res.status === 400 || res.status === 401;
        throw new MailProviderError(
            data.error_description || "Google token refresh failed",
            isRevoked ? "AUTH_REVOKED" : "TOKEN_REFRESH_FAILED",
            { status: 401, raw: data }
        );
    }
    return {
        secrets: {
            ...secrets,
            access_token: data.access_token
        },
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null
    };
}

async function revokeTokens(secrets) {
    const token = secrets?.refresh_token || secrets?.access_token;
    if (!token) return;
    try {
        await fetch(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(token)}`, { method: "POST" });
    } catch (_) {}
}

async function gmailFetch(secrets, path, options = {}) {
    const url = path.startsWith("http") ? path : `${GMAIL_API_BASE}${path}`;
    const res = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Bearer ${secrets.access_token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });
    if (res.status === 401) {
        throw new MailProviderError("Google OAuth token expired or revoked.", "AUTH_REVOKED", { status: 401 });
    }
    if (res.status === 429) {
        throw new MailProviderError("Gmail API rate limit reached.", "RATE_LIMITED", {
            status: 429,
            retryAfterSeconds: parseRetryAfter(res.headers) || 60
        });
    }
    const text = await res.text();
    let data = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch (_) {
        data = { rawText: text };
    }
    if (!res.ok) {
        const reason = data?.error?.errors?.[0]?.reason || "";
        if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded" || reason === "quotaExceeded") {
            throw new MailProviderError(data?.error?.message || "Gmail quota exceeded", "RATE_LIMITED", {
                status: 429,
                retryAfterSeconds: parseRetryAfter(res.headers) || 60,
                raw: data
            });
        }
        throw new MailProviderError(data?.error?.message || `Gmail API error (${res.status})`, "PROVIDER_ERROR", {
            status: res.status,
            raw: data
        });
    }
    return data;
}

async function validateConnection({ secrets }) {
    const profile = await gmailFetch(secrets, "/users/me/profile");
    return {
        valid: true,
        emailAddress: profile.emailAddress,
        historyId: profile.historyId,
        capabilities: PROVIDER_METADATA.google_oauth.defaultCapabilities
    };
}

function mapGmailLabelRole(labelId, name) {
    const upper = String(labelId || name || "").toUpperCase();
    if (upper === "INBOX") return "INBOX";
    if (upper === "SENT") return "SENT";
    if (upper === "DRAFT" || upper === "DRAFTS") return "DRAFTS";
    if (upper === "SPAM") return "SPAM";
    if (upper === "TRASH") return "TRASH";
    return "CUSTOM";
}

async function listFolders({ secrets }) {
    const res = await gmailFetch(secrets, "/users/me/labels");
    const labels = Array.isArray(res.labels) ? res.labels : [];
    const detailed = [];
    for (const lbl of labels.slice(0, 40)) {
        if (["CHAT", "CATEGORY_FORUMS"].includes(lbl.id)) continue;
        detailed.push({
            externalId: lbl.id,
            name: lbl.name,
            systemRole: mapGmailLabelRole(lbl.id, lbl.name),
            unreadCount: lbl.messagesUnread || 0,
            totalCount: lbl.messagesTotal || 0
        });
    }
    return detailed;
}

function decodeBase64Url(str = "") {
    const b64 = String(str).replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(b64, "base64").toString("utf8");
}

function parseEmailAddressHeader(headerVal = "") {
    if (!headerVal) return [];
    return String(headerVal)
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const match = part.match(/^(?:"?([^"]*)"?\s)?<?([^\s<>]+@[^\s<>]+)>?$/);
            if (match) {
                return { name: (match[1] || "").trim(), email: match[2].trim().toLowerCase() };
            }
            return { name: "", email: part.toLowerCase() };
        });
}

function extractParts(payload, result = { html: "", text: "", attachments: [] }) {
    if (!payload) return result;
    const mime = String(payload.mimeType || "").toLowerCase();
    if (payload.filename && payload.body?.attachmentId) {
        const headers = payload.headers || [];
        const cidHeader = headers.find((h) => h.name.toLowerCase() === "content-id")?.value || null;
        result.attachments.push({
            externalAttachmentId: payload.body.attachmentId,
            filename: payload.filename,
            mimeType: mime,
            sizeBytes: payload.body.size || 0,
            isInline: Boolean(cidHeader),
            contentId: cidHeader ? cidHeader.replace(/[<>]/g, "") : null
        });
    } else if (mime === "text/html" && payload.body?.data && !result.html) {
        result.html = decodeBase64Url(payload.body.data);
    } else if (mime === "text/plain" && payload.body?.data && !result.text) {
        result.text = decodeBase64Url(payload.body.data);
    }
    if (Array.isArray(payload.parts)) {
        for (const p of payload.parts) {
            extractParts(p, result);
        }
    }
    return result;
}

function normalizeGmailMessage(rawMsg, connEmail) {
    const headers = {};
    for (const h of rawMsg.payload?.headers || []) {
        headers[String(h.name || "").toLowerCase()] = h.value;
    }
    const fromParsed = parseEmailAddressHeader(headers.from || "")[0] || { name: "", email: "" };
    const toList = parseEmailAddressHeader(headers.to || "");
    const ccList = parseEmailAddressHeader(headers.cc || "");
    const bccList = parseEmailAddressHeader(headers.bcc || "");
    const labelIds = rawMsg.labelIds || [];
    const extracted = extractParts(rawMsg.payload);
    const receivedMs = Number(rawMsg.internalDate) || Date.now();
    const isOutbound =
        labelIds.includes("SENT") ||
        (connEmail && fromParsed.email && fromParsed.email === connEmail.toLowerCase());

    const htmlSanitized = sanitizeEmailHtml(extracted.html);
    const textBody = extracted.text || buildPlainTextSnippet(htmlSanitized, 5000);

    return {
        externalMessageId: rawMsg.id,
        externalThreadId: rawMsg.threadId || rawMsg.id,
        internetMessageId: headers["message-id"] || null,
        inReplyTo: headers["in-reply-to"] || null,
        referencesHeader: headers.references || null,
        direction: isOutbound ? "OUTBOUND" : "INBOUND",
        fromName: fromParsed.name,
        fromEmail: fromParsed.email,
        to: toList,
        cc: ccList,
        bcc: bccList,
        subject: headers.subject || "(No Subject)",
        snippet: rawMsg.snippet || buildPlainTextSnippet(textBody, 220),
        bodyHtmlSanitized: htmlSanitized,
        bodyText: textBody,
        isRead: !labelIds.includes("UNREAD"),
        isStarred: labelIds.includes("STARRED"),
        isDraft: labelIds.includes("DRAFT"),
        isArchived: !labelIds.includes("INBOX") && !labelIds.includes("TRASH") && !labelIds.includes("SPAM"),
        labels: labelIds,
        headers: {
            "auto-submitted": headers["auto-submitted"] || null,
            precedence: headers.precedence || null,
            "list-unsubscribe": headers["list-unsubscribe"] || null,
            "x-auto-response-suppress": headers["x-auto-response-suppress"] || null
        },
        deliveryMetadata: {
            providerMessageId: rawMsg.id,
            historyId: rawMsg.historyId || null
        },
        attachments: extracted.attachments,
        receivedAt: new Date(receivedMs),
        sentAt: new Date(receivedMs)
    };
}

async function syncMessages({ secrets, connection, cursor = null, syncWindowDays = 30, maxResults = 30 }) {
    const q = `newer_than:${Math.max(1, Number(syncWindowDays) || 30)}d`;
    let messageIds = [];
    let nextCursor = cursor;

    if (cursor) {
        try {
            const hist = await gmailFetch(
                secrets,
                `/users/me/history?startHistoryId=${encodeURIComponent(cursor)}&maxResults=${maxResults}`
            );
            nextCursor = hist.historyId || cursor;
            const seen = new Set();
            for (const item of hist.history || []) {
                for (const m of item.messagesAdded || []) {
                    if (m.message?.id && !seen.has(m.message.id)) {
                        seen.add(m.message.id);
                        messageIds.push(m.message.id);
                    }
                }
            }
        } catch (err) {
            // Expired historyId -> fallback to full window list
            if (err.status !== 404) throw err;
            cursor = null;
        }
    }

    if (!cursor) {
        const list = await gmailFetch(
            secrets,
            `/users/me/messages?maxResults=${maxResults}&q=${encodeURIComponent(q)}`
        );
        messageIds = (list.messages || []).map((m) => m.id);
        const profile = await gmailFetch(secrets, "/users/me/profile");
        nextCursor = profile.historyId || nextCursor;
    }

    const messages = [];
    for (const id of messageIds.slice(0, maxResults)) {
        const full = await gmailFetch(secrets, `/users/me/messages/${encodeURIComponent(id)}?format=full`);
        messages.push(normalizeGmailMessage(full, connection.email_address));
    }

    return { messages, nextCursor };
}

async function getMessage({ secrets, connection, externalMessageId }) {
    const full = await gmailFetch(secrets, `/users/me/messages/${encodeURIComponent(externalMessageId)}?format=full`);
    return normalizeGmailMessage(full, connection.email_address);
}

async function getAttachment({ secrets, externalMessageId, externalAttachmentId }) {
    const res = await gmailFetch(
        secrets,
        `/users/me/messages/${encodeURIComponent(externalMessageId)}/attachments/${encodeURIComponent(externalAttachmentId)}`
    );
    const b64 = String(res.data || "").replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(b64, "base64");
}

function buildMimeRaw({ from, to = [], cc = [], bcc = [], subject = "", html = "", text = "", inReplyTo = null, references = null }) {
    const fmt = (list) => list.map((a) => (a.name ? `"${a.name.replace(/"/g, "")}" <${a.email}>` : a.email)).join(", ");
    const boundary = `----=_Interlink_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const lines = [
        `From: ${from}`,
        to.length ? `To: ${fmt(to)}` : null,
        cc.length ? `Cc: ${fmt(cc)}` : null,
        bcc.length ? `Bcc: ${fmt(bcc)}` : null,
        `Subject: =?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`,
        inReplyTo ? `In-Reply-To: ${inReplyTo}` : null,
        references ? `References: ${references}` : null,
        "MIME-Version: 1.0",
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        Buffer.from(text || buildPlainTextSnippet(html, 10000), "utf8").toString("base64"),
        "",
        `--${boundary}`,
        "Content-Type: text/html; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        Buffer.from(html || text || "", "utf8").toString("base64"),
        "",
        `--${boundary}--`
    ].filter((l) => l !== null);
    return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

async function sendMessage({ secrets, connection, payload }) {
    const raw = buildMimeRaw({
        from: connection.display_name ? `"${connection.display_name}" <${connection.email_address}>` : connection.email_address,
        ...payload
    });
    const res = await gmailFetch(secrets, "/users/me/messages/send", {
        method: "POST",
        body: JSON.stringify({
            raw,
            threadId: payload.externalThreadId || undefined
        })
    });
    return {
        externalMessageId: res.id,
        externalThreadId: res.threadId,
        deliveryMetadata: { providerMessageId: res.id, labelIds: res.labelIds || [] }
    };
}

async function saveDraft({ secrets, connection, payload }) {
    const raw = buildMimeRaw({
        from: connection.email_address,
        ...payload
    });
    const res = await gmailFetch(secrets, "/users/me/drafts", {
        method: "POST",
        body: JSON.stringify({ message: { raw, threadId: payload.externalThreadId || undefined } })
    });
    return { externalDraftId: res.id, externalMessageId: res.message?.id };
}

async function updateMessageState({ secrets, externalMessageId, isRead, isArchived, isStarred }) {
    const addLabelIds = [];
    const removeLabelIds = [];
    if (isRead === true) removeLabelIds.push("UNREAD");
    if (isRead === false) addLabelIds.push("UNREAD");
    if (isArchived === true) removeLabelIds.push("INBOX");
    if (isArchived === false) addLabelIds.push("INBOX");
    if (isStarred === true) addLabelIds.push("STARRED");
    if (isStarred === false) removeLabelIds.push("STARRED");
    if (addLabelIds.length === 0 && removeLabelIds.length === 0) return { updated: false };
    await gmailFetch(secrets, `/users/me/messages/${encodeURIComponent(externalMessageId)}/modify`, {
        method: "POST",
        body: JSON.stringify({ addLabelIds, removeLabelIds })
    });
    return { updated: true };
}

async function getAutoReply({ secrets }) {
    const data = await gmailFetch(secrets, "/users/me/settings/vacation");
    return {
        isEnabled: Boolean(data.enableAutoReply),
        subjectTemplate: data.responseSubject || "",
        bodyHtml: data.responseBodyHtml || "",
        bodyText: data.responseBodyPlainText || "",
        startAt: data.startTime ? new Date(Number(data.startTime)) : null,
        endAt: data.endTime ? new Date(Number(data.endTime)) : null,
        audienceScope: data.restrictToDomain ? "INTERNAL_ONLY" : "ALL"
    };
}

async function setAutoReply({ secrets, config }) {
    const payload = {
        enableAutoReply: Boolean(config.is_enabled),
        responseSubject: config.subject_template || "Out of Office",
        responseBodyHtml: config.body_html || config.body_text || "",
        responseBodyPlainText: config.body_text || buildPlainTextSnippet(config.body_html, 2000),
        restrictToContacts: false,
        restrictToDomain: config.audience_scope === "INTERNAL_ONLY"
    };
    if (config.start_at) payload.startTime = new Date(config.start_at).getTime();
    if (config.end_at) payload.endTime = new Date(config.end_at).getTime();
    await gmailFetch(secrets, "/users/me/settings/vacation", {
        method: "PUT",
        body: JSON.stringify(payload)
    });
    return { synced: true, mode: "PROVIDER_NATIVE" };
}

async function syncDirectory({ secrets }) {
    const entries = [];
    try {
        const usersRes = await gmailFetch(secrets, `${GOOGLE_DIR_API_BASE}/users?customer=my_customer&maxResults=100`);
        for (const u of usersRes.users || []) {
            entries.push({
                entryType: "EMPLOYEE",
                externalId: u.id,
                displayName: u.name?.fullName || u.primaryEmail,
                emailAddress: String(u.primaryEmail || "").toLowerCase(),
                description: u.orgUnitPath || null
            });
            for (const alias of u.aliases || []) {
                entries.push({
                    entryType: "ALIAS",
                    externalId: `${u.id}:${alias}`,
                    displayName: `${u.name?.fullName || u.primaryEmail} (Alias)`,
                    emailAddress: String(alias).toLowerCase(),
                    description: `Alias for ${u.primaryEmail}`
                });
            }
        }
        const groupsRes = await gmailFetch(secrets, `${GOOGLE_DIR_API_BASE}/groups?customer=my_customer&maxResults=100`);
        for (const g of groupsRes.groups || []) {
            entries.push({
                entryType: "GROUP",
                externalId: g.id,
                displayName: g.name || g.email,
                emailAddress: String(g.email || "").toLowerCase(),
                description: g.description || null
            });
        }
    } catch (_) {
        // Directory API requires Workspace Admin scope; skip gracefully if not granted
    }
    return entries;
}

module.exports = {
    providerKey: "google_oauth",
    getAuthorizationUrl,
    exchangeCodeForTokens,
    refreshAccessToken,
    revokeTokens,
    validateConnection,
    listFolders,
    syncMessages,
    getMessage,
    getAttachment,
    sendMessage,
    saveDraft,
    updateMessageState,
    getAutoReply,
    setAutoReply,
    syncDirectory
};
