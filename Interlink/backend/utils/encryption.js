const crypto = require("crypto");

const ALG = "aes-256-gcm";
const IV_LENGTH = 12;

let warnedMissingKey = false;

function getEncryptionKey() {
    let raw = (process.env.TENANT_DB_ENCRYPTION_KEY || "").trim();
    if (!raw) {
        if (!warnedMissingKey) {
            console.warn(
                "[TenantCrypto] TENANT_DB_ENCRYPTION_KEY is not set. Falling back to a key derived from JWT_SECRET. Set a dedicated 64-hex-char TENANT_DB_ENCRYPTION_KEY in production."
            );
            warnedMissingKey = true;
        }
        raw = process.env.JWT_SECRET || "interlink-dev-tenant-db-key-change-me";
    }

    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
        return Buffer.from(raw, "hex");
    }

    try {
        const b64 = Buffer.from(raw, "base64");
        if (b64.length === 32) {
            return b64;
        }
    } catch (_) {}

    return crypto.createHash("sha256").update(`interlink-tenant-db-v1:${raw}`).digest();
}

function encryptText(plainText) {
    if (plainText === null || plainText === undefined) return null;
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALG, key, iv);
    const encrypted = Buffer.concat([cipher.update(String(plainText), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    return JSON.stringify({
        v: 1,
        alg: ALG,
        iv: iv.toString("base64"),
        tag: tag.toString("base64"),
        data: encrypted.toString("base64")
    });
}

function decryptText(serialized) {
    if (!serialized) return "";
    const raw = typeof serialized === "string" ? JSON.parse(serialized) : serialized;
    if (!raw || !raw.iv || !raw.tag || !raw.data) {
        throw new Error("Invalid encrypted credential payload");
    }

    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(ALG, key, Buffer.from(raw.iv, "base64"));
    decipher.setAuthTag(Buffer.from(raw.tag, "base64"));
    const decrypted = Buffer.concat([
        decipher.update(Buffer.from(raw.data, "base64")),
        decipher.final()
    ]);
    return decrypted.toString("utf8");
}

module.exports = {
    encryptText,
    decryptText
};
