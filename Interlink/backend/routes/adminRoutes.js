const express = require("express");

const {
    fetchUsers,
    createUserByAdmin,
    updateUserByAdmin,
    approveDeviceController,
    rejectDeviceController,
    revokeDeviceController,
    fetchAuditLogs,
    fetchUserAuditLogs,
    fetchActivityLogs,
    fetchPendingDevices,
    toggleUserActiveController
} = require("../controllers/adminController.js");
const { verifyToken, verifyAdmin, verifyPermission, verifyReportPermission } = require("../middleware/authMiddleware.js");

const router = express.Router();

router.get("/users", verifyToken, verifyPermission("user_master", "read"), fetchUsers);
router.post("/create-user", verifyToken, verifyPermission("user_master", "write"), createUserByAdmin);
router.put("/user/:id", verifyToken, verifyPermission("user_master", "update"), updateUserByAdmin);
router.patch("/user/:id/toggle-active", verifyToken, verifyPermission("user_master", "update"), toggleUserActiveController);

router.get("/pending-devices", verifyToken, verifyPermission("device_approval", "read"), fetchPendingDevices);
router.put("/approve-device/:deviceRowId", verifyToken, verifyPermission("device_approval", "write"), approveDeviceController);
router.put("/reject-device/:deviceRowId", verifyToken, verifyPermission("device_approval", "write"), rejectDeviceController);
router.put("/revoke-device/:userId", verifyToken, verifyPermission("device_approval", "write"), revokeDeviceController);

router.get("/audit-logs", verifyToken, verifyPermission("device_approval", "read"), fetchAuditLogs);
router.get("/audit-logs/:userId", verifyToken, verifyPermission("device_approval", "read"), fetchUserAuditLogs);
router.get('/activity-logs', verifyToken, verifyReportPermission, fetchActivityLogs);

module.exports = router;    