const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { tempUploadDir } = require("../services/vaultStorageService.js");

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        if (!fs.existsSync(tempUploadDir)) {
            fs.mkdirSync(tempUploadDir, { recursive: true });
        }
        cb(null, tempUploadDir);
    },
    filename: (req, file, cb) => {
        const rnd = crypto.randomBytes(8).toString("hex");
        const safeExt = path.extname(file.originalname || "").replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
        cb(null, `stage-${Date.now()}-${rnd}${safeExt}`);
    }
});

// Upper safety cap (100MB per file); tenant/company/user policies enforce exact limits downstream.
const docUpload = multer({
    storage,
    limits: {
        fileSize: 100 * 1024 * 1024,
        files: 20
    }
});

const cleanupTempFiles = (files = []) => {
    for (const f of files) {
        if (f?.path && fs.existsSync(f.path)) {
            fs.unlink(f.path, () => {});
        }
    }
};

module.exports = {
    docUpload,
    cleanupTempFiles
};
