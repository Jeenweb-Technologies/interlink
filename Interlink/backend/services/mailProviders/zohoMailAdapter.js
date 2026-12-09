const {
    MailProviderError,
    PROVIDER_METADATA,
    sanitizeEmailHtml,
    parseRetryAfter,
    buildPlainTextSnippet
} = require("./adapterInterface.js");

function getZohoDomains(regionUrl) {
    const accounts = (regionUrl || process.env.ZOHO_ACCOUNTS_DOMAIN || "https://accounts.zoho.com").replace(/\/+$/, "");
    let mailBase = process.env.ZOHO_MAIL_API_BASE || "https://mail.zoho.com/api";
    if (accounts.endsWith(".in")) mailBase = "https://mail.zoho.in/api";
    else if (accounts.endsWith(".eu")) mailBase = "https://mail.zoho.eu/api";
    else if (accounts.endsWith(".com.au")) mailBase = "https://mail.zoho.com.au/api";
    return { accounts, mailBase };
}

function getOAuthConfig() {
    const clientId = process.env.ZOHO_CLIENT_ID;
    const clientSecret = process.env.ZOHO_CLIENT_SECRET;
    const backendUrl = (process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, "");
    const redirectUri = process.env.ZOHO_MAIL_REDIRECT_URI || `${backendUrl}/api/mail/oauth/callback`;
    return { clientId, clientSecret, redirectUri, ...getZohoDomains() };
}

function getAuthorizationUrl({ state }) {
    const { clientId, redirectUri, accounts } = getOAuthConfig();
    if (!clientId) {
        throw new MailProviderError(
            "Zoho Mail OAuth is not configured (missing ZOHO_CLIENT_ID in backend .env).",
            "OAUTH_NOT_CONFIGURED",
            { status: 400 }
        );
    }
    const params = new URLSearchParams({
        scope: PROVIDER_METADATA.zoho_oauth.recommendedScopes.join(","),
        client_id: clientId,
        response_type: "code",
        access_type: "offline",
        redirect_uri: redirectUri,
        prompt: "consent",
        state
    });
    return `${accounts}/oauth/v2/auth?${params.toString()}`;
}

async function exchangeCodeForTokens(code) {
    const { clientId, clientSecret, redirectUri, accounts, mailBase } = getOAuthConfig();
    if (!clientId || !clientSecret) {
        throw new MailProviderError("Zoho OAuth client credentials missing.", "OAUTH_NOT_CONFIGURED", { status: 400 });
    }
    const res = await fetch(`${accounts}/oauth/v2/token`, {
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
    if (!res.ok || data.error) {
        throw new MailProviderError(data.error || "Zoho token exchange failed", "AUTH_FAILED", { status: 400, raw: data });
    }

    const acctRes = await zohoFetch({ access_token: data.access_token, mailBase }, "/accounts");
    const primaryAccount = (acctRes.data || [])[0] || {};
    const email = (primaryAccount.primaryEmailAddress || primaryAccount.incomingUserName || "").toLowerCase();

    return {
        emailAddress: email,
        displayName: primaryAccount.displayName || email,
        secrets: {
            access_token: data.access_token,
            refresh_token: data.refresh_token || null,
            account_id: primaryAccount.accountId || null,
            zoid: primaryAccount.zoid || null,
            mail_base: mailBase,
            accounts_domain: accounts
        },
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : new Date(Date.now() + 3600000),
        grantedScopes: PROVIDER_METADATA.zoho_oauth.recommendedScopes
    };
}

async function refreshAccessToken(secrets) {
    const { clientId, clientSecret, accounts } = getOAuthConfig();
    const acctDomain = secrets?.accounts_domain || accounts;
    if (!secrets?.refresh_token) {
        throw new MailProviderError("No Zoho refresh token available.", "AUTH_REVOKED", { status: 401 });
    }
    const res = await fetch(`${acctDomain}/oauth/v2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            refresh_token: secrets.refresh_token,
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: "refresh_token"
        })
    });
    const data = await res.json();
    if (!res.ok || data.error) {
        throw new MailProviderError(data.error || "Zoho token refresh failed", "AUTH_REVOKED", { status: 401, raw: data });
    }
    return {
        secrets: { ...secrets, access_token: data.access_token },
        expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : new Date(Date.now() + 3600000)
    };
}

async function revokeTokens(secrets) {
    if (!secrets?.refresh_token) return;
    const { accounts } = getOAuthConfig();
    try {
        await fetch(`${secrets.accounts_domain || accounts}/oauth/v2/token/revoke?token=${encodeURIComponent(secrets.refresh_token)}`, {
            method: "POST"
        });
    } catch (_) {}
}

async function zohoFetch(secrets, path, options = {}) {
    const base = secrets.mail_base || getZohoDomains().mailBase;
    const url = path.startsWith("http") ? path : `${base}${path}`;
    const res = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Zoho-oauthtoken ${secrets.access_token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });
    if (res.status === 401) {
        throw new MailProviderError("Zoho OAuth token expired or revoked.", "AUTH_REVOKED", { status: 401 });
    }
    if (res.status === 429) {
        throw new MailProviderError("Zoho Mail API rate limit reached.", "RATE_LIMITED", {
            status: 429,
            retryAfterSeconds: parseRetryAfter(res.headers) || 60
        });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new MailProviderError(data?.data?.moreInfo || data?.status?.description || `Zoho Mail API error (${res.status})`, "PROVIDER_ERROR", {
            status: res.status,
            raw: data
        });
    }
    return data;
}

async function validateConnection({ secrets }) {
    const res = await zohoFetch(secrets, "/accounts");
    const acct = (res.data || [])[0];
    if (!acct) {
        throw new MailProviderError("No active Zoho Mail account found for token.", "PROVIDER_ERROR", { status: 404 });
    }
    return {
        valid: true,
        emailAddress: (acct.primaryEmailAddress || "").toLowerCase(),
        accountId: acct.accountId,
        capabilities: PROVIDER_METADATA.zoho_oauth.defaultCapabilities
    };
}

function mapZohoFolderRole(type = "", name = "") {
    const t = String(type || name).toLowerCase();
    if (t.includes("inbox")) return "INBOX";
    if (t.includes("sent")) return "SENT";
    if (t.includes("draft")) return "DRAFTS";
    if (t.includes("spam") || t.includes("junk")) return "SPAM";
    if (t.includes("trash")) return "TRASH";
    if (t.includes("archive")) return "ARCHIVE";
    return "CUSTOM";
}

async function listFolders({ secrets }) {
    const accountId = secrets.account_id;
    const res = await zohoFetch(secrets, `/accounts/${accountId}/folders`);
    return (res.data || []).map((f) => ({
        externalId: f.folderId,
        name: f.folderName,
        systemRole: mapZohoFolderRole(f.folderType, f.folderName),
        unreadCount: Number(f.unreadCount || 0),
        totalCount: Number(f.messageCount || 0)
    }));
}

async function syncMessages({ secrets, connection, maxResults = 30 }) {
    const accountId = secrets.account_id;
    const res = await zohoFetch(secrets, `/accounts/${accountId}/messages/view?limit=${maxResults}`);
    const list = res.data || [];
    const messages = list.map((m) => ({
        externalMessageId: String(m.messageId),
        externalThreadId: String(m.threadId || m.messageId),
        internetMessageId: m.messageIdHeader || null,
        direction: m.folderId === "Sent" ? "OUTBOUND" : "INBOUND",
        fromName: m.sender || "",
        fromEmail: String(m.fromAddress || "").toLowerCase(),
        to: m.toAddress ? [{ name: "", email: String(m.toAddress).toLowerCase() }] : [],
        cc: m.ccAddress ? [{ name: "", email: String(m.ccAddress).toLowerCase() }] : [],
        bcc: [],
        subject: m.subject || "(No Subject)",
        snippet: m.summary || "",
        bodyHtmlSanitized: "",
        bodyText: m.summary || "",
        isRead: String(m.status || "") === "1" || m.status === 1,
        isStarred: Boolean(m.isStarred),
        isDraft: false,
        isArchived: false,
        labels: [],
        headers: {},
        deliveryMetadata: { providerMessageId: String(m.messageId) },
        attachments: [],
        receivedAt: m.receivedTime ? new Date(Number(m.receivedTime)) : new Date(),
        sentAt: m.sentDateInGMT ? new Date(Number(m.sentDateInGMT)) : new Date()
    }));
    return { messages, nextCursor: String(Date.now()) };
}

async function getMessage({ secrets, externalMessageId }) {
    const accountId = secrets.account_id;
    const content = await zohoFetch(secrets, `/accounts/${accountId}/messages/${externalMessageId}/content`);
    const html = sanitizeEmailHtml(content?.data?.content || "");
    return {
        externalMessageId: String(externalMessageId),
        bodyHtmlSanitized: html,
        bodyText: buildPlainTextSnippet(html, 8000),
        attachments: []
    };
}

async function sendMessage({ secrets, connection, payload }) {
    const accountId = secrets.account_id;
    const fmt = (arr = []) => arr.map((a) => a.email).join(",");
    const res = await zohoFetch(secrets, `/accounts/${accountId}/messages`, {
        method: "POST",
        body: JSON.stringify({
            fromAddress: connection.email_address,
            toAddress: fmt(payload.to),
            ccAddress: fmt(payload.cc),
            bccAddress: fmt(payload.bcc),
            subject: payload.subject || "",
            content: payload.html || payload.text || "",
            mailFormat: "html"
        })
    });
    return {
        externalMessageId: String(res?.data?.messageId || `zoho-${Date.now()}`),
        deliveryMetadata: { providerMessageId: res?.data?.messageId || null }
    };
}

async function updateMessageState({ secrets, externalMessageId, isRead }) {
    const accountId = secrets.account_id;
    if (typeof isRead === "boolean") {
        await zohoFetch(secrets, `/accounts/${accountId}/updatemessage`, {
            method: "PUT",
            body: JSON.stringify({
                mode: isRead ? "markAsRead" : "markAsUnread",
                messageId: [externalMessageId]
            })
        });
    }
    return { updated: true };
}

async function syncDirectory({ secrets }) {
    if (!secrets?.zoid) return [];
    const entries = [];
    try {
        const res = await zohoFetch(secrets, `/organization/${secrets.zoid}/accounts`);
        for (const u of res.data || []) {
            if (!u.primaryEmailAddress) continue;
            entries.push({
                entryType: "EMPLOYEE",
                externalId: u.accountId,
                displayName: u.displayName || u.primaryEmailAddress,
                emailAddress: String(u.primaryEmailAddress).toLowerCase()
            });
        }
    } catch (_) {}
    return entries;
}

module.exports = {
    providerKey: "zoho_oauth",
    getAuthorizationUrl,
    exchangeCodeForTokens,
    refreshAccessToken,
    revokeTokens,
    validateConnection,
    listFolders,
    syncMessages,
    getMessage,
    sendMessage,
    updateMessageState,
    syncDirectory
};
