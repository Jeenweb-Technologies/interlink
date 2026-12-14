const express = require("express");
const router = express.Router();
const dashboardController = require("../controllers/dashboardController.js");
const { verifyToken } = require("../middleware/authMiddleware.js");

router.use(verifyToken);

router.get("/preferences", dashboardController.getPreferences);
router.put("/preferences", dashboardController.updatePreferences);
router.delete("/preferences", dashboardController.resetPreferences);
router.get("/activity", dashboardController.getRecentActivity);

module.exports = router;
