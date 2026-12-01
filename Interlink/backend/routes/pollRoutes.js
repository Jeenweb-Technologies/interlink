const express = require("express");
const router = express.Router();
const pollController = require("../controllers/pollController.js");
const { verifyToken } = require("../middleware/authMiddleware.js");

// Apply verifyToken to all poll routes
router.use(verifyToken);

// Feed & Stats & Audience Metadata
router.get("/", pollController.getFeed);
router.get("/stats", pollController.getStats);
router.get("/targets", pollController.getAudienceMetadata);

// Single Poll Details & Voting
router.get("/:id", pollController.getDetails);
router.post("/", pollController.create);
router.put("/:id", pollController.update);
router.delete("/:id", pollController.remove);

// Response Submission (Vote / Submit Survey)
router.post("/:id/submit", pollController.submit);

// Analytics & Export
router.get("/:id/results", pollController.getResults);
router.get("/:id/export", pollController.exportResults);

// Lifecycle & Governance Actions
router.patch("/:id/status", pollController.toggleStatus);
router.patch("/:id/pin", pollController.togglePin);
router.post("/:id/purge", pollController.purgeRetention);

module.exports = router;
