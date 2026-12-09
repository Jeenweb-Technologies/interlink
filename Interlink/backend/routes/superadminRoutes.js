const express = require("express");
const {
    getDeveloperStats,
    getAllOrganizations,
    updateOrganizationStatus,
    createOrganization,
    getAvailableModules,
    updateOrganizationModules
} = require("../controllers/superadminController.js");
const { verifyToken, verifySuperAdmin } = require("../middleware/authMiddleware.js");

const router = express.Router();

// All superadmin routes require valid token and superadmin/developer role
router.use(verifyToken);
router.use(verifySuperAdmin);

router.get("/stats", getDeveloperStats);
router.get("/modules", getAvailableModules);
router.get("/organizations", getAllOrganizations);
router.post("/organizations", createOrganization);
router.patch("/organizations/:id/status", updateOrganizationStatus);
router.put("/organizations/:id/modules", updateOrganizationModules);

module.exports = router;
