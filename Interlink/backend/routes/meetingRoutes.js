const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const multer = require("multer");
const path = require("path");
const uploadConfig = require("../config/uploadConfig.js");
const meetingController = require("../controllers/meetingController.js");
const { verifyToken, requireModule } = require("../middleware/authMiddleware.js");
const db = require("../config/db.js");
const { isModuleEnabledForOrg } = require("../services/moduleService.js");

const whiteboardImageStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadConfig.uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        const ext = path.extname(file.originalname || "") || ".png";
        cb(null, "wb-" + uniqueSuffix + ext);
    }
});

const uploadWhiteboardImg = multer({
    storage: whiteboardImageStorage,
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype && file.mimetype.startsWith("image/")) {
            cb(null, true);
        } else {
            cb(new Error("Only image files are allowed on the whiteboard"));
        }
    }
});

const handleWhiteboardImageUpload = (req, res, next) => {
    uploadWhiteboardImg.single("image")(req, res, (err) => {
        if (err) {
            return res.status(400).json({ success: false, message: err.message || "Invalid image upload" });
        }
        next();
    });
};

// Optional auth helper for guest entry endpoints
const optionalAuth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
            const token = authHeader.split(" ")[1];
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            req.user = decoded;
            const headerCompId = req.headers["x-company-id"] || req.headers["company-id"];
            if (headerCompId) {
                const parsed = parseInt(headerCompId, 10);
                if (!isNaN(parsed) && parsed > 0) {
                    req.user.company_id = parsed;
                }
            }
        } catch (e) {
            req.user = null;
        }
    } else {
        req.user = null;
    }
    next();
};

// Enforce 'meetings' module for both authenticated users and guest room links
const requireMeetingsForRoom = async (req, res, next) => {
    try {
        if (req.user) {
            const role = String(req.user.role || "").toLowerCase();
            if (role === "super_admin" || role === "super admin" || role === "developer") {
                return next();
            }
            const userOrgId = req.user.organization_id || 1;
            const enabled = await isModuleEnabledForOrg(userOrgId, "meetings");
            if (!enabled) {
                return res.status(403).json({
                    success: false,
                    code: "MODULE_NOT_ENABLED",
                    module: "meetings",
                    message: "The 'meetings' module is not enabled for your organization."
                });
            }
        }

        const { roomCode, meetingId } = req.params;
        if (roomCode || meetingId) {
            const [rows] = roomCode
                ? await db.execute("SELECT organization_id FROM meetings WHERE room_code = ? LIMIT 1", [roomCode])
                : await db.execute("SELECT organization_id FROM meetings WHERE id = ? LIMIT 1", [meetingId]);
            if (rows.length > 0) {
                const orgId = rows[0].organization_id || 1;
                const enabled = await isModuleEnabledForOrg(orgId, "meetings");
                if (!enabled) {
                    return res.status(403).json({
                        success: false,
                        code: "MODULE_NOT_ENABLED",
                        module: "meetings",
                        message: "Video meetings are not enabled for this organization."
                    });
                }
            }
        }
        return next();
    } catch (error) {
        console.error("requireMeetingsForRoom error:", error);
        return res.status(500).json({ success: false, message: "Failed to verify meeting module entitlement" });
    }
};

const requireMeetingsAuth = [verifyToken, requireModule("meetings")];

// ─── Protected CRUD & Scheduling Endpoints ─────────────────────────
router.post("/instant", ...requireMeetingsAuth, meetingController.createInstantMeeting);
router.post("/schedule", ...requireMeetingsAuth, meetingController.scheduleMeeting);
router.get("/", ...requireMeetingsAuth, meetingController.listMeetings);
router.get("/summary/:id", ...requireMeetingsAuth, meetingController.getMeetingSummary);

// ─── Room & Access Endpoints (Allow Guests or Authenticated Users) ───
router.get("/room/:roomCode", optionalAuth, requireMeetingsForRoom, meetingController.getMeetingDetails);
router.post("/:roomCode/token", optionalAuth, requireMeetingsForRoom, meetingController.generateMeetingToken);
router.post("/:roomCode/lobby", optionalAuth, requireMeetingsForRoom, meetingController.joinLobby);

// ─── Host Control & Invite Endpoints ────────────────────────────────
router.post("/:roomCode/invite", ...requireMeetingsAuth, meetingController.inviteParticipants);
router.post("/:roomCode/invite-response", ...requireMeetingsAuth, meetingController.respondToInvite);
router.put("/:roomCode/participants/:participantId/admit", ...requireMeetingsAuth, meetingController.admitParticipant);
router.put("/:roomCode/participants/:participantId/deny", ...requireMeetingsAuth, meetingController.denyParticipant);
router.post("/:roomCode/cancel", ...requireMeetingsAuth, meetingController.cancelMeeting);
router.post("/:roomCode/end", ...requireMeetingsAuth, meetingController.endMeetingSession);

// ─── Whiteboard Endpoints ───────────────────────────────────────────
router.get("/:meetingId/whiteboard", optionalAuth, requireMeetingsForRoom, meetingController.getMeetingWhiteboard);
router.post("/:meetingId/whiteboard", optionalAuth, requireMeetingsForRoom, meetingController.saveMeetingWhiteboard);
router.post("/:meetingId/whiteboard/image", optionalAuth, requireMeetingsForRoom, handleWhiteboardImageUpload, meetingController.uploadWhiteboardImage);

// ─── Collaborative Notes Endpoints ──────────────────────────────────
router.get("/:meetingId/notes", optionalAuth, requireMeetingsForRoom, meetingController.getNotes);
router.post("/:meetingId/notes", ...requireMeetingsAuth, meetingController.saveNotes);

// ─── Recordings Endpoints ───────────────────────────────────────────
router.post("/:meetingId/recordings", ...requireMeetingsAuth, meetingController.recordMeeting);

module.exports = router;
