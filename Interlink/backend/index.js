require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const http = require("http");
const path = require("path");
const uploadConfig = require("./config/uploadConfig.js");
const storageService = require("./services/storageService.js");
const db = require("./config/db.js");
const { connectDB } = require("./config/db.js");
const { isMultiTenantDbEnabled, connectMasterDB } = require("./config/masterDb.js");
const { initMasterTables } = require("./models/masterModel.js");
const { initTenantSchema } = require("./services/tenantSchemaService.js");
const { migrateAllTenants } = require("./services/tenantMigrationRunner.js");
const { initSocket } = require("./socket.js");
const { verifyToken, requireModule } = require("./middleware/authMiddleware.js");
const { tenantMiddleware } = require("./middleware/tenantMiddleware.js");
const { getRootDomain } = require("./utils/tenantSlug.js");

// Routes
const authRoutes = require("./routes/authRoutes.js");
const companyRoutes = require("./routes/companyRoutes.js");
const superadminRoutes = require("./routes/superadminRoutes.js");
const adminRoutes = require("./routes/adminRoutes.js");
const userTypeMasterRoutes = require("./routes/userTypeMasterRoutes.js");
const taskRoutes = require("./routes/taskRoutes.js");
const projectRoutes = require("./routes/projectRoutes.js");
const searchRoutes = require("./routes/searchRoutes.js");
const departmentRoutes = require("./routes/departmentRoutes.js");
const chatRoutes = require("./routes/chatRoutes.js");
const noteRoutes = require("./routes/noteRoutes.js");
const meetingRoutes = require("./routes/meetingRoutes.js");
const attendanceRoutes = require("./routes/attendanceRoutes.js");
const timesheetRoutes = require("./routes/timesheetRoutes.js");
const calendarRoutes = require("./routes/calendarRoutes.js");
const reminderRoutes = require("./routes/reminderRoutes.js");
const announcementRoutes = require("./routes/announcementRoutes.js");
const pollRoutes = require("./routes/pollRoutes.js");
const notificationRoutes = require("./routes/notificationRoutes.js");
const knowledgeBaseRoutes = require("./routes/knowledgeBaseRoutes.js");
const ticketRoutes = require("./routes/ticketRoutes.js");
const expenseRoutes = require("./routes/expenseRoutes.js");
const documentRoutes = require("./routes/documentRoutes.js");
const workflowRoutes = require("./routes/workflowRoutes.js");
const performanceRoutes = require("./routes/performanceRoutes.js");
const analyticsRoutes = require("./routes/analyticsRoutes.js");
const dashboardRoutes = require("./routes/dashboardRoutes.js");
const { mailRoutes, mailPublicRoutes } = require("./routes/mailRoutes.js");

// Model Initializations
const { initCompanyModel } = require("./models/companyModel.js");
const { createDepartmentTables } = require("./models/departmentModel.js");
const { initUserModel } = require("./models/userModel.js");
const { createUserTypesTable, createUserTypePermissionsTable } = require("./models/userTypeModel.js");
const { createAuditLogsTable } = require("./models/auditLogModel.js");
const { createUserDevicesTable } = require("./models/deviceModel.js");
const { createTaskTables } = require("./models/taskModel.js");
const { createProjectTables } = require("./models/projectModel.js");
const { createChatTables } = require("./models/chatModel.js");
const { createNoteTables } = require("./models/noteModel.js");
const { createMeetingTables } = require("./models/meetingModel.js");
const { initAttendanceTables } = require("./models/attendanceModel.js");
const { initTimesheetTables } = require("./models/timesheetModel.js");
const { initCalendarTables } = require("./models/calendarModel.js");
const { initReminderTables } = require("./models/reminderModel.js");
const { initAnnouncementTables } = require("./models/announcementModel.js");
const { initPollTables } = require("./models/pollModel.js");
const { initNotificationTables } = require("./models/notificationModel.js");
const { initKnowledgeBaseTables } = require("./models/knowledgeBaseModel.js");
const { initTicketTables } = require("./models/ticketModel.js");
const { initExpenseTables } = require("./models/expenseModel.js");
const { initDocumentTables } = require("./models/documentModel.js");
const { initDocGovernanceTables } = require("./models/docGovernanceModel.js");
const { initDocLifecycleTables } = require("./models/docLifecycleModel.js");
const { initDocAuditDlpTables } = require("./models/docAuditDlpModel.js");
const { initWorkflowTables } = require("./models/workflowModel.js");
const { initPerformanceTables } = require("./models/performanceModel.js");
const { initAnalyticsTables } = require("./models/analyticsModel.js");
const { initDashboardTables } = require("./models/dashboardModel.js");
const { initMailTables } = require("./models/mailModel.js");
const { startReminderDaemon } = require("./services/reminderDaemon.js");


const app = express();
app.set("trust proxy", 1);

const rootDomain = getRootDomain();
const escapedRootDomain = rootDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wildcardDomainRegex = new RegExp(`^https?:\\/\\/([a-z0-9-]+\\.)?${escapedRootDomain}(:\\d+)?$`, "i");
const localhostWildcardRegex = /^https?:\/\/([a-z0-9-]+\.)?(localhost|127\.0\.0\.1)(:\d+)?$/i;

const allowedOrigins = [
    "https://myinterlink.in",
    "http://myinterlink.in",
    "https://www.myinterlink.in",
    "http://www.myinterlink.in",
    "https://interlink.jeenhost.in",
    "http://interlink.jeenhost.in",
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:5175",
    "http://localhost:3000",
    process.env.FRONTEND_URL
].filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const cleanOrigin = origin.replace(/\/+$/, "");
        const allowedClean = allowedOrigins.map(o => o.replace(/\/+$/, ""));
        if (
            localhostWildcardRegex.test(cleanOrigin) ||
            wildcardDomainRegex.test(cleanOrigin) ||
            allowedClean.includes(cleanOrigin)
        ) {
            return callback(null, true);
        }
        return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-HTTP-Method-Override",
        "x-device-id",
        "device-id",
        "x-company-id",
        "company-id",
        "x-tenant-slug",
        "X-Tenant-Slug",
        "tenant-slug",
        "x-viewer-token",
        "X-Viewer-Token",
        "x-share-token",
        "X-Share-Token",
        "x-client-platform"
    ],
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"]
}));
app.use(express.json());
app.use(cookieParser());
app.use(tenantMiddleware);

// Serve uploaded files statically if set to express (checks per-tenant subfolder first)
if (uploadConfig.serveMethod === "express") {
    console.log(`Serving uploaded files statically from: ${uploadConfig.uploadDir}`);
    const fs = require("fs");
    app.use(["/uploads", "/api/uploads"], (req, res, next) => {
        const rawRel = decodeURIComponent(req.path || "").replace(/^\/+/, "");
        const hasTraversal = rawRel.split("/").some((p) => p === "..");
        if (hasTraversal) {
            return res.status(400).json({ success: false, message: "Invalid file path" });
        }

        if (req.tenant?.id) {
            const safeRel = path.basename(req.path || "");
            if (safeRel) {
                const tenantFile = path.join(uploadConfig.uploadDir, `tenant_${Number(req.tenant.id)}`, safeRel);
                if (fs.existsSync(tenantFile)) {
                    return res.sendFile(tenantFile);
                }
            }
        }

        if (rawRel) {
            const localRootFile = path.resolve(uploadConfig.uploadDir, rawRel);
            if (localRootFile.startsWith(uploadConfig.uploadDir + path.sep) && fs.existsSync(localRootFile)) {
                return res.sendFile(localRootFile);
            }

            if (storageService.isCpanelStorageTenant(req.tenant)) {
                try {
                    const signedUrl = storageService.getSignedDownloadUrl({
                        tenant: req.tenant,
                        scope: "public",
                        key: rawRel,
                        ttlSeconds: 300,
                        disposition: "inline"
                    });
                    res.setHeader("Cache-Control", "private, max-age=120");
                    return res.redirect(302, signedUrl);
                } catch (err) {
                    console.warn("[Uploads] External redirect failed:", err.message);
                }
            }
        }
        return next();
    });
    app.use(["/uploads", "/api/uploads"], express.static(uploadConfig.uploadDir));
    app.use(["/uploads", "/api/uploads"], (req, res) => {
        console.warn(`[Uploads] Not found: ${req.originalUrl} (looked in ${uploadConfig.uploadDir}, tenant=${req.tenant?.slug || "none"})`);
        res.status(404).json({ success: false, message: "Uploaded file not found", uploadDir: process.env.NODE_ENV === "production" ? undefined : uploadConfig.uploadDir });
    });
}

// HTTP Method Override middleware for environments that block PUT and DELETE requests
app.use((req, res, next) => {
    const methodOverride = req.headers['x-http-method-override'];
    if (req.method === 'POST' && methodOverride) {
        req.method = methodOverride.toUpperCase();
    }
    next();
});

// Initialize HTTP server & Socket.IO BEFORE routes and 404 handler
const server = http.createServer(app);
const io = initSocket(server, app);

// Health check and root endpoints for cPanel / Passenger / uptime probes
app.get(["/", "/api", "/api/health", "/health"], (req, res) => {
    res.status(200).json({
        success: true,
        status: "ok",
        message: "Interlink API is running",
        tenant: req.tenant ? { id: req.tenant.id, slug: req.tenant.slug, name: req.tenant.name } : null,
        isRootDomain: Boolean(req.isRootDomain),
        timestamp: new Date().toISOString()
    });
});

// Reject unknown tenant subdomains cleanly before hitting business routes
app.use((req, res, next) => {
    if (!req.tenantMissing) return next();
    const p = req.path || "";
    if (
        p.startsWith("/api/auth/tenant-info") ||
        p.startsWith("/auth/tenant-info") ||
        p.startsWith("/api/auth/find-workspace") ||
        p.startsWith("/auth/find-workspace") ||
        (p.startsWith("/uploads") || p.startsWith("/api/uploads"))
    ) {
        return next();
    }
    return res.status(404).json({
        success: false,
        code: "TENANT_NOT_FOUND",
        message: `Workspace "${req.requestedTenantSlug}" was not found.`
    });
});

app.use(["/api/auth", "/auth"], authRoutes);
app.use(["/api/companies", "/companies"], companyRoutes);
app.use(["/api/superadmin", "/superadmin"], superadminRoutes);
app.use(["/api/admin", "/admin"], adminRoutes);
app.use(["/api/usertypes", "/usertypes"], userTypeMasterRoutes);
app.use(["/api/tasks", "/tasks"], verifyToken, requireModule("tasks"), taskRoutes);
app.use(["/api/projects", "/projects"], verifyToken, requireModule("projects"), projectRoutes);
app.use(["/api/search", "/search"], searchRoutes);
app.use(["/api/departments", "/departments", "/api/admin/departments", "/admin/departments"], departmentRoutes);
app.use(["/api/chat", "/chat"], verifyToken, requireModule("chat"), chatRoutes);
app.use(["/api/notes", "/notes"], verifyToken, requireModule("notes"), noteRoutes);
app.use(["/api/meetings", "/meetings"], meetingRoutes);
app.use(["/api/attendance", "/attendance"], verifyToken, requireModule("attendance"), attendanceRoutes);
app.use(["/api/timesheets", "/timesheets"], verifyToken, requireModule("timesheets"), timesheetRoutes);
app.use(["/api/calendar", "/calendar"], verifyToken, requireModule("calendar"), calendarRoutes);
app.use(["/api/reminders", "/reminders"], verifyToken, requireModule("reminders"), reminderRoutes);
app.use(["/api/announcements", "/announcements"], verifyToken, requireModule("announcements"), announcementRoutes);
app.use(["/api/polls", "/polls"], verifyToken, requireModule("polls"), pollRoutes);
app.use(["/api/notifications", "/notifications"], notificationRoutes);
app.use(["/api/kb", "/kb"], verifyToken, requireModule("knowledge_base"), knowledgeBaseRoutes);
app.use(["/api/tickets", "/tickets"], verifyToken, requireModule("tickets"), ticketRoutes);
app.use(["/api/expenses", "/expenses"], verifyToken, requireModule("expenses"), expenseRoutes);
app.use(["/api/documents", "/documents"], verifyToken, requireModule("documents"), documentRoutes);
app.use(["/api/workflows", "/workflows"], verifyToken, requireModule("workflows"), workflowRoutes);
app.use(["/api/performance", "/performance"], verifyToken, requireModule("performance"), performanceRoutes);
app.use(["/api/analytics", "/analytics"], verifyToken, requireModule("analytics"), analyticsRoutes);
app.use(["/api/dashboard", "/dashboard"], dashboardRoutes);
app.use(["/api/mail", "/mail"], mailPublicRoutes);
app.use(["/api/mail", "/mail"], verifyToken, requireModule("mail"), mailRoutes);


// Global 404 handler (must remain after all routes and Socket.IO handler)
app.use((req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error("Unhandled Error:", err.stack);
    res.status(500).json({ success: false, message: "Something went wrong" });
});

const startServer = () => {
    try {
        const PORT = process.env.PORT || 5000;

        server.listen(PORT, () => {
            console.log(`Server & Socket.IO Running on Port ${PORT}`);

            // Asynchronously initialize database tables once server is listening
            (async () => {
                try {
                    if (isMultiTenantDbEnabled()) {
                        const masterConnected = await connectMasterDB();
                        if (masterConnected) {
                            await initMasterTables();
                            if (String(process.env.AUTO_MIGRATE_TENANTS_ON_BOOT || "true").toLowerCase() !== "false") {
                                await migrateAllTenants({ ensureBaseSchema: false }).catch((mErr) => {
                                    console.warn("[TenantMigration] Boot migration warning:", mErr.message);
                                });
                            }
                        } else {
                            console.warn("[MasterDB] Could not connect to Master MySQL on boot.");
                        }
                    }

                    const shouldInitLegacy = !isMultiTenantDbEnabled() ||
                        (Boolean(process.env.DB_NAME) && String(process.env.DB_STRICT_TENANT || "").toLowerCase() !== "true");

                    if (shouldInitLegacy) {
                        const isConnected = await connectDB();
                        if (isConnected) {
                            console.log("Initializing database tables with safe foreign key checks...");
                            await initTenantSchema();
                            console.log("All database tables are initialized and ready.");
                        } else {
                            console.warn("[Database] Could not connect to MySQL on boot. Please verify database credentials in .env");
                        }
                    }

                    // Start background reminder scheduler ONLY after database tables are ready
                    startReminderDaemon(io);
                } catch (dbInitErr) {
                    console.error("Database initialization warning:", dbInitErr.message);
                    try { await db.execute("SET FOREIGN_KEY_CHECKS = 1"); } catch (_) { }
                }
            })();
        });
    } catch (error) {
        console.error("Failed to start application server:", error);
    }
};

startServer();