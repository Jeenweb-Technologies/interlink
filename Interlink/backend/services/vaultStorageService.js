const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const crypto = require("crypto");
const storageService = require("./storageService.js");
const { getCurrentTenant } = require("../config/tenantContext.js");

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

    await storageService.putObject({
        tenant: getCurrentTenant(),
        scope: "vault",
        key: relKey,
        localFilePath: tempFilePath
    });
    if (fs.existsSync(tempFilePath)) {
        await fsp.unlink(tempFilePath).catch(() => {});
    }

    return {
        storageKey: relKey,
        sha256Hash,
        sizeBytes: stat.size
    };
};

/**
 * Create a readable stream from the private vault.
 */
const openVaultReadStream = async (storageKey) => {
    const cleanKey = storageService.sanitizeKey(storageKey);
    return storageService.openObjectReadStream({
        tenant: getCurrentTenant(),
        scope: "vault",
        key: cleanKey
    });
};

/**
 * Read small/medium file buffer from vault (used by preview renderers).
 */
const readVaultBuffer = async (storageKey) => {
    const cleanKey = storageService.sanitizeKey(storageKey);
    return storageService.getObjectBuffer({
        tenant: getCurrentTenant(),
        scope: "vault",
        key: cleanKey
    });
};

/**
 * Securely overwrite and delete a vault object during purge/retention destruction.
 */
const secureDeleteVaultObject = async (storageKey) => {
    if (!storageKey) return;
    try {
        const tenant = getCurrentTenant();
        if (!storageService.isCpanelStorageTenant(tenant)) {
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
            }
        }
        await storageService.deleteObject({
            tenant,
            scope: "vault",
            key: storageKey
        });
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
