const fs = require("fs");
const path = require("path");
const db = require("../config/db.js");
const { uploadDir, removeUploadFile } = require("../config/uploadConfig.js");
const { persistUploadedFile, cleanupTempFile } = require("../middleware/uploadMiddleware.js");
const storageService = require("../services/storageService.js");
const {
    getUserDashboardPreferences,
    upsertUserDashboardPreferences,
    deleteUserDashboardPreferences
} = require("../models/dashboardModel.js");
const { isModuleEnabledForOrg } = require("../services/moduleService.js");

const ALLOWED_BG_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

const removeOldBackgroundFile = (bgUrl, tenantId = null, tenant = null) => {
    if (!bgUrl || typeof bgUrl !== "string" || !bgUrl.startsWith("/uploads/")) return;
    removeUploadFile(bgUrl, tenantId);
    const relKey = bgUrl.replace(/^\/uploads\//, "").replace(/^\/+/, "");
    if (relKey) {
        storageService.deleteObject({ tenant, scope: "public", key: relKey }).catch(() => {});
    }
};

const ALLOWED_WIDGET_KEYS = new Set([
    "my_tasks",
    "projects_overview",
    "agenda_events",
    "time_tracker",
    "recent_activity",
    "sticky_notes",
    "announcements",
    "approvals_inbox",
    "reminders",
    "task_breakdown",
    "tickets_queue"
]);

const sanitizeLayout = (payload) => {
    if (!payload || typeof payload !== "object") return null;

    const widgets = Array.isArray(payload.widgets)
        ? payload.widgets
              .filter((w) => w && typeof w.key === "string" && ALLOWED_WIDGET_KEYS.has(w.key))
              .map((w, idx) => ({
                  key: w.key,
                  visible: Boolean(w.visible),
                  order: Number.isFinite(Number(w.order)) ? Number(w.order) : idx,
                  span: Number(w.span) === 2 ? 2 : 1,
                  collapsed: Boolean(w.collapsed)
              }))
        : [];

    const bookmarks = Array.isArray(payload.bookmarks)
        ? payload.bookmarks
              .filter((b) => b && typeof b.path === "string" && b.path.startsWith("/") && typeof b.label === "string")
              .slice(0, 12)
              .map((b) => ({
                  label: b.label.trim().slice(0, 40),
                  path: b.path.trim().slice(0, 120),
                  icon: typeof b.icon === "string" ? b.icon.trim().slice(0, 60) : "fa-solid fa-link"
              }))
        : undefined;

    const result = { widgets };
    if (bookmarks !== undefined) {
        result.bookmarks = bookmarks;
    }
    if (payload.density === "compact" || payload.density === "comfortable") {
        result.density = payload.density;
    }
    if (typeof payload.backgroundImage === "string" && payload.backgroundImage.startsWith("/uploads/")) {
        result.backgroundImage = payload.backgroundImage.trim().slice(0, 255);
    } else if (payload.backgroundImage === null) {
        result.backgroundImage = null;
    }
    return result;
};

exports.getPreferences = async (req, res) => {
    try {
        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const pref = await getUserDashboardPreferences(userId, orgId, companyId);
        return res.status(200).json({
            success: true,
            data: pref ? pref.layout : null,
            updated_at: pref ? pref.updated_at : null
        });
    } catch (error) {
        console.error("[Dashboard] getPreferences error:", error);
        return res.status(500).json({ success: false, message: "Failed to load dashboard preferences." });
    }
};

exports.updatePreferences = async (req, res) => {
    try {
        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const cleanLayout = sanitizeLayout(req.body);
        if (!cleanLayout) {
            return res.status(400).json({ success: false, message: "Invalid dashboard layout payload." });
        }

        // Preserve existing backgroundImage if the client didn't explicitly include it
        if (cleanLayout.backgroundImage === undefined) {
            const existing = await getUserDashboardPreferences(userId, orgId, companyId);
            if (existing?.layout?.backgroundImage) {
                cleanLayout.backgroundImage = existing.layout.backgroundImage;
            }
        }

        const saved = await upsertUserDashboardPreferences(userId, orgId, companyId, cleanLayout);
        return res.status(200).json({
            success: true,
            message: "Dashboard preferences saved.",
            data: saved
        });
    } catch (error) {
        console.error("[Dashboard] updatePreferences error:", error);
        return res.status(500).json({ success: false, message: "Failed to save dashboard preferences." });
    }
};

exports.resetPreferences = async (req, res) => {
    try {
        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        await deleteUserDashboardPreferences(userId, orgId, companyId);
        return res.status(200).json({
            success: true,
            message: "Dashboard layout reset to defaults."
        });
    } catch (error) {
        console.error("[Dashboard] resetPreferences error:", error);
        return res.status(500).json({ success: false, message: "Failed to reset dashboard preferences." });
    }
};

exports.getRecentActivity = async (req, res) => {
    try {
        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const limit = Math.max(5, Math.min(40, parseInt(req.query.limit, 10) || 20));
        const role = String(req.user?.role || "").toLowerCase();
        const isAdmin = role === "admin" || role === "super_admin" || role === "super admin" || role === "developer";

        const items = [];

        // 1. User notifications (company/org scoped)
        try {
            const [notifRows] = await db.execute(
                `SELECT id, type, title, message, source_type, source_id, deep_link, is_read, created_at
                 FROM notifications
                 WHERE user_id = ? AND organization_id = ? AND (company_id = ? OR company_id IS NULL)
                 ORDER BY created_at DESC, id DESC
                 LIMIT ${limit}`,
                [userId, orgId, companyId]
            );
            for (const n of notifRows) {
                items.push({
                    id: `notif_${n.id}`,
                    source: n.source_type || "notification",
                    action: n.type || "update",
                    title: n.title,
                    description: n.message || "",
                    actor_name: null,
                    deep_link: n.deep_link || null,
                    is_read: Boolean(n.is_read),
                    created_at: n.created_at
                });
            }
        } catch (err) {
            console.warn("[Dashboard] notifications query notice:", err.message);
        }

        // 2. Task activities (when tasks module is enabled)
        const tasksEnabled = await isModuleEnabledForOrg(orgId, "tasks");
        if (tasksEnabled) {
            try {
                let scopeClause = "";
                const params = [orgId, companyId];
                if (!isAdmin) {
                    scopeClause = ` AND (
                        t.owner_id = ?
                        OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?)
                        OR EXISTS (SELECT 1 FROM task_watchers tw WHERE tw.task_id = t.id AND tw.user_id = ?)
                    )`;
                    params.push(userId, userId, userId);
                }
                const [taskActRows] = await db.execute(
                    `SELECT
                        ta.id,
                        ta.task_id,
                        ta.action,
                        ta.description,
                        ta.created_at,
                        t.task_code,
                        t.title AS task_title,
                        u.name AS actor_name
                     FROM task_activities ta
                     JOIN tasks t ON ta.task_id = t.id
                     LEFT JOIN users u ON ta.user_id = u.id
                     WHERE t.deleted_at IS NULL
                       AND t.tenant_id = ?
                       AND t.company_id = ?
                       ${scopeClause}
                     ORDER BY ta.created_at DESC, ta.id DESC
                     LIMIT ${limit}`,
                    params
                );

                for (const row of taskActRows) {
                    items.push({
                        id: `task_act_${row.id}`,
                        source: "task",
                        action: row.action,
                        title: `${row.task_code ? `${row.task_code}: ` : ""}${row.task_title}`,
                        description: row.description,
                        actor_name: row.actor_name || "System",
                        deep_link: `/tasks?taskId=${row.task_id}`,
                        is_read: true,
                        created_at: row.created_at
                    });
                }
            } catch (err) {
                console.warn("[Dashboard] task_activities query notice:", err.message);
            }
        }

        items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        return res.status(200).json({
            success: true,
            data: items.slice(0, limit)
        });
    } catch (error) {
        console.error("[Dashboard] getRecentActivity error:", error);
        return res.status(500).json({ success: false, message: "Failed to load recent activity." });
    }
};

exports.uploadDashboardBackground = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: "Please select an image file to upload." });
        }

        const ext = path.extname(String(req.file.originalname || "")).toLowerCase();
        if (!ALLOWED_BG_EXTS.has(ext)) {
            cleanupTempFile(req.file);
            return res.status(400).json({
                success: false,
                message: "Unsupported image format. Please upload a PNG, JPG, WEBP, or GIF image."
            });
        }

        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        try {
            await persistUploadedFile(req, req.file, "public");
        } catch (storageErr) {
            if (process.env.NODE_ENV !== "production") {
                console.warn(
                    "[Dashboard] External storage failed in non-production; falling back to local uploadDir:",
                    storageErr.message
                );
                const tempPath = req.file.tempPath || req.file.path;
                const localDest = path.resolve(uploadDir, req.file.filename);
                if (!localDest.startsWith(uploadDir + path.sep)) {
                    throw new Error("Invalid local upload path");
                }
                await fs.promises.mkdir(path.dirname(localDest), { recursive: true });
                await fs.promises.copyFile(tempPath, localDest);
                await fs.promises.unlink(tempPath).catch(() => {});
                req.file._persisted = true;
            } else {
                throw storageErr;
            }
        }
        const nextBgUrl = `/uploads/${req.file.filename}`;

        const existing = await getUserDashboardPreferences(userId, orgId, companyId);
        const currentLayout = existing?.layout && typeof existing.layout === "object"
            ? existing.layout
            : { widgets: [] };

        if (currentLayout.backgroundImage && currentLayout.backgroundImage !== nextBgUrl) {
            removeOldBackgroundFile(currentLayout.backgroundImage, orgId, req.tenant || null);
        }

        const nextLayout = {
            ...currentLayout,
            backgroundImage: nextBgUrl
        };

        await upsertUserDashboardPreferences(userId, orgId, companyId, nextLayout);

        return res.status(200).json({
            success: true,
            message: "Dashboard background updated.",
            backgroundImage: nextBgUrl,
            data: nextLayout
        });
    } catch (error) {
        if (req.file) cleanupTempFile(req.file);
        console.error("[Dashboard] uploadDashboardBackground error:", error);
        return res.status(500).json({ success: false, message: "Failed to upload dashboard background." });
    }
};

exports.resetDashboardBackground = async (req, res) => {
    try {
        const userId = req.user.id;
        const orgId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const existing = await getUserDashboardPreferences(userId, orgId, companyId);
        const currentLayout = existing?.layout && typeof existing.layout === "object"
            ? existing.layout
            : { widgets: [] };

        if (currentLayout.backgroundImage) {
            removeOldBackgroundFile(currentLayout.backgroundImage, orgId, req.tenant || null);
        }

        const nextLayout = {
            ...currentLayout,
            backgroundImage: null
        };

        await upsertUserDashboardPreferences(userId, orgId, companyId, nextLayout);

        return res.status(200).json({
            success: true,
            message: "Dashboard background reset to default.",
            backgroundImage: null,
            data: nextLayout
        });
    } catch (error) {
        console.error("[Dashboard] resetDashboardBackground error:", error);
        return res.status(500).json({ success: false, message: "Failed to reset dashboard background." });
    }
};
