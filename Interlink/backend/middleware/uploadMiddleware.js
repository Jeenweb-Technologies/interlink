const multer = require("multer");
const path = require("path");
const { uploadDir, getTenantUploadDir } = require("../config/uploadConfig");
const { isMultiTenantDbEnabled } = require("../config/masterDb");
const { getCurrentTenant } = require("../config/tenantContext");

const BLOCKED_PUBLIC_UPLOAD_EXTS = new Set([
    ".exe", ".dll", ".bat", ".cmd", ".sh", ".ps1", ".vbs", ".vbe",
    ".js", ".jse", ".wsf", ".wsh", ".msi", ".msp", ".scr", ".pif",
    ".com", ".jar", ".hta", ".cpl", ".reg", ".sys", ".drv",
    ".html", ".htm", ".xhtml", ".svg"
]);

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const tenantId = req?.tenant?.id || getCurrentTenant()?.id || req?.user?.organization_id || null;
        if (isMultiTenantDbEnabled() && tenantId) {
            return cb(null, getTenantUploadDir(tenantId));
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB file limit
    fileFilter: (req, file, cb) => {
        const ext = path.extname(String(file.originalname || "")).toLowerCase();
        if (BLOCKED_PUBLIC_UPLOAD_EXTS.has(ext) || String(file.mimetype || "").toLowerCase() === "image/svg+xml") {
            return cb(new Error(`File type "${ext || file.mimetype}" is blocked for security reasons.`));
        }
        cb(null, true);
    }
});

module.exports = upload;
