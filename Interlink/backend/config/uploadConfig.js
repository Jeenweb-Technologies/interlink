const path = require("path");
const fs = require("fs");

const rawUploadDir = process.env.UPLOAD_DIR || "uploads";

// Resolve upload directory path. If relative, resolve from Backend root directory.
const uploadDir = path.isAbsolute(rawUploadDir)
    ? rawUploadDir
    : path.resolve(__dirname, "..", rawUploadDir);

// Private storage directory for permission-controlled chat attachments (never exposed via /uploads static middleware)
const privateChatDir = path.resolve(uploadDir, "..", "private_chat_uploads");

// Ensure directories exist
[uploadDir, privateChatDir].forEach((dirPath) => {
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
    uploadBaseUrl: process.env.UPLOAD_BASE_URL || "https://interlink.jeenhost.in/uploads",
    serveMethod: process.env.UPLOAD_SERVE_METHOD || "express",
    
    // Helper to generate public URL for a file
    getFileUrl: (filename) => {
        const baseUrl = process.env.UPLOAD_BASE_URL || "https://interlink.jeenhost.in/uploads";
        const cleanBaseUrl = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
        const cleanFilename = filename.startsWith("/") ? filename.slice(1) : filename;
        return `${cleanBaseUrl}/${cleanFilename}`;
    }
};
