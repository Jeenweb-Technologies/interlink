const express = require("express");

const {
    login,
    logout,
    getTenantInfo,
    findWorkspace,
    registerOrganization,
    getProfileController,
    updateProfileController,
    changePasswordController,
    requestDeviceRegistration,
    getMyPermissions,
    getActiveUsersController,
    getSidebarPreferencesController,
    updateSidebarPreferencesController
} = require("../controllers/authControllers.js");
const { verifyToken } = require("../middleware/authMiddleware.js");

const router = express.Router();

router.get("/tenant-info", getTenantInfo);
router.get("/find-workspace", findWorkspace);
router.post("/login", login);
router.post("/register-org", registerOrganization);
router.post("/register-company", registerOrganization);
router.post("/request-device", requestDeviceRegistration);
router.post("/logout", logout);
router.get("/profile", verifyToken, getProfileController);
router.put("/update-profile", verifyToken, updateProfileController);
router.put("/change-password", verifyToken, changePasswordController);
router.get("/my-permissions", verifyToken, getMyPermissions);
router.get("/active-users", verifyToken, getActiveUsersController);
router.get("/sidebar-preferences", verifyToken, getSidebarPreferencesController);
router.put("/sidebar-preferences", verifyToken, updateSidebarPreferencesController);

module.exports = router;