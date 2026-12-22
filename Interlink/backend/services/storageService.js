const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const http = require("http");
const https = require("https");
const crypto = require("crypto");
const { PassThrough } = require("stream");
const { uploadDir, privateChatDir } = require("../config/uploadConfig.js");
const { decryptText } = require("../utils/encryption.js");
const { getCurrentTenant } = require("../config/tenantContext.js");
const { validateExternalStorageUrl } = require("../utils/remoteDbGuard.js");

const VALID_SCOPES = new Set(["public", "chat_private", "vault"]);
const TEMPLATE_PATH = path.resolve(__dirname, "../templates/interlink-storage.php.tpl");

const rawVaultDir = process.env.EDMS_VAULT_DIR || "private_vault";
const vaultRootDir = path.isAbsolute(rawVaultDir)
    ? rawVaultDir
    : path.resolve(__dirname, "..", rawVaultDir);

const rawCacheDir = process.env.STORAGE_CACHE_DIR || "storage_cache";
const storageCacheRoot = path.isAbsolute(rawCacheDir)
    ? rawCacheDir
    : path.resolve(__dirname, "..", rawCacheDir);

const MAX_CACHE_BYTES = Math.max(
    64 * 1024 * 1024,
    (parseInt(process.env.STORAGE_CACHE_MAX_MB, 10) || 512) * 1024 * 1024
);
const REQUEST_TIMEOUT_MS = Math.max(
    5000,
    parseInt(process.env.EXTERNAL_STORAGE_TIMEOUT_MS, 10) || 30000
);

function ensureDirSync(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

ensureDirSync(storageCacheRoot);

function sanitizeKey(rawKey) {
    const clean = String(rawKey || "")
        .replace(/\\/g, "/")
        .replace(/^\/+/, "");
    if (!clean || clean.includes("\0")) {
        throw new Error("Invalid storage key");
    }
    const parts = clean.split("/");
    for (const part of parts) {
        if (!part || part === "." || part === "..") {
            throw new Error("Storage key path traversal blocked");
        }
    }
    return parts.join("/");
}

function sanitizeScope(scope) {
    const clean = String(scope || "").trim();
    if (!VALID_SCOPES.has(clean)) {
        throw new Error(`Invalid storage scope: ${clean}`);
    }
    return clean;
}

function resolveTenantContext(tenant) {
    return tenant || getCurrentTenant() || null;
}

function isCpanelStorageTenant(tenant) {
    const t = resolveTenantContext(tenant);
    return Boolean(
        t &&
        t.storage_mode === "cpanel_php" &&
        t.storage_endpoint_url &&
        t.storage_secret_encrypted
    );
}

function getTenantSecret(tenant) {
    const t = resolveTenantContext(tenant);
    if (!t || !t.storage_secret_encrypted) {
        throw new Error("Tenant storage secret is not configured.");
    }
    return decryptText(t.storage_secret_encrypted);
}

function generateStorageSecret() {
    return crypto.randomBytes(32).toString("hex");
}

function escapePhpSingleQuoted(val) {
    return String(val || "")
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'");
}

function generateCpanelStorageScript({ secret, storageRoot = "" } = {}) {
    const tpl = fs.readFileSync(TEMPLATE_PATH, "utf8");
    const cleanSecret = String(secret || generateStorageSecret()).replace(/['\\\r\n\0]/g, "");
    const trimmedRoot = String(storageRoot || "").trim().replace(/[\r\n\0]/g, "");
    const cleanRoot = trimmedRoot ? escapePhpSingleQuoted(trimmedRoot) : "__DEFAULT__";

    const script = tpl
        .replace("__INTERLINK_STORAGE_SECRET__", cleanSecret)
        .replace("__INTERLINK_STORAGE_ROOT__", cleanRoot);

    return {
        secret: cleanSecret,
        filename: "interlink-storage.php",
        script
    };
}

function signCpanelRequest({ secret, action, scope = "", key = "", exp, disposition = "", filename = "" }) {
    const canonical = [
        String(action || ""),
        String(scope || ""),
        String(key || ""),
        String(exp),
        String(disposition || ""),
        String(filename || "")
    ].join("\n");
    return crypto.createHmac("sha256", String(secret)).update(canonical).digest("hex");
}

function buildSignedCpanelUrl({
    endpointUrl,
    secret,
    action,
    scope = "",
    key = "",
    ttlSeconds = 60,
    disposition = "",
    filename = "",
    mime = ""
}) {
    const exp = Math.floor(Date.now() / 1000) + Math.max(10, Number(ttlSeconds) || 60);
    const sig = signCpanelRequest({
        secret,
        action,
        scope,
        key,
        exp,
        disposition,
        filename
    });

    const url = new URL(endpointUrl);
    url.searchParams.set("action", action);
    if (scope) url.searchParams.set("scope", scope);
    if (key) url.searchParams.set("key", key);
    if (disposition) url.searchParams.set("disp", disposition);
    if (filename) url.searchParams.set("filename", filename);
    if (mime) url.searchParams.set("mime", mime);
    url.searchParams.set("exp", String(exp));
    url.searchParams.set("sig", sig);
    return url.toString();
}

function getSignedDownloadUrl({
    tenant,
    scope,
    key,
    ttlSeconds = 60,
    disposition = "inline",
    filename = "",
    mime = ""
}) {
    const t = resolveTenantContext(tenant);
    const cleanScope = sanitizeScope(scope);
    const cleanKey = sanitizeKey(key);
    const secret = getTenantSecret(t);
    return buildSignedCpanelUrl({
        endpointUrl: t.storage_endpoint_url,
        secret,
        action: "get",
        scope: cleanScope,
        key: cleanKey,
        ttlSeconds,
        disposition,
        filename,
        mime
    });
}

function getHttpClient(urlObj) {
    return urlObj.protocol === "https:" ? https : http;
}

function getTlsAgentOptions(urlObj) {
    if (urlObj.protocol !== "https:") return {};
    const allowSelfSigned = String(process.env.EXTERNAL_STORAGE_ALLOW_SELF_SIGNED || "").toLowerCase() === "true";
    return allowSelfSigned ? { rejectUnauthorized: false } : {};
}

function httpRequestJson(targetUrl, { method = "GET", headers = {}, bodyBuffer = null, filePath = null } = {}) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(targetUrl);
        const client = getHttpClient(urlObj);

        const reqHeaders = {
            "User-Agent": "Interlink-StorageClient/1.0",
            Accept: "application/json, */*",
            ...headers
        };
        if (bodyBuffer) {
            reqHeaders["Content-Length"] = bodyBuffer.length;
        } else if (filePath) {
            const stat = fs.statSync(filePath);
            reqHeaders["Content-Length"] = stat.size;
        }

        const req = client.request(
            {
                hostname: urlObj.hostname,
                port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
                path: `${urlObj.pathname}${urlObj.search}`,
                method,
                headers: reqHeaders,
                ...getTlsAgentOptions(urlObj)
            },
            (res) => {
                let raw = "";
                res.on("data", (chunk) => {
                    raw += chunk.toString("utf8");
                });
                res.on("end", () => {
                    let parsed = null;
                    try {
                        parsed = JSON.parse(raw);
                    } catch (_) {}
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        return resolve({ statusCode: res.statusCode, data: parsed, raw });
                    }
                    const actionLabel = urlObj.searchParams.get("action") || headers["X-IL-Action"] || method;
                    const msg = parsed?.message || `External storage responded with HTTP ${res.statusCode} (${method} action=${actionLabel})`;
                    const err = new Error(msg);
                    err.statusCode = res.statusCode;
                    reject(err);
                });
            }
        );

        req.setTimeout(REQUEST_TIMEOUT_MS, () => {
            req.destroy(new Error("External storage request timed out"));
        });
        req.on("error", reject);

        if (bodyBuffer) {
            req.end(bodyBuffer);
        } else if (filePath) {
            const stream = fs.createReadStream(filePath);
            stream.on("error", (err) => req.destroy(err));
            stream.pipe(req);
        } else {
            req.end();
        }
    });
}

function httpDownloadStream(targetUrl) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(targetUrl);
        const client = getHttpClient(urlObj);
        const req = client.request(
            {
                hostname: urlObj.hostname,
                port: urlObj.port || (urlObj.protocol === "https:" ? 443 : 80),
                path: `${urlObj.pathname}${urlObj.search}`,
                method: "GET",
                headers: {
                    "User-Agent": "Interlink-StorageClient/1.0",
                    Accept: "*/*"
                },
                ...getTlsAgentOptions(urlObj)
            },
            (res) => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    return resolve(res);
                }
                let raw = "";
                res.on("data", (chunk) => {
                    if (raw.length < 1024) raw += chunk.toString("utf8");
                });
                res.on("end", () => {
                    let parsed = null;
                    try { parsed = JSON.parse(raw); } catch (_) {}
                    const err = new Error(parsed?.message || `External storage download failed (HTTP ${res.statusCode})`);
                    err.statusCode = res.statusCode;
                    reject(err);
                });
            }
        );
        req.setTimeout(REQUEST_TIMEOUT_MS, () => {
            req.destroy(new Error("External storage download timed out"));
        });
        req.on("error", reject);
        req.end();
    });
}

const MULTIPART_CHUNK_BYTES = 1500 * 1024; // 1.5MB chunks stay under strict cPanel php.ini 2M limits

function buildMultipartBody(fields, fileBuffer) {
    const boundary = `----InterlinkBoundary${crypto.randomBytes(12).toString("hex")}`;
    const chunks = [];
    for (const [name, val] of Object.entries(fields)) {
        chunks.push(
            Buffer.from(
                `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${String(val)}\r\n`,
                "utf8"
            )
        );
    }
    chunks.push(
        Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="upload.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`,
            "utf8"
        )
    );
    chunks.push(fileBuffer);
    chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"));
    return {
        boundary,
        body: Buffer.concat(chunks)
    };
}

async function uploadViaMultipartPost({ endpointUrl, secret, scope, key, localFilePath = null, buffer = null }) {
    const fullBuffer = buffer || (await fsp.readFile(localFilePath));
    const totalBytes = fullBuffer.length;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / MULTIPART_CHUNK_BYTES));
    const uploadId = totalChunks > 1 ? crypto.randomBytes(8).toString("hex") : "";

    for (let idx = 0; idx < totalChunks; idx++) {
        const start = idx * MULTIPART_CHUNK_BYTES;
        const end = Math.min(totalBytes, start + MULTIPART_CHUNK_BYTES);
        const slice = totalBytes === 0 ? Buffer.alloc(0) : fullBuffer.subarray(start, end);

        const exp = Math.floor(Date.now() / 1000) + 120;
        const sig = signCpanelRequest({
            secret,
            action: "put",
            scope,
            key,
            exp
        });

        const fields = {
            action: "put",
            scope,
            key,
            exp,
            sig
        };
        if (totalChunks > 1) {
            fields.upload_id = uploadId;
            fields.chunk_index = String(idx);
            fields.total_chunks = String(totalChunks);
        }

        const { boundary, body } = buildMultipartBody(fields, slice);
        await httpRequestJson(endpointUrl, {
            method: "POST",
            headers: {
                "Content-Type": `multipart/form-data; boundary=${boundary}`,
                "X-IL-Action": "put"
            },
            bodyBuffer: body
        });
    }
}

async function deleteViaFormPost({ endpointUrl, secret, scope, key }) {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const sig = signCpanelRequest({
        secret,
        action: "delete",
        scope,
        key,
        exp
    });
    const formBody = new URLSearchParams({
        action: "delete",
        scope,
        key,
        exp: String(exp),
        sig
    }).toString();

    await httpRequestJson(endpointUrl, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-IL-Action": "delete"
        },
        bodyBuffer: Buffer.from(formBody, "utf8")
    });
}

function getLocalScopeRoot(scope) {
    if (scope === "public") return uploadDir;
    if (scope === "chat_private") return privateChatDir;
    return vaultRootDir;
}

function resolveLocalPath(scope, key) {
    const cleanScope = sanitizeScope(scope);
    const cleanKey = sanitizeKey(key);
    const root = getLocalScopeRoot(cleanScope);
    const resolved = path.resolve(root, cleanKey);
    if (!resolved.startsWith(root + path.sep)) {
        throw new Error("Local storage path traversal blocked");
    }
    return resolved;
}

function getCachePath(tenantId, scope, key) {
    const seg = tenantId ? `tenant_${Number(tenantId)}` : "default";
    const resolved = path.resolve(storageCacheRoot, seg, sanitizeScope(scope), sanitizeKey(key));
    if (!resolved.startsWith(storageCacheRoot + path.sep)) {
        throw new Error("Cache path traversal blocked");
    }
    return resolved;
}

let cachePruneRunning = false;
async function pruneCacheIfNeeded() {
    if (cachePruneRunning) return;
    cachePruneRunning = true;
    try {
        const files = [];
        let totalBytes = 0;

        async function walk(dir) {
            const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    await walk(full);
                } else if (entry.isFile() && !entry.name.includes(".tmp_")) {
                    const st = await fsp.stat(full).catch(() => null);
                    if (st) {
                        totalBytes += st.size;
                        files.push({ full, size: st.size, atimeMs: st.atimeMs || st.mtimeMs });
                    }
                }
            }
        }

        await walk(storageCacheRoot);
        if (totalBytes <= MAX_CACHE_BYTES) return;

        files.sort((a, b) => a.atimeMs - b.atimeMs);
        for (const f of files) {
            if (totalBytes <= MAX_CACHE_BYTES * 0.8) break;
            await fsp.unlink(f.full).catch(() => {});
            totalBytes -= f.size;
        }
    } catch (_) {
    } finally {
        cachePruneRunning = false;
    }
}

async function putObject({ tenant = null, scope, key, localFilePath = null, buffer = null }) {
    const t = resolveTenantContext(tenant);
    const cleanScope = sanitizeScope(scope);
    const cleanKey = sanitizeKey(key);

    if (!localFilePath && !Buffer.isBuffer(buffer)) {
        throw new Error("putObject requires localFilePath or buffer");
    }

    if (isCpanelStorageTenant(t)) {
        const secret = getTenantSecret(t);
        await uploadViaMultipartPost({
            endpointUrl: t.storage_endpoint_url,
            secret,
            scope: cleanScope,
            key: cleanKey,
            localFilePath,
            buffer
        });

        // Also seed local read-through cache for vault / chat files so immediate reads are instant
        try {
            const cachePath = getCachePath(t.id, cleanScope, cleanKey);
            await fsp.mkdir(path.dirname(cachePath), { recursive: true });
            if (buffer) {
                await fsp.writeFile(cachePath, buffer);
            } else if (localFilePath && fs.existsSync(localFilePath)) {
                await fsp.copyFile(localFilePath, cachePath);
            }
            pruneCacheIfNeeded().catch(() => {});
        } catch (_) {}

        return { mode: "cpanel_php", scope: cleanScope, key: cleanKey };
    }

    const destPath = resolveLocalPath(cleanScope, cleanKey);
    await fsp.mkdir(path.dirname(destPath), { recursive: true });
    if (buffer) {
        await fsp.writeFile(destPath, buffer);
    } else if (path.resolve(localFilePath) !== destPath) {
        try {
            await fsp.rename(localFilePath, destPath);
        } catch (err) {
            if (err.code === "EXDEV") {
                await fsp.copyFile(localFilePath, destPath);
                await fsp.unlink(localFilePath).catch(() => {});
            } else {
                throw err;
            }
        }
    }

    return { mode: "local", scope: cleanScope, key: cleanKey, localPath: destPath };
}

async function existsObject({ tenant = null, scope, key }) {
    const t = resolveTenantContext(tenant);
    const cleanScope = sanitizeScope(scope);
    const cleanKey = sanitizeKey(key);

    if (isCpanelStorageTenant(t)) {
        const secret = getTenantSecret(t);
        const existsUrl = buildSignedCpanelUrl({
            endpointUrl: t.storage_endpoint_url,
            secret,
            action: "exists",
            scope: cleanScope,
            key: cleanKey,
            ttlSeconds: 60
        });
        try {
            await httpRequestJson(existsUrl, { method: "GET" });
            return true;
        } catch (err) {
            if (err.statusCode === 404) {
                return fs.existsSync(resolveLocalPath(cleanScope, cleanKey));
            }
            throw err;
        }
    }

    return fs.existsSync(resolveLocalPath(cleanScope, cleanKey));
}

async function openObjectReadStream({ tenant = null, scope, key }) {
    const t = resolveTenantContext(tenant);
    const cleanScope = sanitizeScope(scope);
    const cleanKey = sanitizeKey(key);

    if (isCpanelStorageTenant(t)) {
        const cachePath = getCachePath(t.id, cleanScope, cleanKey);
        if (fs.existsSync(cachePath)) {
            return fs.createReadStream(cachePath);
        }

        const secret = getTenantSecret(t);
        const getUrl = buildSignedCpanelUrl({
            endpointUrl: t.storage_endpoint_url,
            secret,
            action: "get",
            scope: cleanScope,
            key: cleanKey,
            ttlSeconds: 120,
            disposition: "inline"
        });

        try {
            const remoteStream = await httpDownloadStream(getUrl);
            const passthrough = new PassThrough();

            // Write into local read-through cache while streaming to caller
            fsp.mkdir(path.dirname(cachePath), { recursive: true })
                .then(() => {
                    const tmpCache = `${cachePath}.tmp_${crypto.randomBytes(4).toString("hex")}`;
                    const ws = fs.createWriteStream(tmpCache);
                    remoteStream.on("data", (chunk) => {
                        ws.write(chunk);
                        passthrough.write(chunk);
                    });
                    remoteStream.on("end", () => {
                        ws.end(() => {
                            fsp.rename(tmpCache, cachePath)
                                .then(() => pruneCacheIfNeeded())
                                .catch(() => fsp.unlink(tmpCache).catch(() => {}));
                        });
                        passthrough.end();
                    });
                    remoteStream.on("error", (err) => {
                        ws.destroy();
                        fsp.unlink(tmpCache).catch(() => {});
                        passthrough.destroy(err);
                    });
                })
                .catch(() => {
                    remoteStream.pipe(passthrough);
                });

            return passthrough;
        } catch (err) {
            // Fallback to local disk for legacy files uploaded before cPanel migration
            if (err.statusCode === 404) {
                const legacyPath = resolveLocalPath(cleanScope, cleanKey);
                if (fs.existsSync(legacyPath)) {
                    return fs.createReadStream(legacyPath);
                }
            }
            throw err;
        }
    }

    const localPath = resolveLocalPath(cleanScope, cleanKey);
    if (!fs.existsSync(localPath)) {
        const err = new Error(`File not found: ${cleanScope}/${cleanKey}`);
        err.code = "ENOENT";
        throw err;
    }
    return fs.createReadStream(localPath);
}

async function getObjectBuffer({ tenant = null, scope, key }) {
    const stream = await openObjectReadStream({ tenant, scope, key });
    const chunks = [];
    return new Promise((resolve, reject) => {
        stream.on("data", (c) => chunks.push(c));
        stream.on("error", reject);
        stream.on("end", () => resolve(Buffer.concat(chunks)));
    });
}

async function deleteObject({ tenant = null, scope, key }) {
    if (!key) return;
    const t = resolveTenantContext(tenant);
    const cleanScope = sanitizeScope(scope);
    const cleanKey = sanitizeKey(key);

    if (isCpanelStorageTenant(t)) {
        try {
            const secret = getTenantSecret(t);
            await deleteViaFormPost({
                endpointUrl: t.storage_endpoint_url,
                secret,
                scope: cleanScope,
                key: cleanKey
            });
        } catch (err) {
            console.warn("[StorageService] Remote delete warning:", err.message);
        }

        try {
            const cachePath = getCachePath(t.id, cleanScope, cleanKey);
            if (fs.existsSync(cachePath)) {
                await fsp.unlink(cachePath).catch(() => {});
            }
        } catch (_) {}
    }

    try {
        const localPath = resolveLocalPath(cleanScope, cleanKey);
        if (fs.existsSync(localPath)) {
            await fsp.unlink(localPath).catch(() => {});
        }
    } catch (_) {}
}

async function testExternalStorage({ endpointUrl, secret }) {
    const cleanUrl = await validateExternalStorageUrl(endpointUrl);
    const cleanSecret = String(secret || "").trim();
    if (!cleanSecret || cleanSecret.length < 16) {
        const err = new Error("Storage secret key is required (minimum 16 characters).");
        err.statusCode = 400;
        throw err;
    }

    const startedAt = Date.now();
    const pingUrl = buildSignedCpanelUrl({
        endpointUrl: cleanUrl,
        secret: cleanSecret,
        action: "ping",
        ttlSeconds: 60
    });
    const pingRes = await httpRequestJson(pingUrl, { method: "GET" });

    // Full write -> read -> delete probe
    const probeKey = `interlink_probe_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.txt`;
    const probePayload = Buffer.from(`interlink-probe-${Date.now()}`, "utf8");

    await uploadViaMultipartPost({
        endpointUrl: cleanUrl,
        secret: cleanSecret,
        scope: "public",
        key: probeKey,
        buffer: probePayload
    });

    const getUrl = buildSignedCpanelUrl({
        endpointUrl: cleanUrl,
        secret: cleanSecret,
        action: "get",
        scope: "public",
        key: probeKey,
        ttlSeconds: 60,
        disposition: "inline"
    });
    const stream = await httpDownloadStream(getUrl);
    const readChunks = [];
    await new Promise((resolve, reject) => {
        stream.on("data", (c) => readChunks.push(c));
        stream.on("error", reject);
        stream.on("end", resolve);
    });
    const readBack = Buffer.concat(readChunks).toString("utf8");
    if (readBack !== probePayload.toString("utf8")) {
        throw new Error("cPanel storage read-back verification mismatch.");
    }

    await deleteViaFormPost({
        endpointUrl: cleanUrl,
        secret: cleanSecret,
        scope: "public",
        key: probeKey
    });

    return {
        success: true,
        endpointUrl: cleanUrl,
        phpVersion: pingRes.data?.phpVersion || "unknown",
        storageRoot: pingRes.data?.storageRoot || null,
        latencyMs: Date.now() - startedAt
    };
}

module.exports = {
    VALID_SCOPES,
    storageCacheRoot,
    sanitizeKey,
    sanitizeScope,
    isCpanelStorageTenant,
    generateStorageSecret,
    generateCpanelStorageScript,
    signCpanelRequest,
    buildSignedCpanelUrl,
    getSignedDownloadUrl,
    putObject,
    existsObject,
    openObjectReadStream,
    getObjectBuffer,
    deleteObject,
    testExternalStorage
};
