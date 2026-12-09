const crypto = require("crypto");

const CURRENT_KEY_VERSION = 1;
const CIPHER_ALG = "aes-256-gcm";
const IV_BYTES = 12;

let warnedMissingMailKey = false;

/**
 * Derive a deterministic 32-byte AES key from MAIL_ENCRYPTION_KEY (or fallback in dev).
 */
function resolveMasterKey(keyVersion = CURRENT_KEY_VERSION) {
    const envVarName = keyVersion === 1 ? "MAIL_ENCRYPTION_KEY" : `MAIL_ENCRYPTION_KEY_V${keyVersion}`;
    let raw = process.env[envVarName] || process.env.MAIL_ENCRYPTION_KEY || "";

    if (!raw) {
        if (!warnedMissingMailKey) {
            console.warn(
                "[MailCrypto] MAIL_ENCRYPTION_KEY is not set in .env. Deriving temporary key from JWT_SECRET. Set a dedicated 32-byte MAIL_ENCRYPTION_KEY before production."
            );
            warnedMissingMailKey = true;
        }
        raw = process.env.JWT_SECRET || "interlink-dev-only-mail-key-change-me";
    }

    // Exact 64-char hex
    if (/^[0-9a-fA-F]{64}$/.test(raw.trim())) {
        return Buffer.from(raw.trim(), "hex");
    }
    // Exact 32-byte base64
    try {
        const b64 = Buffer.from(raw.trim(), "base64");
        if (b64.length === 32) {
            return b64;
        }
    } catch (_) {}

    // Domain-separated SHA-256 key derivation for arbitrary passphrases
    return crypto.createHash("sha256").update(`interlink-mail-v${keyVersion}:${raw}`).digest();
}

function resolveStateSecret() {
    return (
        process.env.MAIL_OAUTH_STATE_SECRET ||
        process.env.JWT_SECRET ||
        "interlink-dev-oauth-state-secret"
    );
}

/**
 * Encrypt a JSON-serializable secret object using AES-256-GCM.
 * Returns a JSON string envelope containing version, iv, tag, and ciphertext.
 */
function encryptSecret(secretObj, keyVersion = CURRENT_KEY_VERSION) {
    if (secretObj === null || secretObj === undefined) return null;
    const key = resolveMasterKey(keyVersion);
    const iv = crypto.randomBytes(IV_BYTES);
    const plaintext = Buffer.from(JSON.stringify(secretObj), "utf8");

    const cipher = crypto.createCipheriv(CIPHER_ALG, key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return JSON.stringify({
        v: keyVersion,
        alg: CIPHER_ALG,
        iv: iv.toString("base64"),
        tag: authTag.toString("base64"),
        data: encrypted.toString("base64")
    });
}

/**
 * Decrypt an encrypted envelope created by encryptSecret().
 * Throws if tampered, malformed, or wrong key.
 */
function decryptSecret(serializedEnvelope) {
    if (!serializedEnvelope) return null;
    const envelope =
        typeof serializedEnvelope === "string"
            ? JSON.parse(serializedEnvelope)
            : serializedEnvelope;

    if (!envelope || !envelope.iv || !envelope.tag || !envelope.data) {
        throw new Error("Malformed encrypted secret envelope");
    }

    const version = Number(envelope.v) || CURRENT_KEY_VERSION;
    const key = resolveMasterKey(version);
    const iv = Buffer.from(envelope.iv, "base64");
    const tag = Buffer.from(envelope.tag, "base64");
    const ciphertext = Buffer.from(envelope.data, "base64");

    const decipher = crypto.createDecipheriv(CIPHER_ALG, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8"));
}

/**
 * Create an HMAC-SHA256 signed OAuth state token (10-minute default TTL).
 */
function signOAuthState(payload, ttlSeconds = 600) {
    const fullPayload = {
        ...payload,
        nonce: crypto.randomBytes(12).toString("hex"),
        exp: Date.now() + ttlSeconds * 1000
    };
    const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
    const sig = crypto
        .createHmac("sha256", resolveStateSecret())
        .update(encoded)
        .digest("base64url");
    return `${encoded}.${sig}`;
}

/**
 * Verify and decode an HMAC-SHA256 signed OAuth state token.
 */
function verifyOAuthState(stateToken) {
    if (!stateToken || typeof stateToken !== "string" || !stateToken.includes(".")) {
        throw new Error("Invalid OAuth state token");
    }
    const [encoded, sig] = stateToken.split(".");
    const expectedSig = crypto
        .createHmac("sha256", resolveStateSecret())
        .update(encoded)
        .digest("base64url");

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        throw new Error("OAuth state signature mismatch");
    }

    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload.exp || Date.now() > payload.exp) {
        throw new Error("OAuth state token expired");
    }
    return payload;
}

module.exports = {
    CURRENT_KEY_VERSION,
    encryptSecret,
    decryptSecret,
    signOAuthState,
    verifyOAuthState
};
