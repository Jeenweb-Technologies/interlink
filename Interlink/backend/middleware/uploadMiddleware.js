const multer = require("multer");
const path = require("path");
const fs = require("fs");
const fsp = fs.promises;
const { uploadTempDir, getTenantUploadDir } = require("../config/uploadConfig");
const { isMultiTenantDbEnabled } = require("../config/masterDb");
const { getCurrentTenant, getTenantContext, runWithTenantContext } = require("../config/tenantContext");
const storageService = require("../services/storageService");

const BLOCKED_PUBLIC_UPLOAD_EXTS = new Set([
    ".exe", ".dll", ".bat", ".cmd", ".sh", ".ps1", ".vbs", ".vbe",
    ".js", ".jse", ".wsf", ".wsh", ".msi", ".msp", ".scr", ".pif",
    ".com", ".jar", ".hta", ".cpl", ".reg", ".sys", ".drv",
    ".html", ".htm", ".xhtml", ".svg"
]);

function blockDangerousExtsFilter(req, file, cb) {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    if (BLOCKED_PUBLIC_UPLOAD_EXTS.has(ext) || String(file.mimetype || "").toLowerCase() === "image/svg+xml") {
        return cb(new Error(`File type "${ext || file.mimetype}" is blocked for security reasons.`));
    }
    cb(null, true);
}

function buildStorageKey(req, file, { scope, prefix, defaultExt = "" }) {
    const tenantId = req?.tenant?.id || getCurrentTenant()?.id || req?.user?.organization_id || null;
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(String(file.originalname || "")) || defaultExt;
    const safePrefix = prefix || file.fieldname || "file";
    const baseName = `${safePrefix}-${uniqueSuffix}${ext}`;

    if (scope === "public" && isMultiTenantDbEnabled() && tenantId) {
        getTenantUploadDir(tenantId);
        return `tenant_${Number(tenantId)}/${baseName}`;
    }
    return baseName;
}

function registerTempCleanup(req, file) {
    if (!req || !req.res || req._tempUploadCleanupRegistered) return;
    req._tempUploadCleanupRegistered = true;
    req.res.on("finish", () => {
        const collected = [];
        if (req.file) collected.push(req.file);
        if (Array.isArray(req.files)) {
            collected.push(...req.files);
        } else if (req.files && typeof req.files === "object") {
            Object.values(req.files).forEach((arr) => {
                if (Array.isArray(arr)) collected.push(...arr);
            });
        }
        collected.forEach((f) => {
            if (f && !f._persisted && f.path && f.path.startsWith(uploadTempDir) && fs.existsSync(f.path)) {
                fs.unlink(f.path, () => {});
            }
        });
    });
    void file;
}

function createScopedMulter({
    scope = "public",
    prefix = null,
    defaultExt = "",
    maxBytes = 10 * 1024 * 1024,
    fileFilter = blockDangerousExtsFilter
} = {}) {
    const storage = multer.diskStorage({
        destination: (req, file, cb) => {
            if (!fs.existsSync(uploadTempDir)) {
                fs.mkdirSync(uploadTempDir, { recursive: true });
            }
            cb(null, uploadTempDir);
        },
        filename: (req, file, cb) => {
            const storageKey = buildStorageKey(req, file, { scope, prefix, defaultExt });
            file.storageScope = scope;
            file.storageKey = storageKey;
            registerTempCleanup(req, file);
            // Flat temp filename on disk inside _tmp; file.storageKey holds the logical relative key
            const tempFlatName = `${Date.now()}-${Math.round(Math.random() * 1e9)}-${path.basename(storageKey)}`;
            cb(null, tempFlatName);
        }
    });

    const instance = multer({
        storage,
        limits: { fileSize: maxBytes },
        fileFilter
    });

    // Preserve legacy file.filename === logical storageKey (e.g. "tenant_5/logo-123.png")
    const wrapMethod = (methodName) => {
        const orig = instance[methodName].bind(instance);
        return (...args) => {
            const mw = orig(...args);
            return (req, res, next) => {
                const activeTenantCtx = getTenantContext();
                mw(req, res, (err) => {
                    const proceed = () => {
                        if (err) return next(err);
                        const normalize = (f) => {
                            if (!f) return;
                            f.tempPath = f.path;
                            if (f.storageKey) {
                                f.filename = f.storageKey;
                            }
                        };
                        if (req.file) normalize(req.file);
                        if (Array.isArray(req.files)) {
                            req.files.forEach(normalize);
                        } else if (req.files && typeof req.files === "object") {
                            Object.values(req.files).forEach((arr) => {
                                if (Array.isArray(arr)) arr.forEach(normalize);
                            });
                        }
                        return next();
                    };
                    if (activeTenantCtx) {
                        return runWithTenantContext(activeTenantCtx, proceed);
                    }
                    return proceed();
                });
            };
        };
    };

    return {
        single: wrapMethod("single"),
        array: wrapMethod("array"),
        fields: wrapMethod("fields"),
        any: wrapMethod("any"),
        none: instance.none.bind(instance)
    };
}

async function persistUploadedFile(req, file, scopeOverride = null) {
    if (!file) return null;
    if (file._persisted) {
        return { scope: file.storageScope || scopeOverride || "public", key: file.storageKey || file.filename };
    }

    const scope = scopeOverride || file.storageScope || "public";
    const key = file.storageKey || file.filename;
    const localTempPath = file.tempPath || file.path;

    await storageService.putObject({
        tenant: req?.tenant || getCurrentTenant() || null,
        scope,
        key,
        localFilePath: localTempPath
    });

    if (localTempPath && fs.existsSync(localTempPath)) {
        await fsp.unlink(localTempPath).catch(() => {});
    }

    file._persisted = true;
    return { scope, key };
}

async function persistUploadedFiles(req, files, scopeOverride = null) {
    if (!Array.isArray(files) || files.length === 0) return [];
    const results = [];
    for (const f of files) {
        results.push(await persistUploadedFile(req, f, scopeOverride));
    }
    return results;
}

function cleanupTempFile(file) {
    const p = file?.tempPath || file?.path;
    if (p && fs.existsSync(p)) {
        fs.unlink(p, () => {});
    }
}

const upload = createScopedMulter({
    scope: "public",
    maxBytes: 10 * 1024 * 1024,
    fileFilter: blockDangerousExtsFilter
});

upload.createScopedMulter = createScopedMulter;
upload.persistUploadedFile = persistUploadedFile;
upload.persistUploadedFiles = persistUploadedFiles;
upload.cleanupTempFile = cleanupTempFile;
upload.BLOCKED_PUBLIC_UPLOAD_EXTS = BLOCKED_PUBLIC_UPLOAD_EXTS;

module.exports = upload;
