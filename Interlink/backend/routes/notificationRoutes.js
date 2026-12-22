const express = require("express");
const router = express.Router();
const notificationController = require("../controllers/notificationController.js");
const { verifyToken } = require("../middleware/authMiddleware.js");

router.use(verifyToken);

router.get("/", notificationController.getNotifications);
router.post("/device-token", notificationController.registerDeviceToken);
router.delete("/device-token", notificationController.unregisterDeviceToken);
router.put("/read-all", notificationController.markAllAsRead);
router.put("/:id/read", notificationController.markAsRead);
router.delete("/:id", notificationController.removeNotification);

module.exports = router;

