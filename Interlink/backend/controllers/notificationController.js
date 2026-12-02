const {
    getUserNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification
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

