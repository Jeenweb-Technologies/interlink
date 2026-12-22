const {
    getUserNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    upsertUserPushToken,
    removeUserPushToken
} = require("../models/notificationModel.js");

exports.getNotifications = async (req, res) => {
    try {
        const userId = req.user?.id;
        const limit = req.query.limit || 30;
        const { notifications, unreadCount } = await getUserNotifications(userId, limit);

        return res.status(200).json({
            success: true,
            unreadCount,
            data: notifications
        });
    } catch (err) {
        console.error("[NotificationController] getNotifications error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to load notifications"
        });
    }
};

exports.markAsRead = async (req, res) => {
    try {
        const userId = req.user?.id;
        const notificationId = parseInt(req.params.id, 10);
        await markNotificationRead(notificationId, userId);

        return res.status(200).json({
            success: true,
            message: "Notification marked as read"
        });
    } catch (err) {
        console.error("[NotificationController] markAsRead error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to mark notification as read"
        });
    }
};

exports.markAllAsRead = async (req, res) => {
    try {
        const userId = req.user?.id;
        await markAllNotificationsRead(userId);

        return res.status(200).json({
            success: true,
            message: "All notifications marked as read"
        });
    } catch (err) {
        console.error("[NotificationController] markAllAsRead error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to mark notifications as read"
        });
    }
};

exports.removeNotification = async (req, res) => {
    try {
        const userId = req.user?.id;
        const notificationId = parseInt(req.params.id, 10);
        await deleteNotification(notificationId, userId);

        return res.status(200).json({
            success: true,
            message: "Notification deleted"
        });
    } catch (err) {
        console.error("[NotificationController] removeNotification error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to delete notification"
        });
    }
};

exports.registerDeviceToken = async (req, res) => {
    try {
        const userId = req.user?.id;
        const { fcmToken, deviceId, platform = "android" } = req.body || {};

        if (!fcmToken || typeof fcmToken !== "string" || !fcmToken.trim()) {
            return res.status(400).json({
                success: false,
                message: "fcmToken is required"
            });
        }
        if (!deviceId || typeof deviceId !== "string" || !deviceId.trim()) {
            return res.status(400).json({
                success: false,
                message: "deviceId is required"
            });
        }

        await upsertUserPushToken({
            userId,
            deviceId: deviceId.trim(),
            fcmToken: fcmToken.trim(),
            platform
        });

        return res.status(200).json({
            success: true,
            message: "Device push token registered"
        });
    } catch (err) {
        console.error("[NotificationController] registerDeviceToken error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to register device token"
        });
    }
};

exports.unregisterDeviceToken = async (req, res) => {
    try {
        const userId = req.user?.id;
        const { fcmToken = null, deviceId = null } = req.body || {};

        if (!fcmToken && !deviceId) {
            return res.status(400).json({
                success: false,
                message: "fcmToken or deviceId is required"
            });
        }

        await removeUserPushToken({
            userId,
            deviceId: deviceId ? String(deviceId).trim() : null,
            fcmToken: fcmToken ? String(fcmToken).trim() : null
        });

        return res.status(200).json({
            success: true,
            message: "Device push token removed"
        });
    } catch (err) {
        console.error("[NotificationController] unregisterDeviceToken error:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to remove device token"
        });
    }
};

