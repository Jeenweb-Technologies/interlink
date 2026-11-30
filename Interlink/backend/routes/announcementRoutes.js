const express = require("express");
const router = express.Router();
const announcementController = require("../controllers/announcementController.js");
const { verifyToken } = require("../middleware/authMiddleware.js");
const upload = require("../middleware/uploadMiddleware.js");

// Apply verifyToken to all announcement routes
router.use(verifyToken);

// Feed & Stats & Audience Metadata
router.get("/", announcementController.getFeed);
router.get("/stats", announcementController.getStats);
router.get("/targets", announcementController.getAudienceMetadata);
router.post("/batch-views", announcementController.recordBatchViews);

// Single Announcement & CRUD
router.get("/:id", announcementController.getAnnouncement);
router.post("/", upload.array("files", 10), announcementController.create);
router.put("/:id", upload.array("files", 10), announcementController.update);
router.delete("/:id", announcementController.remove);

// Pin & Archive Governance
router.patch("/:id/pin", announcementController.togglePin);
router.patch("/:id/archive", announcementController.toggleArchive);

// Delivery Tracking & Acknowledgements
router.post("/:id/view", announcementController.recordView);
router.post("/:id/acknowledge", announcementController.acknowledge);
router.get("/:id/acknowledgements", announcementController.getAcknowledgementReport);

// Comments & Q&A
router.get("/:id/comments", announcementController.getComments);
router.post("/:id/comments", announcementController.addComment);
router.delete("/comments/:commentId", announcementController.removeComment);

module.exports = router;
