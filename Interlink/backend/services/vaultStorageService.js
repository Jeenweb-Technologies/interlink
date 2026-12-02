const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const crypto = require("crypto");

/**
 * Private EDMS Vault Root.
 * CRITICAL: This directory is intentionally OUTSIDE backend/uploads and is NEVER
 * mounted via express.static or exposed via public URLs.
 */
const rawVaultDir = process.env.EDMS_VAULT_DIR || "private_vault";
const vaultRoot = path.isAbsolute(rawVaultDir)
    ? rawVaultDir
    : path.resolve(__dirname, "..", rawVaultDir);
const tempUploadDir = path.join(vaultRoot, "_tmp");

const ensureDirSync = (dirPath) => {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
};

ensureDirSync(vaultRoot);
ensureDirSync(tempUploadDir);

/**
 * Derive a 32-byte AES-256 key if EDMS_ENCRYPTION_KEY is configured.
 * If absent in local dev, files are still isolated in the private vault with SHA-256 verification.
 */
const getEncryptionKey = () => {
    const raw = process.env.EDMS_ENCRYPTION_KEY;
    if (!raw) return null;
    return crypto.createHash("sha256").update(String(raw)).digest();
};

/**
 * Compute SHA-256 checksum of a file on disk.
 */
const computeFileSha256 = (filePath) => {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash("sha256");
        const stream = fs.createReadStream(filePath);
        stream.on("error", reject);
        stream.on("data", (chunk) => hash.update(chunk));
        stream.on("end", () => resolve(hash.digest("hex")));
    });
};

/**
 * Safely resolve a storage_key inside vaultRoot (prevents path traversal).
 */
const resolveVaultPath = (storageKey) => {
    const cleanKey = String(storageKey || "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleanKey || cleanKey.includes("..") || cleanKey.startsWith("_tmp")) {
        throw new Error("Invalid vault storage key");
    }
    const resolved = path.resolve(vaultRoot, cleanKey);
    if (!resolved.startsWith(vaultRoot + path.sep)) {
        throw new Error("Vault path traversal blocked");
    }
    return resolved;
};

/**
 * Move a temporary uploaded file into the isolated tenant/company vault.
 * Encrypts with AES-256-GCM when EDMS_ENCRYPTION_KEY is configured.
 */
const storeTempFileInVault = async ({ tempFilePath, organizationId, companyId }) => {
    const orgSeg = String(Number(organizationId) || 1);
    const compSeg = String(Number(companyId) || 1);
    const fileUuid = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
    const relKey = `${orgSeg}/${compSeg}/${fileUuid}.vault`;
    const destPath = resolveVaultPath(relKey);

    await fsp.mkdir(path.dirname(destPath), { recursive: true });

    const sha256Hash = await computeFileSha256(tempFilePath);
    const stat = await fsp.stat(tempFilePath);
    const encKey = getEncryptionKey();

    if (encKey) {
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
        await new Promise((resolve, reject) => {
            const input = fs.createReadStream(tempFilePath);
            const output = fs.createWriteStream(destPath);
            input.on("error", reject);
            output.on("error", reject);
            output.on("finish", resolve);
            input.pipe(cipher).pipe(output);
        });
        const authTag = cipher.getAuthTag();
        const metaPath = `${destPath}.meta.json`;
        await fsp.writeFile(
            metaPath,
            JSON.stringify({
                alg: "aes-256-gcm",
                iv: iv.toString("hex"),
                tag: authTag.toString("hex")
            })
        );
        await fsp.unlink(tempFilePath).catch(() => {});
        return {
            storageKey: relKey,
            sha256Hash,
            sizeBytes: stat.size,
            isEncrypted: true
        };
    }

    await fsp.rename(tempFilePath, destPath);
    return {
        storageKey: relKey,
        sha256Hash,
        sizeBytes: stat.size,
        isEncrypted: false
    };
};

/**
 * Create a readable stream from the vault (decrypting on the fly if encrypted).
 */
const openVaultReadStream = async (storageKey) => {
    const filePath = resolveVaultPath(storageKey);
    const metaPath = `${filePath}.meta.json`;

    if (fs.existsSync(metaPath)) {
        const encKey = getEncryptionKey();
        if (!encKey) {
            throw new Error("Missing EDMS_ENCRYPTION_KEY to decrypt vault object");
        }
        const meta = JSON.parse(await fsp.readFile(metaPath, "utf8"));
        const decipher = crypto.createDecipheriv(
            "aes-256-gcm",
            encKey,
            Buffer.from(meta.iv, "hex")
        );
        decipher.setAuthTag(Buffer.from(meta.tag, "hex"));
        return fs.createReadStream(filePath).pipe(decipher);
    }

    return fs.createReadStream(filePath);
};

/**
 * Read small/medium file buffer from vault (used by preview renderers).
 */
const readVaultBuffer = async (storageKey) => {
    const stream = await openVaultReadStream(storageKey);
    const chunks = [];
    return new Promise((resolve, reject) => {
        stream.on("data", (c) => chunks.push(c));
        stream.on("error", reject);
        stream.on("end", () => resolve(Buffer.concat(chunks)));
    });
};

/**
 * Securely overwrite and delete a vault object during purge/retention destruction.
 */
const secureDeleteVaultObject = async (storageKey) => {
    if (!storageKey) return;
    try {
        const filePath = resolveVaultPath(storageKey);
        if (fs.existsSync(filePath)) {
            const stat = await fsp.stat(filePath);
            if (stat.size > 0 && stat.size <= 50 * 1024 * 1024) {
                const fh = await fsp.open(filePath, "r+");
                try {
                    const zeroBuf = Buffer.alloc(Math.min(stat.size, 65536), 0);
                    let pos = 0;
                    while (pos < stat.size) {
                        const len = Math.min(zeroBuf.length, stat.size - pos);
                        await fh.write(zeroBuf, 0, len, pos);
                        pos += len;
                    }
                } finally {
                    await fh.close();
                }
            }
            await fsp.unlink(filePath);
        }
        const metaPath = `${filePath}.meta.json`;
        if (fs.existsSync(metaPath)) {
            await fsp.unlink(metaPath);
        }
    } catch (err) {
        console.warn("[VaultStorage] secureDelete warning:", err.message);
    }
};

module.exports = {
    vaultRoot,
    tempUploadDir,
    computeFileSha256,
    resolveVaultPath,
    storeTempFileInVault,
    openVaultReadStream,
    readVaultBuffer,
    secureDeleteVaultObject
};
