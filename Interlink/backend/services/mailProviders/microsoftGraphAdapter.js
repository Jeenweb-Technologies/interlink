const {
    MailProviderError,
    PROVIDER_METADATA,
    sanitizeEmailHtml,
    parseRetryAfter,
    buildPlainTextSnippet
} = require("./adapterInterface.js");

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

function getOAuthConfig() {
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const tenantId = process.env.MS_TENANT_ID || "common";
    const backendUrl = (process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, "");
    const redirectUri = process.env.MS_MAIL_REDIRECT_URI || `${backendUrl}/api/mail/oauth/callback`;
    return { clientId, clientSecret, tenantId, redirectUri };
}

function getAuthorizationUrl({ state, includeDirectoryScopes = false, includeSharedScopes = false, loginHint = "" }) {
    const { clientId, tenantId, redirectUri } = getOAuthConfig();
    if (!clientId) {
        throw new MailProviderError(
            "Microsoft 365 OAuth is not configured (missing MS_CLIENT_ID in backend .env).",
            "OAUTH_NOT_CONFIGURED",
            { status: 400 }
        );
    }
    const meta = PROVIDER_METADATA.microsoft_oauth;
    const scopes = [
        ...meta.recommendedScopes,
        ...(includeSharedScopes ? ["Mail.Read.Shared", "Mail.Send.Shared"] : []),
        ...(includeDirectoryScopes ? ["User.Read.All", "Group.Read.All"] : [])
    ];
    const params = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        response_mode: "query",
        scope: [...new Set(scopes)].join(" "),
        prompt: "select_account",
        state
    });
    if (loginHint) params.set("login_hint", loginHint);
    return `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?${params.toString()}`;
}

async function exchangeCodeForTokens(code) {
    const { clientId, clientSecret, tenantId, redirectUri } = getOAuthConfig();
    if (!clientId || !clientSecret) {
        throw new MailProviderError("Microsoft OAuth client credentials missing.", "OAUTH_NOT_CONFIGURED", { status: 400 });
    }
    const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: redirectUri,
            grant_type: "authorization_code"
        })
    });
    const data = await res.json();
    if (!res.ok) {
        throw new MailProviderError(data.error_description || data.error || "Microsoft token exchange failed", "AUTH_FAILED", {
            status: 400,
            raw: data
        });
    }
    const me = await graphFetch({ access_token: data.access_token }, "/me");
    const email = (me.mail || me.userPrincipalName || "").toLowerCase();
    return {
        emailAddress: email,
        displayName: me.displayName || email,
        secrets: {
            access_token: data.access_token,
            refresh_token: data.refresh_token || null,
            token_type: data.token_type || "Bearer"
        },
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null,
        grantedScopes: data.scope ? String(data.scope).split(/\s+/) : PROVIDER_METADATA.microsoft_oauth.recommendedScopes
    };
}

async function refreshAccessToken(secrets) {
    const { clientId, clientSecret, tenantId } = getOAuthConfig();
    if (!secrets?.refresh_token) {
        throw new MailProviderError("No Microsoft refresh token available.", "AUTH_REVOKED", { status: 401 });
    }
    const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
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
            data.error_description || "Microsoft token refresh failed",
            isRevoked ? "AUTH_REVOKED" : "TOKEN_REFRESH_FAILED",
            { status: 401, raw: data }
        );
    }
    return {
        secrets: {
            ...secrets,
            access_token: data.access_token,
            refresh_token: data.refresh_token || secrets.refresh_token
        },
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null
    };
}

async function revokeTokens() {
    // Microsoft Graph tokens are cleared locally; tenant revocation happens in Entra ID
}

async function graphFetch(secrets, path, options = {}) {
    const url = path.startsWith("http") ? path : `${GRAPH_BASE}${path}`;
    const res = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Bearer ${secrets.access_token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });
    if (res.status === 401) {
        throw new MailProviderError("Microsoft Graph token expired or revoked.", "AUTH_REVOKED", { status: 401 });
    }
    if (res.status === 429 || res.status === 503) {
        throw new MailProviderError("Microsoft Graph throttling limit reached.", "RATE_LIMITED", {
            status: 429,
            retryAfterSeconds: parseRetryAfter(res.headers) || 60
        });
    }
    if (res.status === 204 || res.status === 202) return {};
    const text = await res.text();
    let data = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch (_) {
        data = { rawText: text };
    }
    if (!res.ok) {
        throw new MailProviderError(data?.error?.message || `Microsoft Graph error (${res.status})`, "PROVIDER_ERROR", {
            status: res.status,
            raw: data
        });
    }
    return data;
}

function getMailboxPrefix(connection) {
    if (connection?.mailbox_type === "SHARED" && connection?.email_address) {
        return `/users/${encodeURIComponent(connection.email_address)}`;
    }
    return "/me";
}

async function validateConnection({ secrets, connection }) {
    const prefix = getMailboxPrefix(connection);
    const user = await graphFetch(secrets, prefix);
    return {
        valid: true,
        emailAddress: (user.mail || user.userPrincipalName || connection?.email_address || "").toLowerCase(),
        capabilities: PROVIDER_METADATA.microsoft_oauth.defaultCapabilities
    };
}

function mapGraphFolderRole(name = "") {
    const lower = String(name).toLowerCase();
    if (lower === "inbox") return "INBOX";
    if (lower === "sent items" || lower === "sent") return "SENT";
    if (lower === "drafts") return "DRAFTS";
    if (lower === "archive") return "ARCHIVE";
    if (lower === "junk email" || lower === "spam") return "SPAM";
    if (lower === "deleted items" || lower === "trash") return "TRASH";
    return "CUSTOM";
}

async function listFolders({ secrets, connection }) {
    const prefix = getMailboxPrefix(connection);
    const res = await graphFetch(secrets, `${prefix}/mailFolders?$top=50`);
    return (res.value || []).map((f) => ({
        externalId: f.id,
        name: f.displayName,
        systemRole: mapGraphFolderRole(f.displayName),
        parentExternalId: f.parentFolderId || null,
        unreadCount: f.unreadItemCount || 0,
        totalCount: f.totalItemCount || 0
    }));
}

function mapRecipients(arr = []) {
    return (arr || []).map((r) => ({
        name: r.emailAddress?.name || "",
        email: String(r.emailAddress?.address || "").toLowerCase()
    })).filter((r) => r.email);
}

function normalizeGraphMessage(m, connEmail) {
    const fromEmail = String(m.from?.emailAddress?.address || "").toLowerCase();
    const bodyHtml = m.body?.contentType === "html" ? sanitizeEmailHtml(m.body?.content || "") : "";
    const bodyText = m.body?.contentType === "text" ? m.body?.content || "" : buildPlainTextSnippet(bodyHtml, 5000);
    const headersObj = {};
    for (const h of m.internetMessageHeaders || []) {
        headersObj[String(h.name || "").toLowerCase()] = h.value;
    }

    return {
        externalMessageId: m.id,
        externalThreadId: m.conversationId || m.id,
        internetMessageId: m.internetMessageId || null,
        inReplyTo: headersObj["in-reply-to"] || null,
        referencesHeader: headersObj.references || null,
        direction: connEmail && fromEmail === connEmail.toLowerCase() ? "OUTBOUND" : "INBOUND",
        fromName: m.from?.emailAddress?.name || "",
        fromEmail,
        to: mapRecipients(m.toRecipients),
        cc: mapRecipients(m.ccRecipients),
        bcc: mapRecipients(m.bccRecipients),
        subject: m.subject || "(No Subject)",
        snippet: m.bodyPreview || buildPlainTextSnippet(bodyText, 220),
        bodyHtmlSanitized: bodyHtml,
        bodyText,
        isRead: Boolean(m.isRead),
        isStarred: m.flag?.flagStatus === "flagged",
        isDraft: Boolean(m.isDraft),
        isArchived: false,
        labels: m.categories || [],
        headers: {
            "auto-submitted": headersObj["auto-submitted"] || null,
            precedence: headersObj.precedence || null,
            "list-unsubscribe": headersObj["list-unsubscribe"] || null,
            "x-auto-response-suppress": headersObj["x-auto-response-suppress"] || null
        },
        deliveryMetadata: {
            providerMessageId: m.id,
            internetMessageId: m.internetMessageId || null,
            isDeliveryReceiptRequested: Boolean(m.isDeliveryReceiptRequested)
        },
        attachments: (m.attachments || []).map((a) => ({
            externalAttachmentId: a.id,
            filename: a.name || "attachment",
            mimeType: a.contentType || "application/octet-stream",
            sizeBytes: a.size || 0,
            isInline: Boolean(a.isInline),
            contentId: a.contentId || null
        })),
        receivedAt: m.receivedDateTime ? new Date(m.receivedDateTime) : new Date(),
        sentAt: m.sentDateTime ? new Date(m.sentDateTime) : new Date()
    };
}

async function syncMessages({ secrets, connection, cursor = null, syncWindowDays = 30, maxResults = 30 }) {
    const prefix = getMailboxPrefix(connection);
    const select =
        "id,conversationId,internetMessageId,subject,bodyPreview,body,from,toRecipients,ccRecipients,bccRecipients,isRead,isDraft,flag,categories,receivedDateTime,sentDateTime,hasAttachments,internetMessageHeaders";

    let url = cursor;
    if (!url) {
        const sinceIso = new Date(Date.now() - Math.max(1, syncWindowDays) * 86400000).toISOString();
        url = `${prefix}/mailFolders/inbox/messages/delta?$select=${select}&$filter=receivedDateTime ge ${sinceIso}&$top=${maxResults}`;
    }

    const res = await graphFetch(secrets, url);
    const nextCursor = res["@odata.deltaLink"] || res["@odata.nextLink"] || cursor;
    const messages = (res.value || []).map((m) => normalizeGraphMessage(m, connection.email_address));
    return { messages, nextCursor };
}

async function getMessage({ secrets, connection, externalMessageId }) {
    const prefix = getMailboxPrefix(connection);
    const m = await graphFetch(
        secrets,
        `${prefix}/messages/${encodeURIComponent(externalMessageId)}?$expand=attachments($select=id,name,contentType,size,isInline,contentId)`
    );
    return normalizeGraphMessage(m, connection.email_address);
}

async function getAttachment({ secrets, connection, externalMessageId, externalAttachmentId }) {
    const prefix = getMailboxPrefix(connection);
    const a = await graphFetch(
        secrets,
        `${prefix}/messages/${encodeURIComponent(externalMessageId)}/attachments/${encodeURIComponent(externalAttachmentId)}`
    );
    return Buffer.from(a.contentBytes || "", "base64");
}

function toGraphRecipients(list = []) {
    return (list || []).map((r) => ({ emailAddress: { address: r.email, name: r.name || r.email } }));
}

async function sendMessage({ secrets, connection, payload }) {
    const prefix = getMailboxPrefix(connection);
    await graphFetch(secrets, `${prefix}/sendMail`, {
        method: "POST",
        body: JSON.stringify({
            message: {
                subject: payload.subject || "",
                body: {
                    contentType: "HTML",
                    content: payload.html || payload.text || ""
                },
                toRecipients: toGraphRecipients(payload.to),
                ccRecipients: toGraphRecipients(payload.cc),
                bccRecipients: toGraphRecipients(payload.bcc)
            },
            saveToSentItems: true
        })
    });
    return {
        externalMessageId: `graph-${Date.now()}`,
        externalThreadId: payload.externalThreadId || null,
        deliveryMetadata: { acceptedAt: new Date().toISOString() }
    };
}

async function saveDraft({ secrets, connection, payload }) {
    const prefix = getMailboxPrefix(connection);
    const res = await graphFetch(secrets, `${prefix}/messages`, {
        method: "POST",
        body: JSON.stringify({
            subject: payload.subject || "",
            body: { contentType: "HTML", content: payload.html || payload.text || "" },
            toRecipients: toGraphRecipients(payload.to),
            ccRecipients: toGraphRecipients(payload.cc),
            bccRecipients: toGraphRecipients(payload.bcc)
        })
    });
    return { externalDraftId: res.id, externalMessageId: res.id };
}

async function updateMessageState({ secrets, connection, externalMessageId, isRead, isArchived, isStarred }) {
    const prefix = getMailboxPrefix(connection);
    const patch = {};
    if (typeof isRead === "boolean") patch.isRead = isRead;
    if (typeof isStarred === "boolean") patch.flag = { flagStatus: isStarred ? "flagged" : "notFlagged" };
    if (Object.keys(patch).length > 0) {
        await graphFetch(secrets, `${prefix}/messages/${encodeURIComponent(externalMessageId)}`, {
            method: "PATCH",
            body: JSON.stringify(patch)
        });
    }
    if (isArchived === true) {
        await graphFetch(secrets, `${prefix}/messages/${encodeURIComponent(externalMessageId)}/move`, {
            method: "POST",
            body: JSON.stringify({ destinationId: "archive" })
        });
    }
    return { updated: true };
}

async function getAutoReply({ secrets, connection }) {
    const prefix = getMailboxPrefix(connection);
    const settings = await graphFetch(secrets, `${prefix}/mailboxSettings/automaticRepliesSetting`);
    return {
        isEnabled: settings.status !== "disabled",
        bodyHtml: settings.internalReplyMessage || settings.externalReplyMessage || "",
        bodyText: buildPlainTextSnippet(settings.internalReplyMessage || settings.externalReplyMessage || "", 2000),
        startAt: settings.scheduledStartDateTime?.dateTime ? new Date(settings.scheduledStartDateTime.dateTime) : null,
        endAt: settings.scheduledEndDateTime?.dateTime ? new Date(settings.scheduledEndDateTime.dateTime) : null,
        audienceScope:
            settings.externalAudience === "none" ? "INTERNAL_ONLY" : "ALL"
    };
}

async function setAutoReply({ secrets, connection, config }) {
    const prefix = getMailboxPrefix(connection);
    const hasSchedule = Boolean(config.start_at && config.end_at);
    const status = !config.is_enabled ? "disabled" : hasSchedule ? "scheduled" : "alwaysEnabled";
    const body = config.body_html || config.body_text || "";
    const payload = {
        automaticRepliesSetting: {
            status,
            externalAudience: config.audience_scope === "INTERNAL_ONLY" ? "none" : "all",
            internalReplyMessage: config.audience_scope === "EXTERNAL_ONLY" ? "" : body,
            externalReplyMessage: config.audience_scope === "INTERNAL_ONLY" ? "" : body
        }
    };
    if (hasSchedule) {
        payload.automaticRepliesSetting.scheduledStartDateTime = {
            dateTime: new Date(config.start_at).toISOString().slice(0, 19),
            timeZone: config.timezone || "UTC"
        };
        payload.automaticRepliesSetting.scheduledEndDateTime = {
            dateTime: new Date(config.end_at).toISOString().slice(0, 19),
            timeZone: config.timezone || "UTC"
        };
    }
    await graphFetch(secrets, `${prefix}/mailboxSettings`, {
        method: "PATCH",
        body: JSON.stringify(payload)
    });
    return { synced: true, mode: "PROVIDER_NATIVE" };
}

async function syncDirectory({ secrets }) {
    const entries = [];
    try {
        const users = await graphFetch(secrets, "/users?$select=id,displayName,mail,userPrincipalName,department&$top=100");
        for (const u of users.value || []) {
            const email = (u.mail || u.userPrincipalName || "").toLowerCase();
            if (!email) continue;
            entries.push({
                entryType: "EMPLOYEE",
                externalId: u.id,
                displayName: u.displayName || email,
                emailAddress: email,
                description: u.department || null
            });
        }
        const groups = await graphFetch(secrets, "/groups?$select=id,displayName,mail,description,groupTypes&$top=100");
        for (const g of groups.value || []) {
            if (!g.mail) continue;
            entries.push({
                entryType: "DISTRIBUTION_LIST",
                externalId: g.id,
                displayName: g.displayName || g.mail,
                emailAddress: String(g.mail).toLowerCase(),
                description: g.description || null
            });
        }
    } catch (_) {
        // Requires Entra User.Read.All / Group.Read.All consent; skip gracefully
    }
    return entries;
}

module.exports = {
    providerKey: "microsoft_oauth",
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
