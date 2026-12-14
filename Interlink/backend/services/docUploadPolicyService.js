const path = require("path");

const DEFAULT_BLOCKED_EXTENSIONS = new Set([
    ".exe", ".dll", ".bat", ".cmd", ".sh", ".ps1", ".vbs", ".vbe",
    ".js", ".jse", ".wsf", ".wsh", ".msi", ".msp", ".scr", ".pif",
    ".com", ".jar", ".hta", ".cpl", ".reg", ".sys", ".drv"
]);

const PREVIEWABLE_EXTENSIONS = new Set([
    ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp",
    ".docx", ".xls", ".xlsx",
    ".txt", ".csv", ".md"
]);

const PREVIEWABLE_MIMES = new Set([
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/plain",
    "text/csv",
    "text/markdown"
]);

const normalizeExt = (raw = "") => {
    const clean = String(raw || "").trim().toLowerCase();
    if (!clean) return "";
    return clean.startsWith(".") ? clean : `.${clean}`;
};

/**
 * Validate file extension, max file size, and previewable format handling
 * against the active tenant/company storage policy before vault commit.
 */
const evaluateUploadPolicy = ({ originalName, mimeType, sizeBytes, policy }) => {
    const ext = path.extname(String(originalName || "")).toLowerCase();
    const blocked = new Set([
        ...DEFAULT_BLOCKED_EXTENSIONS,
        ...((policy?.blocked_extensions || []).map(normalizeExt).filter(Boolean))
    ]);

    if (blocked.has(ext)) {
        return {
            allowed: false,
            code: "BLOCKED_FILE_TYPE",
            message: `File type "${ext || "unknown"}" is blocked by enterprise security policy.`
        };
    }

    const allowedList = Array.isArray(policy?.allowed_extensions) ? policy.allowed_extensions.map(normalizeExt).filter(Boolean) : [];
    if (allowedList.length > 0 && !allowedList.includes(ext)) {
        return {
            allowed: false,
            code: "EXTENSION_NOT_ALLOWED",
            message: `File extension "${ext}" is not in the permitted extensions policy.`
        };
    }

    const maxFileSize = Number(policy?.max_file_size_bytes || 50 * 1024 * 1024);
    if (sizeBytes > maxFileSize) {
        return {
            allowed: false,
            code: "FILE_TOO_LARGE",
            message: `File exceeds the maximum allowed file size of ${Math.round(maxFileSize / (1024 * 1024))} MB.`
        };
    }

    const isPreviewSupported =
        PREVIEWABLE_EXTENSIONS.has(ext) || PREVIEWABLE_MIMES.has(String(mimeType || "").toLowerCase());
    const unsupportedMode = policy?.unsupported_handling_mode || "store_no_preview";

    if (!isPreviewSupported && unsupportedMode === "block_upload") {
        return {
            allowed: false,
            code: "UNSUPPORTED_FORMAT_BLOCKED",
            message: `Format "${ext || mimeType}" has no supported preview and is blocked by policy.`
        };
    }

    return {
        allowed: true,
        extension: ext,
        isPreviewSupported,
        unsupportedMode
    };
};

module.exports = {
    DEFAULT_BLOCKED_EXTENSIONS,
    PREVIEWABLE_EXTENSIONS,
    PREVIEWABLE_MIMES,
    evaluateUploadPolicy
};
