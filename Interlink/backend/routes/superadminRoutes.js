const express = require("express");
const {
    getDeveloperStats,
    getAllOrganizations,
    updateOrganizationStatus,
    createOrganization,
    getAvailableModules,
    updateOrganizationModules,
    checkSlugAvailability,
    runTenantMigrationsController,
    testExternalDbController,
    getProvisioningJobStatusController,
    generateCpanelStorageScriptController,
    testExternalStorageController,
    updateOrganizationStorageController
} = require("../controllers/superadminController.js");
const { verifyToken, verifySuperAdmin } = require("../middleware/authMiddleware.js");

const router = express.Router();

// All superadmin routes require valid token and superadmin/developer role
router.use(verifyToken);
router.use(verifySuperAdmin);

router.get("/stats", getDeveloperStats);
router.get("/modules", getAvailableModules);
router.get("/check-slug", checkSlugAvailability);
router.get("/organizations", getAllOrganizations);
router.post("/organizations", createOrganization);
router.patch("/organizations/:id/status", updateOrganizationStatus);
router.put("/organizations/:id/modules", updateOrganizationModules);
router.put("/organizations/:id/storage", updateOrganizationStorageController);
router.post("/migrations/run", runTenantMigrationsController);
router.post("/test-external-db", testExternalDbController);
router.post("/generate-cpanel-storage-script", generateCpanelStorageScriptController);
router.post("/test-external-storage", testExternalStorageController);
router.get("/provisioning-jobs/:jobId", getProvisioningJobStatusController);

module.exports = router;
