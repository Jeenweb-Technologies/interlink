const path = require("path");
const fs = require("fs");

const rawUploadDir = process.env.UPLOAD_DIR || "uploads";

// Resolve upload directory path. If relative, resolve from Backend root directory.
const uploadDir = path.isAbsolute(rawUploadDir)
    ? rawUploadDir
    : path.resolve(__dirname, "..", rawUploadDir);

// Private storage directory for permission-controlled chat attachments (never exposed via /uploads static middleware)
const privateChatDir = path.resolve(uploadDir, "..", "private_chat_uploads");

// Temporary staging directory for uploads before flushing to local or external storage
const uploadTempDir = path.join(uploadDir, "_tmp");

// Ensure directories exist
[uploadDir, privateChatDir, uploadTempDir].forEach((dirPath) => {
    if (!fs.existsSync(dirPath)) {
        try {
            fs.mkdirSync(dirPath, { recursive: true });
        } catch (err) {
            console.error(`Failed to create directory at ${dirPath}:`, err);
        }
    }
});

module.exports = {
    uploadDir,
    privateChatDir,
    uploadTempDir,
    uploadBaseUrl: process.env.UPLOAD_BASE_URL || "/uploads",
    serveMethod: process.env.UPLOAD_SERVE_METHOD || "express",

    getTenantUploadDir: (tenantId = null) => {
        if (!tenantId) return uploadDir;
        const dir = path.join(uploadDir, `tenant_${Number(tenantId)}`);
        if (!fs.existsSync(dir)) {
            try {
                fs.mkdirSync(dir, { recursive: true });
            } catch (_) {}
        }
        return dir;
    },

    removeUploadFile: (fileUrl, tenantId = null) => {
        if (!fileUrl || typeof fileUrl !== "string" || !fileUrl.startsWith("/uploads/")) return;
        const filename = path.basename(fileUrl);
        if (!filename) return;
        const candidates = [];
        if (tenantId) {
            candidates.push(path.join(uploadDir, `tenant_${Number(tenantId)}`, filename));
        }
        candidates.push(path.join(uploadDir, filename));
        for (const fullPath of candidates) {
            if (fs.existsSync(fullPath)) {
                try { fs.unlinkSync(fullPath); } catch (_) {}
            }
        }
    },
    
    // Helper to generate host-aware or relative public URL for a file
    getFileUrl: (filename, req = null) => {
        const cleanFilename = String(filename || "").replace(/^\/+/, "");
        if (req && req.tenant?.slug) {
            const { buildTenantUrl } = require("../utils/tenantSlug.js");
            return `${buildTenantUrl(req.tenant.slug)}/uploads/${cleanFilename}`;
        }
        const envBase = (process.env.UPLOAD_BASE_URL || "").trim();
        if (envBase && !/^https?:\/\/(www\.)?myinterlink\.in\/uploads\/?$/i.test(envBase)) {
            const cleanBaseUrl = envBase.endsWith("/") ? envBase.slice(0, -1) : envBase;
            return `${cleanBaseUrl}/${cleanFilename}`;
        }
        return `/uploads/${cleanFilename}`;
    }
};
