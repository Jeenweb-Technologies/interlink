const db = require("../../config/db.js");
const { decryptSecret, encryptSecret, CURRENT_KEY_VERSION } = require("../secretCryptoService.js");
const { safeJsonParse, logMailActivity } = require("../../models/mailModel.js");
const { MailProviderError, PROVIDER_METADATA } = require("./adapterInterface.js");
const googleMailAdapter = require("./googleMailAdapter.js");
const microsoftGraphAdapter = require("./microsoftGraphAdapter.js");
const zohoMailAdapter = require("./zohoMailAdapter.js");
const imapSmtpAdapter = require("./imapSmtpAdapter.js");
const dummyAdapter = require("./dummyAdapter.js");

function isMailDummyMode() {
    return process.env.MAIL_DUMMY_MODE !== "false";
}

function getAdapter(providerType) {
    switch (providerType) {
        case "google_oauth":
            return googleMailAdapter;
        case "microsoft_oauth":
            return microsoftGraphAdapter;
        case "zoho_oauth":
            return zohoMailAdapter;
        case "cpanel_imap":
        case "generic_imap":
            return imapSmtpAdapter;
        default:
            throw new MailProviderError(`Unsupported provider: ${providerType}`, "UNSUPPORTED_PROVIDER", { status: 400 });
    }
}

/**
 * Resolve runtime adapter, decrypted secrets, and config for a connection.
 * Proactively refreshes OAuth tokens expiring within 5 minutes and persists updates.
 */
async function getConnectionRuntimeContext(conn, { forceRefresh = false } = {}) {
    const config = safeJsonParse(conn.imap_smtp_config_json, {}) || {};
    let secrets = null;
    try {
        secrets = decryptSecret(conn.encrypted_secrets_json);
    } catch (err) {
        if (!isMailDummyMode()) {
            throw new MailProviderError("Stored mailbox credentials could not be decrypted.", "DECRYPT_FAILED", { status: 500 });
        }
        secrets = { is_dummy: true };
    }

    const useDummy = Boolean(secrets?.is_dummy) || isMailDummyMode();
    const adapter = useDummy ? dummyAdapter : getAdapter(conn.provider_type);

    if (conn.auth_method === "OAUTH2" && typeof adapter.refreshAccessToken === "function") {
        const expiresMs = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
        const needsRefresh = forceRefresh || (expiresMs > 0 && expiresMs - Date.now() < 5 * 60 * 1000);

        if (needsRefresh) {
            try {
                const refreshed = await adapter.refreshAccessToken(secrets);
                secrets = refreshed.secrets;
                const encrypted = encryptSecret(secrets, CURRENT_KEY_VERSION);
                await db.execute(
                    `UPDATE mail_connections
                     SET encrypted_secrets_json = ?, secret_key_version = ?, token_expires_at = ?, status = 'CONNECTED', last_error_code = NULL, last_error_message = NULL
                     WHERE id = ?`,
                    [encrypted, CURRENT_KEY_VERSION, refreshed.expiresAt || null, conn.id]
                );
            } catch (refreshErr) {
                const isRevoked = refreshErr.code === "AUTH_REVOKED" || refreshErr.status === 401;
                await db.execute(
                    `UPDATE mail_connections
                     SET status = ?, last_error_code = ?, last_error_message = ?
                     WHERE id = ?`,
                    [
                        isRevoked ? "TOKEN_REVOKED" : "TOKEN_EXPIRED",
                        refreshErr.code || "TOKEN_REFRESH_FAILED",
                        refreshErr.message,
                        conn.id
                    ]
                );
                await logMailActivity({
                    organizationId: conn.organization_id,
                    companyId: conn.company_id,
                    connectionId: conn.id,
                    eventCategory: "CONNECTION",
                    severity: "ERROR",
                    eventCode: isRevoked ? "TOKEN_REVOKED" : "TOKEN_EXPIRED",
                    summary: `Token renewal failed for ${conn.email_address}: ${refreshErr.message}`
                });
                throw refreshErr;
            }
        }
    }

    const capabilities =
        safeJsonParse(conn.capabilities_json, null) ||
        PROVIDER_METADATA[conn.provider_type]?.defaultCapabilities ||
        {};

    return { adapter, secrets, config, capabilities };
}

module.exports = {
    getAdapter,
    getConnectionRuntimeContext,
    isMailDummyMode,
    PROVIDER_METADATA
};
