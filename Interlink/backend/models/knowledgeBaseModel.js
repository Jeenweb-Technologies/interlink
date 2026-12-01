const crypto = require("crypto");
const db = require("../config/db.js");

const ensureColumn = async (tableName, columnName, columnDef) => {
    try {
        const [rows] = await db.execute(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = ?
               AND COLUMN_NAME = ?`,
            [tableName, columnName]
        );
        if (rows.length === 0) {
            await db.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDef}`);
        }
    } catch (err) {
        if (!err.message.includes("Duplicate column name")) {
            console.error(`[KB Model] ensureColumn ${tableName}.${columnName} warning:`, err.message);
        }
    }
};

const safeJsonParse = (val, fallback = []) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== "string") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

const formatSlug = (text = "") => {
    const base = String(text)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .slice(0, 80);
    return base || "article";
};

const generateShareToken = () => crypto.randomBytes(16).toString("hex");

/**
 * Extract plain text and Table of Contents headings from HTML and FAQ items
 */
const extractContentMetadata = (contentHtml = "", faqItems = []) => {
    const toc = [];
    const htmlWithIds = String(contentHtml || "").replace(
        /<h([1-3])([^>]*)>(.*?)<\/h\1>/gi,
        (match, level, attrs, inner) => {
            const plainHeading = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
            if (!plainHeading) return match;
            const slugId = formatSlug(plainHeading) + (toc.length ? `-${toc.length}` : "");
            toc.push({ id: slugId, level: Number(level), text: plainHeading });
            if (/id\s*=/i.test(attrs)) {
                return match;
            }
            return `<h${level}${attrs} id="${slugId}">${inner}</h${level}>`;
        }
    );

    const htmlText = htmlWithIds
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/\s+/g, " ")
        .trim();

    const faqText = Array.isArray(faqItems)
        ? faqItems
              .map((item) => `${item?.question || ""} ${String(item?.answer || "").replace(/<[^>]+>/g, " ")}`)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim()
        : "";

    const combinedText = [htmlText, faqText].filter(Boolean).join(" ").trim();
    return {
        contentHtml: htmlWithIds,
        contentText: combinedText,
        toc
    };
};

/**
 * Initialize all Knowledge Base tables and seed defaults
 */
const initKnowledgeBaseTables = async () => {
    // 1. Categories (hierarchical)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_categories (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            parent_id INT NULL,
            name VARCHAR(120) NOT NULL,
            slug VARCHAR(140) NOT NULL,
            description TEXT NULL,
            icon VARCHAR(80) DEFAULT 'fa-book-open',
            color VARCHAR(32) DEFAULT '#2878C7',
            sort_order INT DEFAULT 0,
            owner_id INT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (parent_id) REFERENCES kb_categories(id) ON DELETE SET NULL,
            FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL,
            UNIQUE KEY uq_kb_cat_slug (company_id, slug),
            INDEX idx_kb_cat_comp (company_id, is_active, sort_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Collections (curated bundles across categories)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_collections (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(140) NOT NULL,
            slug VARCHAR(160) NOT NULL,
            description TEXT NULL,
            icon VARCHAR(80) DEFAULT 'fa-layer-group',
            cover_color VARCHAR(32) DEFAULT '#17365D',
            owner_id INT NULL,
            visibility ENUM('organization', 'company') DEFAULT 'company',
            sort_order INT DEFAULT 0,
            is_active BOOLEAN DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL,
            UNIQUE KEY uq_kb_col_slug (company_id, slug),
            INDEX idx_kb_col_comp (company_id, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Article Templates
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_templates (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(140) NOT NULL,
            description VARCHAR(255) NULL,
            article_type ENUM('article', 'faq', 'how_to', 'policy', 'runbook') DEFAULT 'article',
            content_html LONGTEXT NULL,
            faq_items JSON NULL,
            default_category_id INT NULL,
            default_tags JSON NULL,
            default_priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
            is_system BOOLEAN DEFAULT FALSE,
            is_active BOOLEAN DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (default_category_id) REFERENCES kb_categories(id) ON DELETE SET NULL,
            INDEX idx_kb_tpl_comp (company_id, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Articles & FAQs Master
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_articles (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            slug VARCHAR(180) NOT NULL,
            title VARCHAR(255) NOT NULL,
            summary VARCHAR(500) NULL,
            article_type ENUM('article', 'faq') NOT NULL DEFAULT 'article',
            category_id INT NULL,
            template_id INT NULL,
            owner_id INT NOT NULL,
            created_by INT NOT NULL,
            updated_by INT NULL,
            content_html LONGTEXT NULL,
            content_text LONGTEXT NULL,
            faq_items JSON NULL,
            toc_json JSON NULL,
            tags JSON NULL,
            labels JSON NULL,
            priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
            status ENUM('draft', 'in_review', 'changes_requested', 'published', 'archived') DEFAULT 'draft',
            current_version INT NOT NULL DEFAULT 1,
            published_version INT NULL,
            visibility ENUM('organization', 'company', 'department', 'user_types', 'restricted') NOT NULL DEFAULT 'company',
            share_token VARCHAR(64) NOT NULL,
            allow_external_share BOOLEAN DEFAULT FALSE,
            is_pinned BOOLEAN DEFAULT FALSE,
            review_interval_days INT DEFAULT 90,
            next_review_date DATE NULL,
            last_reviewed_at DATETIME NULL,
            last_reviewed_by INT NULL,
            view_count INT DEFAULT 0,
            helpful_count INT DEFAULT 0,
            not_helpful_count INT DEFAULT 0,
            share_count INT DEFAULT 0,
            published_at DATETIME NULL,
            archived_at DATETIME NULL,
            deleted_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (category_id) REFERENCES kb_categories(id) ON DELETE SET NULL,
            FOREIGN KEY (template_id) REFERENCES kb_templates(id) ON DELETE SET NULL,
            FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
            UNIQUE KEY uq_kb_share_token (share_token),
            INDEX idx_kb_art_comp_status (company_id, status, deleted_at),
            INDEX idx_kb_art_org_vis (organization_id, visibility, status),
            INDEX idx_kb_art_cat (category_id, status),
            INDEX idx_kb_art_owner (owner_id, next_review_date),
            INDEX idx_kb_art_pinned (is_pinned, helpful_count),
            FULLTEXT INDEX ft_kb_search (title, summary, content_text)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Collection <-> Article mapping
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_collection_articles (
            id INT AUTO_INCREMENT PRIMARY KEY,
            collection_id INT NOT NULL,
            article_id INT NOT NULL,
            sort_order INT DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_kb_col_art (collection_id, article_id),
            FOREIGN KEY (collection_id) REFERENCES kb_collections(id) ON DELETE CASCADE,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Article ACL Permissions
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_article_permissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            target_type ENUM('department', 'user_type', 'user') NOT NULL,
            target_id INT NOT NULL,
            access_level ENUM('view', 'edit') NOT NULL DEFAULT 'view',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_kb_art_perm (article_id, target_type, target_id),
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            INDEX idx_kb_perm_target (target_type, target_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Immutable Article Versions
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_article_versions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            version_number INT NOT NULL,
            title VARCHAR(255) NOT NULL,
            summary VARCHAR(500) NULL,
            article_type ENUM('article', 'faq') DEFAULT 'article',
            content_html LONGTEXT NULL,
            content_text LONGTEXT NULL,
            faq_items JSON NULL,
            toc_json JSON NULL,
            tags JSON NULL,
            labels JSON NULL,
            priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
            status_snapshot VARCHAR(40) NOT NULL DEFAULT 'draft',
            change_summary VARCHAR(255) NULL,
            edited_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_kb_art_ver (article_id, version_number),
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (edited_by) REFERENCES users(id) ON DELETE RESTRICT,
            INDEX idx_kb_ver_art (article_id, version_number)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Review & Approval Queue
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_review_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            version_number INT NOT NULL,
            submitted_by INT NOT NULL,
            reviewer_id INT NULL,
            status ENUM('pending', 'approved', 'changes_requested', 'rejected') NOT NULL DEFAULT 'pending',
            submission_note TEXT NULL,
            decision_note TEXT NULL,
            reviewed_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE RESTRICT,
            FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL,
            INDEX idx_kb_rev_status (status, created_at),
            INDEX idx_kb_rev_art (article_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Review Comments
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_review_comments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            review_request_id INT NOT NULL,
            article_id INT NOT NULL,
            author_id INT NOT NULL,
            section_ref VARCHAR(150) NULL,
            comment_text TEXT NOT NULL,
            is_resolved BOOLEAN DEFAULT FALSE,
            resolved_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (review_request_id) REFERENCES kb_review_requests(id) ON DELETE CASCADE,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Helpful / Not Helpful Feedback
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_article_feedback (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            user_id INT NOT NULL,
            version_number INT NULL,
            is_helpful TINYINT(1) NOT NULL,
            reason_code ENUM('outdated', 'unclear', 'incomplete', 'incorrect', 'other') NULL,
            comment TEXT NULL,
            is_resolved BOOLEAN DEFAULT FALSE,
            resolved_by INT NULL,
            resolved_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_kb_fb_user (article_id, user_id),
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_kb_fb_art (article_id, is_helpful, is_resolved)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Stale Content Alerts
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_stale_alerts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            owner_id INT NOT NULL,
            alert_type ENUM('review_due', 'review_overdue', 'low_helpfulness') NOT NULL,
            message VARCHAR(255) NULL,
            status ENUM('open', 'snoozed', 'resolved') NOT NULL DEFAULT 'open',
            snoozed_until DATETIME NULL,
            triggered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            resolved_at DATETIME NULL,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_kb_stale_owner (owner_id, status),
            INDEX idx_kb_stale_art (article_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. Share Audit Trail (Chat, Email, Link)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_share_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            shared_by INT NOT NULL,
            channel ENUM('chat', 'email', 'copy_link') NOT NULL,
            target_ref VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (shared_by) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_kb_share_art (article_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Unique Per-User Article Views
    await db.execute(`
        CREATE TABLE IF NOT EXISTS kb_article_views (
            id INT AUTO_INCREMENT PRIMARY KEY,
            article_id INT NOT NULL,
            user_id INT NOT NULL,
            first_viewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_viewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_kb_art_user_view (article_id, user_id),
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_kb_view_art (article_id),
            INDEX idx_kb_view_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await ensureColumn("kb_articles", "published_version", "INT NULL");

    // Keep kb_articles.view_count aligned with unique per-user views in kb_article_views
    try {
        await db.execute(`
            UPDATE kb_articles a
            SET a.view_count = (
                SELECT COUNT(*) FROM kb_article_views v WHERE v.article_id = a.id
            )
            WHERE a.view_count != (
                SELECT COUNT(*) FROM kb_article_views v WHERE v.article_id = a.id
            )
        `);
    } catch (_) {}

    // Seed default permission for knowledge_base across existing user_types
    try {
        const [userTypes] = await db.execute("SELECT id FROM user_types");
        for (const ut of userTypes) {
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions
                 (user_type_id, master_name, can_read, can_write, can_update, can_delete)
                 VALUES (?, 'knowledge_base', 1, 1, 0, 0)`,
                [ut.id]
            );
        }
    } catch (_) {}

    // Seed default categories & system templates for company 1 if none exist
    try {
        const [catCount] = await db.execute("SELECT COUNT(*) AS cnt FROM kb_categories WHERE company_id = 1");
        if (catCount[0]?.cnt === 0) {
            const defaultCategories = [
                { name: "HR & People Policies", slug: "hr-people-policies", description: "Leave policies, benefits, code of conduct, and workplace guidelines.", icon: "fa-users", color: "#2878C7", sort_order: 1 },
                { name: "IT & Engineering", slug: "it-engineering", description: "Setup guides, VPN, security practices, deployment runbooks, and tooling.", icon: "fa-laptop-code", color: "#17365D", sort_order: 2 },
                { name: "Onboarding & Training", slug: "onboarding-training", description: "New hire checklists, role playbooks, and orientation materials.", icon: "fa-graduation-cap", color: "#059669", sort_order: 3 },
                { name: "Operations & SOPs", slug: "operations-sops", description: "Standard operating procedures, client workflows, and escalation matrices.", icon: "fa-gears", color: "#D97706", sort_order: 4 },
                { name: "Frequently Asked Questions", slug: "faqs", description: "Quick answers to common internal and support questions.", icon: "fa-circle-question", color: "#7C3AED", sort_order: 5 }
            ];
            for (const c of defaultCategories) {
                await db.execute(
                    `INSERT IGNORE INTO kb_categories (organization_id, company_id, name, slug, description, icon, color, sort_order)
                     VALUES (1, 1, ?, ?, ?, ?, ?, ?)`,
                    [c.name, c.slug, c.description, c.icon, c.color, c.sort_order]
                );
            }
        }

        const [tplCount] = await db.execute("SELECT COUNT(*) AS cnt FROM kb_templates WHERE is_system = TRUE");
        if (tplCount[0]?.cnt === 0) {
            const templates = [
                {
                    name: "Standard How-To Guide",
                    description: "Step-by-step instructions with prerequisites and troubleshooting.",
                    article_type: "how_to",
                    content_html: "<h2>Overview</h2><p>Briefly describe what this guide helps the reader accomplish.</p><h2>Prerequisites</h2><ul><li>Required access or permissions</li><li>Tools needed</li></ul><h2>Step-by-Step Instructions</h2><ol><li><strong>Step 1:</strong> Describe the first action.</li><li><strong>Step 2:</strong> Describe the second action.</li></ol><h2>Troubleshooting &amp; Tips</h2><p>Note common pitfalls or quick fixes.</p>",
                    faq_items: null,
                    default_tags: ["guide", "how-to"],
                    default_priority: "medium"
                },
                {
                    name: "FAQ Q&A List",
                    description: "Structured question-and-answer format for quick lookups in chat and email.",
                    article_type: "faq",
                    content_html: "<p>Use the Q&amp;A blocks below to capture common questions and concise answers.</p>",
                    faq_items: [
                        { question: "Who is this FAQ for?", answer: "Add target audience and scope." },
                        { question: "What is the quickest resolution path?", answer: "Provide a direct step or contact point." }
                    ],
                    default_tags: ["faq", "quick-answer"],
                    default_priority: "medium"
                },
                {
                    name: "Standard Operating Procedure (SOP)",
                    description: "Repeatable operational procedure with ownership and SLA expectations.",
                    article_type: "policy",
                    content_html: "<h2>Purpose &amp; Scope</h2><p>Define why this SOP exists and which teams follow it.</p><h2>Roles &amp; Responsibilities</h2><ul><li><strong>Owner:</strong> Responsible for accuracy and review</li><li><strong>Operator:</strong> Executes the workflow</li></ul><h2>Procedure</h2><ol><li>Input verification</li><li>Execution steps</li><li>Sign-off &amp; verification</li></ol><h2>Escalation Path</h2><p>Document who to contact if an exception occurs.</p>",
                    faq_items: null,
                    default_tags: ["sop", "process"],
                    default_priority: "high"
                },
                {
                    name: "Incident / Support Runbook",
                    description: "Diagnostic checklist and recovery steps for urgent issues.",
                    article_type: "runbook",
                    content_html: "<h2>Symptoms</h2><p>Describe user-visible impact and alerts.</p><h2>Immediate Triage</h2><ol><li>Check system health and logs</li><li>Confirm scope of affected users</li></ol><h2>Resolution Steps</h2><p>Document verified mitigation commands or steps.</p><h2>Post-Incident Follow-up</h2><p>Link related communication templates.</p>",
                    faq_items: null,
                    default_tags: ["runbook", "support"],
                    default_priority: "urgent"
                }
            ];

            for (const t of templates) {
                await db.execute(
                    `INSERT INTO kb_templates
                     (organization_id, company_id, name, description, article_type, content_html, faq_items, default_tags, default_priority, is_system)
                     VALUES (1, 1, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
                    [
                        t.name,
                        t.description,
                        t.article_type,
                        t.content_html,
                        t.faq_items ? JSON.stringify(t.faq_items) : null,
                        JSON.stringify(t.default_tags),
                        t.default_priority
                    ]
                );
            }
        }
    } catch (seedErr) {
        console.warn("[KB Model] Default seed warning:", seedErr.message);
    }

    console.log("Knowledge Base tables ready");
};

/**
 * Resolve full user ACL context including role, user_type_id, departments, and KB permissions
 */
const getUserAclContext = async (reqUser) => {
    const userId = Number(reqUser?.id || 0);
    const organizationId = Number(reqUser?.organization_id || 1);
    const companyId = Number(reqUser?.company_id || 1);
    const roleLower = String(reqUser?.role || "").toLowerCase();
    const isAdmin = roleLower === "admin" || roleLower === "super admin" || roleLower === "super_admin" || roleLower === "developer";

    let userTypeId = reqUser?.user_type_id ? Number(reqUser.user_type_id) : null;
    const deptIds = new Set();

    if (userId > 0) {
        try {
            const [uRows] = await db.execute(
                "SELECT user_type_id, department_id FROM users WHERE id = ?",
                [userId]
            );
            if (uRows.length > 0) {
                if (uRows[0].user_type_id) userTypeId = Number(uRows[0].user_type_id);
                if (uRows[0].department_id) deptIds.add(Number(uRows[0].department_id));
            }
            const [udRows] = await db.execute(
                "SELECT department_id FROM user_departments WHERE user_id = ?",
                [userId]
            );
            for (const r of udRows) {
                if (r.department_id) deptIds.add(Number(r.department_id));
            }
        } catch (_) {}
    }

    let kbPerm = {
        canRead: isAdmin,
        canWrite: isAdmin,
        canUpdate: isAdmin,
        canDelete: isAdmin
    };

    if (!isAdmin && userTypeId) {
        try {
            const [pRows] = await db.execute(
                `SELECT can_read, can_write, can_update, can_delete
                 FROM user_type_permissions
                 WHERE user_type_id = ? AND master_name = 'knowledge_base'`,
                [userTypeId]
            );
            if (pRows.length > 0) {
                kbPerm = {
                    canRead: pRows[0].can_read === 1,
                    canWrite: pRows[0].can_write === 1,
                    canUpdate: pRows[0].can_update === 1,
                    canDelete: pRows[0].can_delete === 1
                };
            }
        } catch (_) {}
    }

    return {
        userId,
        organizationId,
        companyId,
        isAdmin,
        userTypeId,
        departmentIds: Array.from(deptIds),
        kbPerm
    };
};

/**
 * Build SQL WHERE fragment for read/search/suggestion queries so restricted articles are NEVER returned
 */
const buildAclSqlFilter = (ctx, alias = "a", options = {}) => {
    const { includeUnpublishedForAuthor = false } = options;
    const conditions = [
        `${alias}.deleted_at IS NULL`,
        `${alias}.organization_id = ?`
    ];
    const params = [ctx.organizationId];

    // Company scoping (organization visibility spans companies within same organization)
    conditions.push(`(${alias}.visibility = 'organization' OR ${alias}.company_id = ?)`);
    params.push(ctx.companyId);

    // Workflow status filter
    if (!ctx.isAdmin) {
        if (includeUnpublishedForAuthor) {
            conditions.push(`(
                ${alias}.status = 'published'
                OR ${alias}.published_version IS NOT NULL
                OR ${alias}.owner_id = ?
                OR ${alias}.created_by = ?
                OR EXISTS (
                    SELECT 1 FROM kb_article_permissions kap_ed
                    WHERE kap_ed.article_id = ${alias}.id
                      AND kap_ed.access_level = 'edit'
                      AND kap_ed.target_type = 'user'
                      AND kap_ed.target_id = ?
                )
                ${ctx.kbPerm.canUpdate ? `OR ${alias}.status IN ('in_review', 'changes_requested')` : ""}
            )`);
            params.push(ctx.userId, ctx.userId, ctx.userId);
        } else {
            conditions.push(`(${alias}.status = 'published' OR ${alias}.published_version IS NOT NULL)`);
        }

        // Audience visibility filter
        const deptClause =
            ctx.departmentIds.length > 0
                ? `EXISTS (SELECT 1 FROM kb_article_permissions kap_d WHERE kap_d.article_id = ${alias}.id AND kap_d.target_type = 'department' AND kap_d.target_id IN (${ctx.departmentIds.map(() => "?").join(",")}))`
                : "FALSE";

        const userTypeClause = ctx.userTypeId
            ? `EXISTS (SELECT 1 FROM kb_article_permissions kap_ut WHERE kap_ut.article_id = ${alias}.id AND kap_ut.target_type = 'user_type' AND kap_ut.target_id = ?)`
            : "FALSE";

        const userClause = `EXISTS (SELECT 1 FROM kb_article_permissions kap_u WHERE kap_u.article_id = ${alias}.id AND kap_u.target_type = 'user' AND kap_u.target_id = ?)`;

        conditions.push(`(
            ${alias}.owner_id = ?
            OR ${alias}.created_by = ?
            OR ${alias}.visibility IN ('organization', 'company')
            OR (${alias}.visibility = 'department' AND ${deptClause})
            OR (${alias}.visibility = 'user_types' AND ${userTypeClause})
            OR (${alias}.visibility = 'restricted' AND (${userClause} OR ${deptClause} OR ${userTypeClause}))
        )`);

        params.push(ctx.userId, ctx.userId);
        if (ctx.departmentIds.length > 0) params.push(...ctx.departmentIds);
        if (ctx.userTypeId) params.push(ctx.userTypeId);
        // restricted branch params
        params.push(ctx.userId);
        if (ctx.departmentIds.length > 0) params.push(...ctx.departmentIds);
        if (ctx.userTypeId) params.push(ctx.userTypeId);
    }

    return {
        sql: conditions.join(" AND "),
        params
    };
};

/**
 * Evaluate permission for a single article row (`read` | `edit` | `review`)
 */
const canUserAccessArticle = async (ctx, article, mode = "read") => {
    if (!article || article.deleted_at) return false;
    if (Number(article.organization_id) !== ctx.organizationId) return false;
    if (article.visibility !== "organization" && Number(article.company_id) !== ctx.companyId) return false;

    if (ctx.isAdmin) return true;

    const isOwnerOrCreator = Number(article.owner_id) === ctx.userId || Number(article.created_by) === ctx.userId;

    const [permRows] = await db.execute(
        "SELECT target_type, target_id, access_level FROM kb_article_permissions WHERE article_id = ?",
        [article.id]
    );

    const hasExplicitEdit = permRows.some(
        (p) => p.access_level === "edit" && p.target_type === "user" && Number(p.target_id) === ctx.userId
    );

    if (mode === "edit") {
        return isOwnerOrCreator || hasExplicitEdit || (ctx.kbPerm.canUpdate && ctx.kbPerm.canWrite);
    }

    if (mode === "review") {
        return ctx.kbPerm.canUpdate;
    }

    // Read mode
    if (!ctx.kbPerm.canRead && !isOwnerOrCreator) return false;

    const isPublishedForReaders = article.status === "published" || article.published_version !== null;
    if (!isPublishedForReaders) {
        const canSeeDraft =
            isOwnerOrCreator ||
            hasExplicitEdit ||
            (ctx.kbPerm.canUpdate && ["in_review", "changes_requested"].includes(article.status));
        if (!canSeeDraft) return false;
    }

    if (isOwnerOrCreator || hasExplicitEdit) return true;
    if (article.visibility === "organization" || article.visibility === "company") return true;

    const matchesAcl = permRows.some((p) => {
        if (p.target_type === "user") return Number(p.target_id) === ctx.userId;
        if (p.target_type === "user_type") return ctx.userTypeId && Number(p.target_id) === ctx.userTypeId;
        if (p.target_type === "department") return ctx.departmentIds.includes(Number(p.target_id));
        return false;
    });

    return matchesAcl;
};

module.exports = {
    initKnowledgeBaseTables,
    getUserAclContext,
    buildAclSqlFilter,
    canUserAccessArticle,
    extractContentMetadata,
    formatSlug,
    generateShareToken,
    safeJsonParse
};
