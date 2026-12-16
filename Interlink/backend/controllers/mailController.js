const db = require("../config/db.js");
const { getIO } = require("../socket.js");
const {
    safeJsonParse,
    getOrCreateTenantPolicy,
    logMailActivity,
    getConnectionWithAccess
} = require("../models/mailModel.js");
const {
    encryptSecret,
    decryptSecret,
    signOAuthState,
    verifyOAuthState,
    CURRENT_KEY_VERSION
} = require("../services/secretCryptoService.js");
const {
    getAdapter,
    getConnectionRuntimeContext,
    isMailDummyMode,
    PROVIDER_METADATA
} = require("../services/mailProviders/providerFactory.js");
const { sanitizeEmailHtml, buildPlainTextSnippet } = require("../services/mailProviders/adapterInterface.js");
const { syncConnection } = require("../services/mailSyncService.js");
const { evaluateOutboundCcBccRules, normalizeAddrList } = require("../services/mailRuleEngineService.js");
const { syncCompanyMailDirectory, listDirectoryEntries } = require("../services/mailDirectoryService.js");
const {
    suggestKbArticlesForEmail,
    confirmCreateTaskFromEmail,
    confirmCreateTicketFromEmail,
    confirmCreateKbDraftFromEmail
} = require("../services/mailCrossModuleService.js");

function maskConnection(conn) {
    return {
        id: conn.id,
        organization_id: conn.organization_id,
        company_id: conn.company_id,
        owner_user_id: conn.owner_user_id,
        owner_name: conn.owner_name || null,
        mailbox_type: conn.mailbox_type,
        provider_type: conn.provider_type,
        email_address: conn.email_address,
        display_name: conn.display_name,
        auth_method: conn.auth_method,
        token_expires_at: conn.token_expires_at,
        granted_scopes: safeJsonParse(conn.granted_scopes_json, []),
        capabilities: safeJsonParse(conn.capabilities_json, PROVIDER_METADATA[conn.provider_type]?.defaultCapabilities || {}),
        imap_smtp_config: safeJsonParse(conn.imap_smtp_config_json, null),
        status: conn.status,
        indexing_opt_in: Boolean(conn.indexing_opt_in),
        sync_frequency_minutes: conn.sync_frequency_minutes,
        last_sync_at: conn.last_sync_at,
        next_sync_at: conn.next_sync_at,
        backoff_until: conn.backoff_until,
        last_error_code: conn.last_error_code,
        last_error_message: conn.last_error_message,
        consent_acknowledged_at: conn.consent_acknowledged_at,
        created_at: conn.created_at,
        updated_at: conn.updated_at,
        access_role: conn.access_role || "OWNER"
    };
}

// ─── 1. Provider Metadata & Capability Matrix ────────────────────────────────
exports.getProviderCatalog = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const policy = await getOrCreateTenantPolicy(tenantId, companyId);
        return res.json({
            success: true,
            providers: Object.values(PROVIDER_METADATA),
            policy
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 2. Mailbox Connections Lifecycle (MAIL-04) ──────────────────────────────
exports.listConnections = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const userId = req.user.id;
        const role = String(req.user.role || "").toLowerCase();
        const isAdmin = role === "admin" || role === "super admin" || role === "super_admin" || role === "developer";

        const [rows] = await db.execute(
            `SELECT mc.*, u.name AS owner_name,
                    mcm.access_role AS member_role
             FROM mail_connections mc
             LEFT JOIN users u ON mc.owner_user_id = u.id
             LEFT JOIN mail_connection_members mcm ON mcm.connection_id = mc.id AND mcm.user_id = ?
             WHERE mc.organization_id = ? AND mc.company_id = ? AND mc.deleted_at IS NULL
               AND (
                   mc.owner_user_id = ?
                   OR mcm.user_id IS NOT NULL
                   OR (mc.mailbox_type = 'SHARED' AND ? = 1)
               )
             ORDER BY mc.mailbox_type DESC, mc.created_at DESC`,
            [userId, tenantId, companyId, userId, isAdmin ? 1 : 0]
        );

        const connections = rows.map((r) =>
            maskConnection({
                ...r,
                access_role:
                    Number(r.owner_user_id) === Number(userId)
                        ? "OWNER"
                        : r.member_role || (isAdmin && r.mailbox_type === "SHARED" ? "ADMIN" : "READ_ONLY")
            })
        );

        const policy = await getOrCreateTenantPolicy(tenantId, companyId);
        return res.json({ success: true, connections, policy });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.startOAuthConnection = async (req, res) => {
    try {
        const { provider } = req.params;
        const { mailboxType = "PERSONAL", includeDirectoryScopes = false, includeSharedScopes = false, indexingOptIn = false } = req.body || {};
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const policy = await getOrCreateTenantPolicy(tenantId, companyId);
        if (!policy.allowed_providers.includes(provider)) {
            return res.status(403).json({ success: false, message: `Provider '${provider}' is disabled by tenant policy.` });
        }

        const adapter = getAdapter(provider);
        if (typeof adapter.getAuthorizationUrl !== "function") {
            return res.status(400).json({ success: false, message: "OAuth is not supported for this provider." });
        }

        const state = signOAuthState({
            provider,
            userId: req.user.id,
            organizationId: tenantId,
            companyId,
            mailboxType: mailboxType === "SHARED" ? "SHARED" : "PERSONAL",
            indexingOptIn: Boolean(indexingOptIn),
            returnPath: "/mail/connections"
        });

        // In dummy mode (or when OAuth client ID is not configured), return simulated local callback
        const hasEnvClient =
            (provider === "google_oauth" && process.env.GOOGLE_CLIENT_ID) ||
            (provider === "microsoft_oauth" && process.env.MS_CLIENT_ID) ||
            (provider === "zoho_oauth" && process.env.ZOHO_CLIENT_ID);

        if (isMailDummyMode() || !hasEnvClient) {
            const backendUrl = (
                process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`
            ).replace(/\/+$/, "");
            const authUrl = `${backendUrl}/api/mail/oauth/callback?code=dummy_oauth_code&state=${encodeURIComponent(state)}`;
            return res.json({ success: true, authUrl, dummy: true });
        }

        const authUrl = adapter.getAuthorizationUrl({
            state,
            includeDirectoryScopes: Boolean(includeDirectoryScopes),
            includeSharedScopes: Boolean(includeSharedScopes),
            loginHint: req.user.email || ""
        });

        return res.json({ success: true, authUrl });
    } catch (err) {
        return res.status(err.status || 500).json({ success: false, code: err.code, message: err.message });
    }
};

exports.handleOAuthCallback = async (req, res) => {
    const { resolveTenantFrontendOrigin } = require("../utils/tenantSlug.js");
    const frontendBase = resolveTenantFrontendOrigin(req);
    try {
        const { code, state, error } = req.query;
        if (error) {
            return res.redirect(`${frontendBase}/mail/connections?oauthError=${encodeURIComponent(String(error))}`);
        }
        const payload = verifyOAuthState(String(state || ""));
        const adapter = getAdapter(payload.provider);
        let tokenRes;
        if (String(code || "") === "dummy_oauth_code" || isMailDummyMode()) {
            const [uRows] = await db.execute("SELECT name, email FROM users WHERE id = ? LIMIT 1", [payload.userId]);
            const baseEmail = uRows[0]?.email || `demo.${payload.provider.replace("_oauth", "")}@interlink.local`;
            const displayName = uRows[0]?.name || baseEmail;
            tokenRes = {
                emailAddress: String(baseEmail).trim().toLowerCase(),
                displayName,
                secrets: {
                    is_dummy: true,
                    access_token: `dummy_access_${Date.now()}`,
                    refresh_token: `dummy_refresh_${Date.now()}`
                },
                expiresAt: new Date(Date.now() + 3600 * 1000),
                grantedScopes: PROVIDER_METADATA[payload.provider]?.recommendedScopes || []
            };
        } else {
            tokenRes = await adapter.exchangeCodeForTokens(String(code || ""));
        }
        const encrypted = encryptSecret(tokenRes.secrets, CURRENT_KEY_VERSION);
        const capabilities = PROVIDER_METADATA[payload.provider]?.defaultCapabilities || {};

        const [existing] = await db.execute(
            `SELECT id FROM mail_connections
             WHERE organization_id = ? AND company_id = ? AND email_address = ? AND deleted_at IS NULL
             LIMIT 1`,
            [payload.organizationId, payload.companyId, tokenRes.emailAddress]
        );

        let connectionId;
        if (existing.length > 0) {
            connectionId = existing[0].id;
            await db.execute(
                `UPDATE mail_connections
                 SET encrypted_secrets_json = ?, secret_key_version = ?, token_expires_at = ?,
                     granted_scopes_json = ?, capabilities_json = ?, status = 'CONNECTED',
                     last_error_code = NULL, last_error_message = NULL, consent_acknowledged_at = NOW()
                 WHERE id = ?`,
                [
                    encrypted,
                    CURRENT_KEY_VERSION,
                    tokenRes.expiresAt,
                    JSON.stringify(tokenRes.grantedScopes || []),
                    JSON.stringify(capabilities),
                    connectionId
                ]
            );
        } else {
            const [ins] = await db.execute(
                `INSERT INTO mail_connections (
                    organization_id, company_id, owner_user_id, mailbox_type, provider_type,
                    email_address, display_name, auth_method, encrypted_secrets_json, secret_key_version,
                    token_expires_at, granted_scopes_json, capabilities_json, status,
                    indexing_opt_in, consent_acknowledged_at, created_by
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OAUTH2', ?, ?, ?, ?, ?, 'CONNECTED', ?, NOW(), ?)`,
                [
                    payload.organizationId,
                    payload.companyId,
                    payload.mailboxType === "SHARED" ? null : payload.userId,
                    payload.mailboxType,
                    payload.provider,
                    tokenRes.emailAddress,
                    tokenRes.displayName,
                    encrypted,
                    CURRENT_KEY_VERSION,
                    tokenRes.expiresAt,
                    JSON.stringify(tokenRes.grantedScopes || []),
                    JSON.stringify(capabilities),
                    payload.indexingOptIn ? 1 : 0,
                    payload.userId
                ]
            );
            connectionId = ins.insertId;
            await db.execute(
                "INSERT IGNORE INTO mail_connection_members (connection_id, user_id, access_role, granted_by) VALUES (?, ?, 'OWNER', ?)",
                [connectionId, payload.userId, payload.userId]
            );
        }

        await logMailActivity({
            organizationId: payload.organizationId,
            companyId: payload.companyId,
            connectionId,
            actorUserId: payload.userId,
            eventCategory: "CONNECTION",
            severity: "INFO",
            eventCode: "OAUTH_CONNECTED",
            summary: `Connected ${payload.provider} mailbox ${tokenRes.emailAddress}.`
        });

        // Kick off initial background sync
        syncConnection(connectionId, { io: getIO(), actorUserId: payload.userId, manual: true }).catch(() => {});

        return res.redirect(`${frontendBase}/mail/connections?connected=${connectionId}`);
    } catch (err) {
        return res.redirect(`${frontendBase}/mail/connections?oauthError=${encodeURIComponent(err.message)}`);
    }
};

exports.createImapConnection = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const policy = await getOrCreateTenantPolicy(tenantId, companyId);

        const {
            providerType = "cpanel_imap",
            mailboxType = "PERSONAL",
            emailAddress,
            displayName,
            imapHost,
            imapPort = 993,
            imapSecure = true,
            imapUser,
            smtpHost,
            smtpPort = 465,
            smtpSecure = true,
            smtpUser,
            password,
            smtpPassword,
            indexingOptIn = false,
            syncFrequencyMinutes = 5
        } = req.body || {};

        if (!["cpanel_imap", "generic_imap"].includes(providerType)) {
            return res.status(400).json({ success: false, message: "Invalid IMAP provider type." });
        }
        if (!policy.allow_imap_fallback || !policy.allowed_providers.includes(providerType)) {
            return res.status(403).json({ success: false, message: "IMAP/SMTP connections are disabled by tenant policy." });
        }
        if (!emailAddress || (!isMailDummyMode() && (!imapHost || !password))) {
            return res.status(400).json({ success: false, message: "Email address, IMAP host, and password/app-password are required." });
        }

        const cleanEmail = String(emailAddress).trim().toLowerCase();
        const config = {
            emailAddress: cleanEmail,
            imapHost: String(imapHost || `mail.${cleanEmail.split("@")[1] || "example.com"}`).trim(),
            imapPort: Number(imapPort) || 993,
            imapSecure: Boolean(imapSecure),
            imapUser: String(imapUser || cleanEmail).trim(),
            smtpHost: String(smtpHost || imapHost || `mail.${cleanEmail.split("@")[1] || "example.com"}`).trim(),
            smtpPort: Number(smtpPort) || 465,
            smtpSecure: Boolean(smtpSecure),
            smtpUser: String(smtpUser || imapUser || cleanEmail).trim()
        };
        const secrets = {
            is_dummy: isMailDummyMode(),
            password: String(password || "dummy-password"),
            smtpPassword: smtpPassword ? String(smtpPassword) : String(password || "dummy-password")
        };

        const capabilities =
            PROVIDER_METADATA[providerType]?.defaultCapabilities || PROVIDER_METADATA.generic_imap.defaultCapabilities;
        let validation = { valid: true, capabilities };
        if (!isMailDummyMode()) {
            const adapter = getAdapter(providerType);
            validation = await adapter.validateConnection({ config, secrets, providerType });
        }

        const encryptedSecrets = encryptSecret(secrets, CURRENT_KEY_VERSION);
        const [ins] = await db.execute(
            `INSERT INTO mail_connections (
                organization_id, company_id, owner_user_id, mailbox_type, provider_type,
                email_address, display_name, auth_method, encrypted_secrets_json, secret_key_version,
                granted_scopes_json, capabilities_json, imap_smtp_config_json, status,
                indexing_opt_in, sync_frequency_minutes, consent_acknowledged_at, created_by
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CREDENTIALS', ?, ?, ?, ?, ?, 'CONNECTED', ?, ?, NOW(), ?)`,
            [
                tenantId,
                companyId,
                mailboxType === "SHARED" ? null : req.user.id,
                mailboxType === "SHARED" ? "SHARED" : "PERSONAL",
                providerType,
                cleanEmail,
                displayName || cleanEmail,
                encryptedSecrets,
                CURRENT_KEY_VERSION,
                JSON.stringify(["imap", "smtp"]),
                JSON.stringify(validation.capabilities),
                JSON.stringify(config),
                indexingOptIn ? 1 : 0,
                Math.max(1, Number(syncFrequencyMinutes) || 5),
                req.user.id
            ]
        );
        const connectionId = ins.insertId;
        await db.execute(
            "INSERT IGNORE INTO mail_connection_members (connection_id, user_id, access_role, granted_by) VALUES (?, ?, 'OWNER', ?)",
            [connectionId, req.user.id, req.user.id]
        );

        await logMailActivity({
            organizationId: tenantId,
            companyId,
            connectionId,
            actorUserId: req.user.id,
            eventCategory: "CONNECTION",
            severity: "INFO",
            eventCode: "IMAP_CONNECTED",
            summary: `Connected ${providerType} mailbox ${cleanEmail} (credentials encrypted with AES-256-GCM).`
        });

        const [connRows] = await db.execute("SELECT * FROM mail_connections WHERE id = ?", [connectionId]);
        syncConnection(connectionId, { io: getIO(), actorUserId: req.user.id, manual: true }).catch(() => {});

        return res.status(201).json({ success: true, connection: maskConnection(connRows[0]) });
    } catch (err) {
        return res.status(err.status || 400).json({ success: false, code: err.code, message: err.message });
    }
};

exports.validateConnection = async (req, res) => {
    try {
        const access = await getConnectionWithAccess(req.params.id, req.user, "manage");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const ctx = await getConnectionRuntimeContext(access.conn);
        const validation = await ctx.adapter.validateConnection({
            config: ctx.config,
            secrets: ctx.secrets,
            connection: access.conn,
            providerType: access.conn.provider_type
        });

        await db.execute(
            `UPDATE mail_connections SET status = 'CONNECTED', capabilities_json = ?, last_error_code = NULL, last_error_message = NULL WHERE id = ?`,
            [JSON.stringify(validation.capabilities || ctx.capabilities), access.conn.id]
        );

        await logMailActivity({
            organizationId: access.conn.organization_id,
            companyId: access.conn.company_id,
            connectionId: access.conn.id,
            actorUserId: req.user.id,
            eventCategory: "CONNECTION",
            severity: "INFO",
            eventCode: "CONNECTION_VALIDATED",
            summary: `Validated connection health for ${access.conn.email_address}.`
        });

        return res.json({ success: true, valid: true, capabilities: validation.capabilities || ctx.capabilities });
    } catch (err) {
        await db.execute(
            `UPDATE mail_connections SET status = ?, last_error_code = ?, last_error_message = ? WHERE id = ?`,
            [err.status === 401 ? "TOKEN_REVOKED" : "ERROR", err.code || "VALIDATION_FAILED", err.message, req.params.id]
        ).catch(() => {});
        return res.status(err.status || 400).json({ success: false, code: err.code, message: err.message });
    }
};

exports.renewConnectionToken = async (req, res) => {
    try {
        const access = await getConnectionWithAccess(req.params.id, req.user, "manage");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        if (access.conn.auth_method !== "OAUTH2") {
            return res.status(400).json({ success: false, message: "Credential-based IMAP connections do not use OAuth tokens." });
        }

        const ctx = await getConnectionRuntimeContext(access.conn, { forceRefresh: true });
        await logMailActivity({
            organizationId: access.conn.organization_id,
            companyId: access.conn.company_id,
            connectionId: access.conn.id,
            actorUserId: req.user.id,
            eventCategory: "CONNECTION",
            severity: "INFO",
            eventCode: "TOKEN_RENEWED",
            summary: `Manually renewed OAuth token for ${access.conn.email_address}.`
        });

        return res.json({ success: true, message: "OAuth token renewed successfully.", capabilities: ctx.capabilities });
    } catch (err) {
        return res.status(err.status || 400).json({ success: false, code: err.code, message: err.message });
    }
};

exports.updateConnectionSettings = async (req, res) => {
    try {
        const access = await getConnectionWithAccess(req.params.id, req.user, "manage");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const { displayName, indexingOptIn, syncFrequencyMinutes, mailboxType } = req.body || {};
        const updates = [];
        const params = [];

        if (displayName !== undefined) {
            updates.push("display_name = ?");
            params.push(String(displayName).trim());
        }
        if (indexingOptIn !== undefined) {
            updates.push("indexing_opt_in = ?");
            params.push(indexingOptIn ? 1 : 0);
            if (!indexingOptIn) {
                // Immediately scrub indexed message bodies when user opts out
                await db.execute(
                    `UPDATE mail_messages SET body_html_sanitized = NULL, body_text = NULL, snippet = NULL, is_indexed = 0 WHERE connection_id = ?`,
                    [access.conn.id]
                );
            }
        }
        if (syncFrequencyMinutes !== undefined) {
            updates.push("sync_frequency_minutes = ?");
            params.push(Math.max(1, Math.min(1440, Number(syncFrequencyMinutes) || 5)));
        }
        if (mailboxType && ["PERSONAL", "SHARED"].includes(mailboxType)) {
            updates.push("mailbox_type = ?");
            params.push(mailboxType);
        }

        if (updates.length > 0) {
            params.push(access.conn.id);
            await db.execute(`UPDATE mail_connections SET ${updates.join(", ")} WHERE id = ?`, params);
        }

        const [rows] = await db.execute("SELECT * FROM mail_connections WHERE id = ?", [access.conn.id]);
        return res.json({ success: true, connection: maskConnection(rows[0]) });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.triggerConnectionSync = async (req, res) => {
    try {
        const access = await getConnectionWithAccess(req.params.id, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const result = await syncConnection(access.conn.id, { io: getIO(), actorUserId: req.user.id, manual: true });
        return res.json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.disconnectConnection = async (req, res) => {
    try {
        const access = await getConnectionWithAccess(req.params.id, req.user, "manage");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        try {
            const adapter = getAdapter(access.conn.provider_type);
            if (typeof adapter.revokeTokens === "function") {
                const secrets = decryptSecret(access.conn.encrypted_secrets_json);
                await adapter.revokeTokens(secrets);
            }
        } catch (_) {}

        await db.execute(
            `UPDATE mail_connections
             SET status = 'DISCONNECTED', encrypted_secrets_json = NULL, deleted_at = NOW()
             WHERE id = ?`,
            [access.conn.id]
        );

        await logMailActivity({
            organizationId: access.conn.organization_id,
            companyId: access.conn.company_id,
            connectionId: access.conn.id,
            actorUserId: req.user.id,
            eventCategory: "CONNECTION",
            severity: "INFO",
            eventCode: "MAILBOX_DISCONNECTED",
            summary: `Disconnected mailbox ${access.conn.email_address} and purged encrypted credentials.`
        });

        return res.json({ success: true, message: "Mailbox disconnected and secrets purged." });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateConnectionMembers = async (req, res) => {
    try {
        const access = await getConnectionWithAccess(req.params.id, req.user, "manage");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const members = Array.isArray(req.body?.members) ? req.body.members : [];
        await db.execute("DELETE FROM mail_connection_members WHERE connection_id = ? AND access_role <> 'OWNER'", [access.conn.id]);
        for (const m of members) {
            if (!m.user_id) continue;
            const role = ["OWNER", "DELEGATE_SEND", "READ_ONLY"].includes(m.access_role) ? m.access_role : "READ_ONLY";
            await db.execute(
                `INSERT INTO mail_connection_members (connection_id, user_id, access_role, granted_by)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE access_role = VALUES(access_role)`,
                [access.conn.id, Number(m.user_id), role, req.user.id]
            );
        }

        const [rows] = await db.execute(
            `SELECT mcm.*, u.name, u.email FROM mail_connection_members mcm JOIN users u ON u.id = mcm.user_id WHERE mcm.connection_id = ?`,
            [access.conn.id]
        );
        return res.json({ success: true, members: rows });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 3. Unified Mailbox, Folders, Messages, Detail & Compose (MAIL-01..03) ───
exports.listFolders = async (req, res) => {
    try {
        const { connectionId } = req.query;
        if (!connectionId) return res.status(400).json({ success: false, message: "connectionId is required" });
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [folders] = await db.execute(
            `SELECT * FROM mail_folders WHERE connection_id = ? ORDER BY FIELD(system_role, 'INBOX', 'SENT', 'DRAFTS', 'ARCHIVE', 'SPAM', 'TRASH', 'CUSTOM'), name ASC`,
            [connectionId]
        );
        return res.json({ success: true, folders });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.listMessages = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const userId = req.user.id;
        const { connectionId, folderRole = "INBOX", q = "", unreadOnly = "", limit = 50 } = req.query;

        const role = String(req.user.role || "").toLowerCase();
        const isAdmin = role === "admin" || role === "super admin" || role === "super_admin" || role === "developer";

        // Determine accessible connection IDs
        const [connRows] = await db.execute(
            `SELECT mc.id FROM mail_connections mc
             LEFT JOIN mail_connection_members mcm ON mcm.connection_id = mc.id AND mcm.user_id = ?
             WHERE mc.organization_id = ? AND mc.company_id = ? AND mc.deleted_at IS NULL
               AND (mc.owner_user_id = ? OR mcm.user_id IS NOT NULL OR (mc.mailbox_type = 'SHARED' AND ? = 1))`,
            [userId, tenantId, companyId, userId, isAdmin ? 1 : 0]
        );
        const allowedIds = connRows.map((c) => c.id);
        if (allowedIds.length === 0) {
            return res.json({ success: true, messages: [] });
        }

        const targetIds = connectionId && allowedIds.includes(Number(connectionId)) ? [Number(connectionId)] : allowedIds;
        const placeholders = targetIds.map(() => "?").join(",");

        let sql = `
            SELECT mm.id, mm.connection_id, mm.thread_id, mm.folder_id, mm.external_message_id,
                   mm.direction, mm.from_name, mm.from_email, mm.to_json, mm.cc_json,
                   mm.subject, mm.snippet, mm.is_indexed, mm.is_read, mm.is_starred,
                   mm.is_draft, mm.is_archived, mm.has_attachments, mm.labels_json,
                   mm.sent_at, mm.received_at,
                   mc.email_address AS mailbox_email, mc.provider_type,
                   mf.system_role AS folder_role, mf.name AS folder_name
            FROM mail_messages mm
            JOIN mail_connections mc ON mc.id = mm.connection_id
            LEFT JOIN mail_folders mf ON mf.id = mm.folder_id
            WHERE mm.connection_id IN (${placeholders})
        `;
        const params = [...targetIds];

        if (folderRole === "SENT") {
            sql += " AND (mm.direction = 'OUTBOUND' OR mf.system_role = 'SENT') AND mm.is_draft = 0";
        } else if (folderRole === "DRAFTS") {
            sql += " AND mm.is_draft = 1";
        } else if (folderRole === "ARCHIVE") {
            sql += " AND mm.is_archived = 1";
        } else if (folderRole === "STARRED") {
            sql += " AND mm.is_starred = 1";
        } else if (folderRole === "INBOX") {
            sql += " AND mm.direction = 'INBOUND' AND mm.is_archived = 0 AND mm.is_draft = 0";
        }

        if (unreadOnly === "true" || unreadOnly === "1") {
            sql += " AND mm.is_read = 0";
        }
        if (q && q.trim()) {
            const term = `%${q.trim()}%`;
            sql += " AND (mm.subject LIKE ? OR mm.from_email LIKE ? OR mm.from_name LIKE ? OR mm.snippet LIKE ?)";
            params.push(term, term, term, term);
        }

        sql += ` ORDER BY COALESCE(mm.received_at, mm.sent_at) DESC LIMIT ${Math.min(100, Math.max(1, Number(limit) || 50))}`;

        const [rows] = await db.execute(sql, params);
        const messages = rows.map((r) => ({
            ...r,
            to: safeJsonParse(r.to_json, []),
            cc: safeJsonParse(r.cc_json, []),
            labels: safeJsonParse(r.labels_json, []),
            is_read: Boolean(r.is_read),
            is_starred: Boolean(r.is_starred),
            is_draft: Boolean(r.is_draft),
            is_archived: Boolean(r.is_archived),
            has_attachments: Boolean(r.has_attachments),
            is_indexed: Boolean(r.is_indexed)
        }));

        return res.json({ success: true, messages });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getMessageDetail = async (req, res) => {
    try {
        const { connectionId, messageId } = req.params;
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [rows] = await db.execute(
            `SELECT * FROM mail_messages WHERE connection_id = ? AND (id = ? OR external_message_id = ?) LIMIT 1`,
            [connectionId, isNaN(Number(messageId)) ? -1 : Number(messageId), messageId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Message not found." });

        const msg = rows[0];
        let bodyHtml = msg.body_html_sanitized;
        let bodyText = msg.body_text;
        let fetchedLive = false;

        // If indexing was metadata-only or expired, fetch body on-demand from provider
        if (!bodyHtml && !bodyText && typeof getAdapter(access.conn.provider_type).getMessage === "function") {
            try {
                const ctx = await getConnectionRuntimeContext(access.conn);
                const live = await ctx.adapter.getMessage({
                    config: ctx.config,
                    secrets: ctx.secrets,
                    connection: access.conn,
                    externalMessageId: msg.external_message_id
                });
                bodyHtml = sanitizeEmailHtml(live.bodyHtmlSanitized || "");
                bodyText = live.bodyText || "";
                fetchedLive = true;
            } catch (fetchErr) {
                // Keep metadata readable even if provider fetch fails transiently
            }
        }

        const [attachments] = await db.execute("SELECT * FROM mail_attachments WHERE message_id = ?", [msg.id]);
        const [actionLinks] = await db.execute(
            "SELECT * FROM mail_action_links WHERE connection_id = ? AND external_message_id = ? ORDER BY created_at DESC",
            [connectionId, msg.external_message_id]
        );

        return res.json({
            success: true,
            message: {
                ...msg,
                to: safeJsonParse(msg.to_json, []),
                cc: safeJsonParse(msg.cc_json, []),
                bcc: safeJsonParse(msg.bcc_json, []),
                labels: safeJsonParse(msg.labels_json, []),
                headers: safeJsonParse(msg.headers_json, {}),
                delivery_metadata: safeJsonParse(msg.delivery_metadata_json, {}),
                body_html_sanitized: bodyHtml || "",
                body_text: bodyText || "",
                fetched_live: fetchedLive,
                attachments,
                action_links: actionLinks
            },
            capabilities: safeJsonParse(access.conn.capabilities_json, {})
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.downloadAttachment = async (req, res) => {
    try {
        const { connectionId, messageId, attachmentId } = req.params;
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [attRows] = await db.execute(
            `SELECT a.*, m.external_message_id FROM mail_attachments a
             JOIN mail_messages m ON m.id = a.message_id
             WHERE m.connection_id = ? AND m.id = ? AND a.id = ? LIMIT 1`,
            [connectionId, messageId, attachmentId]
        );
        if (attRows.length === 0) return res.status(404).json({ success: false, message: "Attachment not found." });
        const att = attRows[0];

        const ctx = await getConnectionRuntimeContext(access.conn);
        if (typeof ctx.adapter.getAttachment !== "function") {
            return res.status(400).json({ success: false, message: "Attachment download unsupported for this provider." });
        }
        const buf = await ctx.adapter.getAttachment({
            config: ctx.config,
            secrets: ctx.secrets,
            connection: access.conn,
            externalMessageId: att.external_message_id,
            externalAttachmentId: att.external_attachment_id
        });
        res.setHeader("Content-Type", att.mime_type || "application/octet-stream");
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(att.filename)}"`);
        return res.send(buf);
    } catch (err) {
        return res.status(err.status || 500).json({ success: false, message: err.message });
    }
};

exports.sendMessage = async (req, res) => {
    try {
        const { connectionId, to = [], cc = [], bcc = [], subject = "", html = "", text = "", inReplyTo = null, references = null, externalThreadId = null } = req.body || {};
        if (!connectionId) return res.status(400).json({ success: false, message: "connectionId is required." });

        const access = await getConnectionWithAccess(connectionId, req.user, "send");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const toList = normalizeAddrList(to);
        if (toList.length === 0) {
            return res.status(400).json({ success: false, message: "At least one valid recipient in 'To' is required." });
        }

        // Evaluate approved Automatic CC/BCC Rules (non-dry-run)
        const ruleEval = await evaluateOutboundCcBccRules({
            organizationId: access.conn.organization_id,
            companyId: access.conn.company_id,
            connection: access.conn,
            userId: req.user.id,
            departmentId: req.user.department_id || null,
            draft: {
                fromEmail: access.conn.email_address,
                to: toList,
                cc: normalizeAddrList(cc),
                bcc: normalizeAddrList(bcc),
                subject,
                hasAttachments: Array.isArray(req.files) && req.files.length > 0
            },
            dryRun: false
        });

        const ctx = await getConnectionRuntimeContext(access.conn);
        const sendResult = await ctx.adapter.sendMessage({
            config: ctx.config,
            secrets: ctx.secrets,
            connection: access.conn,
            payload: {
                to: toList,
                cc: ruleEval.finalCc,
                bcc: ruleEval.finalBcc,
                subject,
                html,
                text: text || buildPlainTextSnippet(html, 8000),
                inReplyTo,
                references,
                externalThreadId
            }
        });

        // Record sent email locally when in dummy mode so Sent folder reflects it immediately
        if (sendResult?.deliveryMetadata?.dummy || isMailDummyMode()) {
            await db.execute(
                `INSERT INTO mail_messages (
                    organization_id, company_id, connection_id, external_message_id,
                    direction, from_name, from_email, to_json, cc_json, bcc_json, subject,
                    snippet, body_html_sanitized, body_text, is_indexed, is_read, is_draft,
                    delivery_metadata_json, sent_at, received_at
                 ) VALUES (?, ?, ?, ?, 'OUTBOUND', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, NOW(), NOW())`,
                [
                    access.conn.organization_id,
                    access.conn.company_id,
                    access.conn.id,
                    sendResult.externalMessageId,
                    access.conn.display_name || access.conn.email_address,
                    access.conn.email_address,
                    JSON.stringify(toList),
                    JSON.stringify(ruleEval.finalCc),
                    JSON.stringify(ruleEval.finalBcc),
                    String(subject || "(No Subject)").slice(0, 500),
                    buildPlainTextSnippet(html || text, 220),
                    sanitizeEmailHtml(html || ""),
                    text || buildPlainTextSnippet(html, 8000),
                    JSON.stringify(sendResult.deliveryMetadata || {})
                ]
            ).catch(() => {});
        }

        await logMailActivity({
            organizationId: access.conn.organization_id,
            companyId: access.conn.company_id,
            connectionId: access.conn.id,
            actorUserId: req.user.id,
            eventCategory: "SEND",
            severity: "INFO",
            eventCode: "MESSAGE_SENT",
            summary: `Sent email "${String(subject).slice(0, 80)}" to ${toList.map((a) => a.email).join(", ")}.`,
            metadata: {
                externalMessageId: sendResult.externalMessageId,
                deliveryMetadata: sendResult.deliveryMetadata,
                appliedRuleCount: ruleEval.matchedRules.length
            }
        });

        return res.json({
            success: true,
            externalMessageId: sendResult.externalMessageId,
            deliveryMetadata: sendResult.deliveryMetadata,
            appliedRules: ruleEval.matchedRules,
            conflicts: ruleEval.conflicts
        });
    } catch (err) {
        return res.status(err.status || 500).json({ success: false, code: err.code, message: err.message });
    }
};

exports.saveDraft = async (req, res) => {
    try {
        const { connectionId, to = [], cc = [], bcc = [], subject = "", html = "", text = "" } = req.body || {};
        if (!connectionId) return res.status(400).json({ success: false, message: "connectionId is required." });

        const access = await getConnectionWithAccess(connectionId, req.user, "send");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const ctx = await getConnectionRuntimeContext(access.conn);
        let externalDraftId = `local-draft-${Date.now()}`;
        if (typeof ctx.adapter.saveDraft === "function") {
            const resDraft = await ctx.adapter.saveDraft({
                config: ctx.config,
                secrets: ctx.secrets,
                connection: access.conn,
                payload: {
                    to: normalizeAddrList(to),
                    cc: normalizeAddrList(cc),
                    bcc: normalizeAddrList(bcc),
                    subject,
                    html,
                    text
                }
            });
            externalDraftId = resDraft.externalMessageId || resDraft.externalDraftId || externalDraftId;
        }

        await db.execute(
            `INSERT INTO mail_messages (
                organization_id, company_id, connection_id, external_message_id,
                direction, from_email, to_json, cc_json, bcc_json, subject,
                snippet, body_html_sanitized, body_text, is_indexed, is_read, is_draft, sent_at, received_at
             ) VALUES (?, ?, ?, ?, 'OUTBOUND', ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, NOW(), NOW())
             ON DUPLICATE KEY UPDATE subject = VALUES(subject), body_html_sanitized = VALUES(body_html_sanitized)`,
            [
                access.conn.organization_id,
                access.conn.company_id,
                access.conn.id,
                externalDraftId,
                access.conn.email_address,
                JSON.stringify(normalizeAddrList(to)),
                JSON.stringify(normalizeAddrList(cc)),
                JSON.stringify(normalizeAddrList(bcc)),
                subject || "(Draft)",
                buildPlainTextSnippet(html || text, 220),
                sanitizeEmailHtml(html || ""),
                text || buildPlainTextSnippet(html, 5000)
            ]
        );

        return res.json({ success: true, externalDraftId });
    } catch (err) {
        return res.status(err.status || 500).json({ success: false, message: err.message });
    }
};

exports.updateMessageState = async (req, res) => {
    try {
        const { connectionId, messageId } = req.params;
        const { isRead, isArchived, isStarred } = req.body || {};
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [rows] = await db.execute(
            "SELECT * FROM mail_messages WHERE connection_id = ? AND (id = ? OR external_message_id = ?) LIMIT 1",
            [connectionId, isNaN(Number(messageId)) ? -1 : Number(messageId), messageId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Message not found." });
        const msg = rows[0];

        const ctx = await getConnectionRuntimeContext(access.conn);
        if (typeof ctx.adapter.updateMessageState === "function") {
            await ctx.adapter.updateMessageState({
                config: ctx.config,
                secrets: ctx.secrets,
                connection: access.conn,
                externalMessageId: msg.external_message_id,
                isRead,
                isArchived,
                isStarred
            });
        }

        const updates = [];
        const params = [];
        if (typeof isRead === "boolean") {
            updates.push("is_read = ?");
            params.push(isRead ? 1 : 0);
        }
        if (typeof isArchived === "boolean") {
            updates.push("is_archived = ?");
            params.push(isArchived ? 1 : 0);
        }
        if (typeof isStarred === "boolean") {
            updates.push("is_starred = ?");
            params.push(isStarred ? 1 : 0);
        }
        if (updates.length > 0) {
            params.push(msg.id);
            await db.execute(`UPDATE mail_messages SET ${updates.join(", ")} WHERE id = ?`, params);
        }

        return res.json({ success: true });
    } catch (err) {
        return res.status(err.status || 500).json({ success: false, message: err.message });
    }
};

// ─── 4. Cross-Module User-Confirmed Actions & KB Suggestions ─────────────────
exports.getKbSuggestions = async (req, res) => {
    try {
        const { connectionId, messageId } = req.params;
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [rows] = await db.execute(
            "SELECT subject, body_text, snippet FROM mail_messages WHERE connection_id = ? AND (id = ? OR external_message_id = ?) LIMIT 1",
            [connectionId, isNaN(Number(messageId)) ? -1 : Number(messageId), messageId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Message not found." });

        const suggestions = await suggestKbArticlesForEmail({
            user: req.user,
            subject: rows[0].subject,
            bodyText: rows[0].body_text || rows[0].snippet || ""
        });
        return res.json({ success: true, suggestions });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.confirmEmailAction = async (req, res) => {
    try {
        const { connectionId, messageId } = req.params;
        const { actionType, payload = {} } = req.body || {};
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [rows] = await db.execute(
            "SELECT * FROM mail_messages WHERE connection_id = ? AND (id = ? OR external_message_id = ?) LIMIT 1",
            [connectionId, isNaN(Number(messageId)) ? -1 : Number(messageId), messageId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Message not found." });
        const msg = rows[0];

        if (actionType === "CREATE_TASK") {
            const task = await confirmCreateTaskFromEmail({
                user: req.user,
                connection: access.conn,
                externalMessageId: msg.external_message_id,
                payload
            });
            return res.status(201).json({ success: true, actionType, entity: task });
        }
        if (actionType === "CREATE_TICKET") {
            const ticket = await confirmCreateTicketFromEmail({
                user: req.user,
                connection: access.conn,
                externalMessageId: msg.external_message_id,
                payload
            });
            return res.status(201).json({ success: true, actionType, entity: ticket });
        }
        if (actionType === "CREATE_KB_DRAFT") {
            const article = await confirmCreateKbDraftFromEmail({
                user: req.user,
                connection: access.conn,
                externalMessageId: msg.external_message_id,
                payload
            });
            return res.status(201).json({ success: true, actionType, entity: article });
        }
        return res.status(400).json({ success: false, message: "Unsupported actionType." });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

// ─── 5. Automation Rules & Automatic CC/BCC (MAIL-05) ───────────────────────
exports.listRules = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const [rows] = await db.execute(
            `SELECT r.*, u.name AS created_by_name, au.name AS approved_by_name
             FROM mail_automation_rules r
             LEFT JOIN users u ON r.created_by = u.id
             LEFT JOIN users au ON r.approved_by = au.id
             WHERE r.organization_id = ? AND r.company_id = ?
             ORDER BY r.rule_category ASC, r.priority_order ASC, r.id ASC`,
            [tenantId, companyId]
        );
        const rules = rows.map((r) => ({
            ...r,
            conditions: safeJsonParse(r.conditions_json, {}),
            actions: safeJsonParse(r.actions_json, {}),
            is_approved: Boolean(r.is_approved),
            is_active: Boolean(r.is_active)
        }));
        return res.json({ success: true, rules });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.createRule = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const policy = await getOrCreateTenantPolicy(tenantId, companyId);
        const {
            name,
            description = "",
            rule_category = "OUTBOUND_CC_BCC",
            scope_type = "COMPANY",
            scope_target_id = null,
            priority_order = 100,
            conditions = { match: "ALL", rules: [] },
            actions = {},
            conflict_strategy = "MERGE_DEDUPE",
            is_active = true
        } = req.body || {};

        if (!name || !String(name).trim()) {
            return res.status(400).json({ success: false, message: "Rule name is required." });
        }

        const role = String(req.user.role || "").toLowerCase();
        const isAdmin = role === "admin" || role === "super admin" || role === "super_admin" || role === "developer";
        const autoApprove = !policy.require_rule_approval || isAdmin;

        const [ins] = await db.execute(
            `INSERT INTO mail_automation_rules (
                organization_id, company_id, name, description, rule_category,
                scope_type, scope_target_id, priority_order, conditions_json, actions_json,
                conflict_strategy, is_approved, approved_by, approved_at, is_active, created_by
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                tenantId,
                companyId,
                String(name).trim(),
                description,
                rule_category,
                scope_type,
                scope_target_id || null,
                Number(priority_order) || 100,
                JSON.stringify(conditions),
                JSON.stringify(actions),
                conflict_strategy,
                autoApprove ? 1 : 0,
                autoApprove ? req.user.id : null,
                autoApprove ? new Date() : null,
                is_active ? 1 : 0,
                req.user.id
            ]
        );

        await logMailActivity({
            organizationId: tenantId,
            companyId,
            actorUserId: req.user.id,
            eventCategory: "ADMIN",
            severity: "INFO",
            eventCode: "RULE_CREATED",
            summary: `Created ${rule_category} rule "${name}" (approved=${autoApprove}).`
        });

        return res.status(201).json({ success: true, id: ins.insertId, is_approved: autoApprove });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateRule = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { name, description, scope_type, scope_target_id, priority_order, conditions, actions, conflict_strategy, is_active } = req.body || {};

        await db.execute(
            `UPDATE mail_automation_rules
             SET name = COALESCE(?, name),
                 description = COALESCE(?, description),
                 scope_type = COALESCE(?, scope_type),
                 scope_target_id = ?,
                 priority_order = COALESCE(?, priority_order),
                 conditions_json = COALESCE(?, conditions_json),
                 actions_json = COALESCE(?, actions_json),
                 conflict_strategy = COALESCE(?, conflict_strategy),
                 is_active = COALESCE(?, is_active),
                 version = version + 1
             WHERE id = ? AND organization_id = ? AND company_id = ?`,
            [
                name ?? null,
                description ?? null,
                scope_type ?? null,
                scope_target_id ?? null,
                priority_order !== undefined ? Number(priority_order) : null,
                conditions ? JSON.stringify(conditions) : null,
                actions ? JSON.stringify(actions) : null,
                conflict_strategy ?? null,
                is_active !== undefined ? (is_active ? 1 : 0) : null,
                req.params.id,
                tenantId,
                companyId
            ]
        );

        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.approveRule = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { approved = true } = req.body || {};
        await db.execute(
            `UPDATE mail_automation_rules
             SET is_approved = ?, approved_by = ?, approved_at = ?
             WHERE id = ? AND organization_id = ? AND company_id = ?`,
            [approved ? 1 : 0, req.user.id, new Date(), req.params.id, tenantId, companyId]
        );
        await logMailActivity({
            organizationId: tenantId,
            companyId,
            actorUserId: req.user.id,
            eventCategory: "ADMIN",
            severity: "INFO",
            eventCode: approved ? "RULE_APPROVED" : "RULE_REVOKED",
            summary: `Rule #${req.params.id} approval status set to ${Boolean(approved)}.`
        });
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.deleteRule = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        await db.execute(
            "DELETE FROM mail_automation_rules WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, tenantId, companyId]
        );
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.previewCcBccRules = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { connectionId, to = [], cc = [], bcc = [], subject = "", hasAttachments = false } = req.body || {};

        let conn = null;
        if (connectionId) {
            const access = await getConnectionWithAccess(connectionId, req.user, "read");
            if (!access.error) conn = access.conn;
        }

        const result = await evaluateOutboundCcBccRules({
            organizationId: tenantId,
            companyId,
            connection: conn,
            userId: req.user.id,
            departmentId: req.user.department_id || null,
            draft: {
                fromEmail: conn?.email_address || req.user.email || "",
                to: normalizeAddrList(to),
                cc: normalizeAddrList(cc),
                bcc: normalizeAddrList(bcc),
                subject,
                hasAttachments: Boolean(hasAttachments)
            },
            dryRun: true
        });

        return res.json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.listRuleExecutions = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const [rows] = await db.execute(
            `SELECT e.*, r.name AS rule_name, r.rule_category, mc.email_address AS mailbox_email
             FROM mail_rule_executions e
             LEFT JOIN mail_automation_rules r ON r.id = e.rule_id
             LEFT JOIN mail_connections mc ON mc.id = e.connection_id
             WHERE e.organization_id = ? AND e.company_id = ?
             ORDER BY e.executed_at DESC
             LIMIT 100`,
            [tenantId, companyId]
        );
        return res.json({
            success: true,
            executions: rows.map((r) => ({ ...r, applied_actions: safeJsonParse(r.applied_actions_json, {}) }))
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 6. Auto-Reply Settings (MAIL-08) ────────────────────────────────────────
exports.getAutoReplyConfig = async (req, res) => {
    try {
        const { connectionId } = req.params;
        const access = await getConnectionWithAccess(connectionId, req.user, "read");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const [rows] = await db.execute("SELECT * FROM mail_auto_reply_configs WHERE connection_id = ? LIMIT 1", [connectionId]);
        const [logs] = await db.execute(
            "SELECT * FROM mail_auto_reply_sent_log WHERE connection_id = ? ORDER BY last_replied_at DESC LIMIT 30",
            [connectionId]
        );
        const capabilities = safeJsonParse(access.conn.capabilities_json, {});

        return res.json({
            success: true,
            capabilities,
            config: rows[0]
                ? {
                      ...rows[0],
                      is_enabled: Boolean(rows[0].is_enabled),
                      exclude_bulk_headers: Boolean(rows[0].exclude_bulk_headers),
                      exclude_list_domains: safeJsonParse(rows[0].exclude_list_domains_json, [])
                  }
                : {
                      connection_id: Number(connectionId),
                      is_enabled: false,
                      timezone: "UTC",
                      subject_template: "Out of Office: Re: {{subject}}",
                      body_html: "",
                      body_text: "",
                      audience_scope: "ALL",
                      loop_protection_hours: 24,
                      exclude_list_domains: [],
                      exclude_bulk_headers: true,
                      sync_mode: capabilities.supportsAutoReply ? "PROVIDER_NATIVE" : "INTERLINK_FALLBACK"
                  },
            recentLogs: logs
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.saveAutoReplyConfig = async (req, res) => {
    try {
        const { connectionId } = req.params;
        const access = await getConnectionWithAccess(connectionId, req.user, "manage");
        if (access.error) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ success: false, message: access.error });

        const body = req.body || {};
        const capabilities = safeJsonParse(access.conn.capabilities_json, {});
        const policy = await getOrCreateTenantPolicy(access.conn.organization_id, access.conn.company_id);

        if (!capabilities.supportsAutoReply && !policy.allow_auto_reply_fallback) {
            return res.status(400).json({
                success: false,
                message: "This provider does not support native auto-reply, and Interlink fallback auto-reply is disabled by policy."
            });
        }

        const syncMode = capabilities.supportsAutoReply ? "PROVIDER_NATIVE" : "INTERLINK_FALLBACK";
        let providerSyncStatus = syncMode === "INTERLINK_FALLBACK" ? "MANAGED_BY_INTERLINK" : "SYNCED";

        const configPayload = {
            is_enabled: Boolean(body.is_enabled),
            start_at: body.start_at || null,
            end_at: body.end_at || null,
            timezone: body.timezone || "UTC",
            subject_template: body.subject_template || "Out of Office: Re: {{subject}}",
            body_html: sanitizeEmailHtml(body.body_html || ""),
            body_text: body.body_text || buildPlainTextSnippet(body.body_html || "", 2000),
            audience_scope: ["ALL", "INTERNAL_ONLY", "EXTERNAL_ONLY"].includes(body.audience_scope) ? body.audience_scope : "ALL",
            loop_protection_hours: Math.max(1, Math.min(720, Number(body.loop_protection_hours) || 24)),
            exclude_list_domains: Array.isArray(body.exclude_list_domains) ? body.exclude_list_domains : [],
            exclude_bulk_headers: body.exclude_bulk_headers !== false
        };

        if (syncMode === "PROVIDER_NATIVE") {
            try {
                const ctx = await getConnectionRuntimeContext(access.conn);
                if (typeof ctx.adapter.setAutoReply === "function") {
                    await ctx.adapter.setAutoReply({
                        secrets: ctx.secrets,
                        connection: access.conn,
                        config: configPayload
                    });
                }
            } catch (syncErr) {
                providerSyncStatus = `SYNC_WARNING: ${syncErr.message.slice(0, 60)}`;
            }
        }

        await db.execute(
            `INSERT INTO mail_auto_reply_configs (
                organization_id, company_id, connection_id, is_enabled, start_at, end_at, timezone,
                subject_template, body_html, body_text, audience_scope, loop_protection_hours,
                exclude_list_domains_json, exclude_bulk_headers, sync_mode, provider_sync_status, last_synced_at, updated_by
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)
             ON DUPLICATE KEY UPDATE
                is_enabled = VALUES(is_enabled),
                start_at = VALUES(start_at),
                end_at = VALUES(end_at),
                timezone = VALUES(timezone),
                subject_template = VALUES(subject_template),
                body_html = VALUES(body_html),
                body_text = VALUES(body_text),
                audience_scope = VALUES(audience_scope),
                loop_protection_hours = VALUES(loop_protection_hours),
                exclude_list_domains_json = VALUES(exclude_list_domains_json),
                exclude_bulk_headers = VALUES(exclude_bulk_headers),
                sync_mode = VALUES(sync_mode),
                provider_sync_status = VALUES(provider_sync_status),
                last_synced_at = NOW(),
                updated_by = VALUES(updated_by)`,
            [
                access.conn.organization_id,
                access.conn.company_id,
                access.conn.id,
                configPayload.is_enabled ? 1 : 0,
                configPayload.start_at,
                configPayload.end_at,
                configPayload.timezone,
                configPayload.subject_template,
                configPayload.body_html,
                configPayload.body_text,
                configPayload.audience_scope,
                configPayload.loop_protection_hours,
                JSON.stringify(configPayload.exclude_list_domains),
                configPayload.exclude_bulk_headers ? 1 : 0,
                syncMode,
                providerSyncStatus,
                req.user.id
            ]
        );

        await logMailActivity({
            organizationId: access.conn.organization_id,
            companyId: access.conn.company_id,
            connectionId: access.conn.id,
            actorUserId: req.user.id,
            eventCategory: "AUTO_REPLY",
            severity: "INFO",
            eventCode: configPayload.is_enabled ? "AUTO_REPLY_ENABLED" : "AUTO_REPLY_DISABLED",
            summary: `Updated auto-reply for ${access.conn.email_address} (${syncMode}, loop protection ${configPayload.loop_protection_hours}h).`
        });

        return res.json({ success: true, sync_mode: syncMode, provider_sync_status: providerSyncStatus });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 7. Company Mail Directory (MAIL-06) ─────────────────────────────────────
exports.getDirectory = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { q = "", entryType = "ALL" } = req.query;
        const entries = await listDirectoryEntries({ organizationId: tenantId, companyId, q, entryType });
        return res.json({ success: true, entries });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.createDirectoryEntry = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { entry_type = "ALIAS", display_name, email_address, department_id = null, members = [], description = "" } = req.body || {};
        if (!display_name || !email_address) {
            return res.status(400).json({ success: false, message: "Display name and email address are required." });
        }
        const [ins] = await db.execute(
            `INSERT INTO mail_directory_entries
             (organization_id, company_id, entry_type, source_type, display_name, email_address, department_id, members_json, description, created_by)
             VALUES (?, ?, ?, 'MANUAL', ?, ?, ?, ?, ?, ?)`,
            [
                tenantId,
                companyId,
                entry_type,
                String(display_name).trim(),
                String(email_address).trim().toLowerCase(),
                department_id || null,
                JSON.stringify(Array.isArray(members) ? members : []),
                description,
                req.user.id
            ]
        );
        return res.status(201).json({ success: true, id: ins.insertId });
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
};

exports.deleteDirectoryEntry = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        await db.execute(
            "DELETE FROM mail_directory_entries WHERE id = ? AND organization_id = ? AND company_id = ? AND source_type = 'MANUAL'",
            [req.params.id, tenantId, companyId]
        );
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.syncDirectory = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const result = await syncCompanyMailDirectory({ organizationId: tenantId, companyId, actorUserId: req.user.id });
        return res.json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 8. Activity, Sync Health & Tenant Policy (MAIL-07) ──────────────────────
exports.getActivityAndHealth = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { category = "ALL", severity = "ALL", connectionId = "" } = req.query;
        const role = String(req.user.role || "").toLowerCase();
        const isAdmin = role === "admin" || role === "super admin" || role === "super_admin" || role === "developer";

        const policy = await getOrCreateTenantPolicy(tenantId, companyId);

        let sql = `
            SELECT al.*, mc.email_address AS mailbox_email, mc.provider_type, u.name AS actor_name
            FROM mail_activity_logs al
            LEFT JOIN mail_connections mc ON mc.id = al.connection_id
            LEFT JOIN users u ON u.id = al.actor_user_id
            WHERE al.organization_id = ? AND al.company_id = ?
        `;
        const params = [tenantId, companyId];

        if (!isAdmin) {
            sql += " AND (mc.owner_user_id = ? OR al.actor_user_id = ?)";
            params.push(req.user.id, req.user.id);
        }
        if (category && category !== "ALL") {
            sql += " AND al.event_category = ?";
            params.push(category);
        }
        if (severity && severity !== "ALL") {
            sql += " AND al.severity = ?";
            params.push(severity);
        }
        if (connectionId) {
            sql += " AND al.connection_id = ?";
            params.push(Number(connectionId));
        }

        sql += " ORDER BY al.created_at DESC LIMIT 150";
        const [logs] = await db.execute(sql, params);

        const [healthSummary] = await db.execute(
            `SELECT status, COUNT(*) AS count
             FROM mail_connections
             WHERE organization_id = ? AND company_id = ? AND deleted_at IS NULL
               ${isAdmin ? "" : "AND owner_user_id = ?"}
             GROUP BY status`,
            isAdmin ? [tenantId, companyId] : [tenantId, companyId, req.user.id]
        );

        return res.json({
            success: true,
            policy,
            healthSummary,
            logs: logs.map((l) => ({ ...l, metadata: safeJsonParse(l.metadata_json, null) }))
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.getTenantPolicy = async (req, res) => {
    try {
        const policy = await getOrCreateTenantPolicy(req.user.organization_id || 1, req.user.company_id || 1);
        return res.json({ success: true, policy });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

exports.updateTenantPolicy = async (req, res) => {
    try {
        const tenantId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const b = req.body || {};

        await getOrCreateTenantPolicy(tenantId, companyId);

        await db.execute(
            `UPDATE mail_tenant_policies
             SET allowed_providers_json = COALESCE(?, allowed_providers_json),
                 indexing_mode = COALESCE(?, indexing_mode),
                 body_cache_retention_days = COALESCE(?, body_cache_retention_days),
                 sync_window_days = COALESCE(?, sync_window_days),
                 default_sync_frequency_minutes = COALESCE(?, default_sync_frequency_minutes),
                 allow_imap_fallback = COALESCE(?, allow_imap_fallback),
                 allow_auto_reply_fallback = COALESCE(?, allow_auto_reply_fallback),
                 allow_admin_metadata_audit = COALESCE(?, allow_admin_metadata_audit),
                 require_rule_approval = COALESCE(?, require_rule_approval),
                 monitoring_notice_text = COALESCE(?, monitoring_notice_text),
                 updated_by = ?
             WHERE organization_id = ? AND company_id = ?`,
            [
                Array.isArray(b.allowed_providers) ? JSON.stringify(b.allowed_providers) : null,
                b.indexing_mode || null,
                b.body_cache_retention_days !== undefined ? Number(b.body_cache_retention_days) : null,
                b.sync_window_days !== undefined ? Number(b.sync_window_days) : null,
                b.default_sync_frequency_minutes !== undefined ? Number(b.default_sync_frequency_minutes) : null,
                b.allow_imap_fallback !== undefined ? (b.allow_imap_fallback ? 1 : 0) : null,
                b.allow_auto_reply_fallback !== undefined ? (b.allow_auto_reply_fallback ? 1 : 0) : null,
                b.allow_admin_metadata_audit !== undefined ? (b.allow_admin_metadata_audit ? 1 : 0) : null,
                b.require_rule_approval !== undefined ? (b.require_rule_approval ? 1 : 0) : null,
                b.monitoring_notice_text ?? null,
                req.user.id,
                tenantId,
                companyId
            ]
        );

        if (b.indexing_mode === "METADATA_ONLY") {
            await db.execute(
                `UPDATE mail_messages SET body_html_sanitized = NULL, body_text = NULL, snippet = NULL, is_indexed = 0
                 WHERE organization_id = ? AND company_id = ?`,
                [tenantId, companyId]
            );
        }

        await logMailActivity({
            organizationId: tenantId,
            companyId,
            actorUserId: req.user.id,
            eventCategory: "POLICY",
            severity: "INFO",
            eventCode: "MAIL_POLICY_UPDATED",
            summary: `Updated email governance & privacy policy (indexing_mode=${b.indexing_mode || "unchanged"}).`
        });

        const updated = await getOrCreateTenantPolicy(tenantId, companyId);
        return res.json({ success: true, policy: updated });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};

// ─── 9. Provider Push Webhooks ───────────────────────────────────────────────
exports.handleProviderWebhook = async (req, res) => {
    try {
        const { provider } = req.params;
        // Microsoft Graph validationToken handshake
        if (req.query?.validationToken) {
            res.setHeader("Content-Type", "text/plain");
            return res.status(200).send(String(req.query.validationToken));
        }

        // Trigger background sync for matching subscription/connection asynchronously
        const subId = req.body?.value?.[0]?.subscriptionId || null;
        if (subId) {
            const [rows] = await db.execute(
                "SELECT id FROM mail_connections WHERE webhook_subscription_id = ? AND deleted_at IS NULL LIMIT 1",
                [subId]
            );
            if (rows.length > 0) {
                syncConnection(rows[0].id, { io: getIO(), manual: false }).catch(() => {});
            }
        }
        return res.status(202).json({ success: true, provider });
    } catch (err) {
        return res.status(202).json({ success: true });
    }
};
