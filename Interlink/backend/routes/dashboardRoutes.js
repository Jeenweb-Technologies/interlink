const express = require("express");
const router = express.Router();
const dashboardController = require("../controllers/dashboardController.js");
const { verifyToken } = require("../middleware/authMiddleware.js");
const upload = require("../middleware/uploadMiddleware.js");

const bgUpload = upload.createScopedMulter({
    scope: "public",
    prefix: "dash-bg",
    maxBytes: 8 * 1024 * 1024
});

const handleBgUpload = (req, res, next) => {
    bgUpload.single("background")(req, res, (err) => {
        if (err) {
            return res.status(400).json({
                success: false,
                message: err.message || "Invalid background image upload"
            });
        }
        next();
    });
};

router.use(verifyToken);

router.get("/preferences", dashboardController.getPreferences);
router.put("/preferences", dashboardController.updatePreferences);
router.delete("/preferences", dashboardController.resetPreferences);
router.post("/background", handleBgUpload, dashboardController.uploadDashboardBackground);
router.delete("/background", dashboardController.resetDashboardBackground);
router.get("/activity", dashboardController.getRecentActivity);

module.exports = router;
