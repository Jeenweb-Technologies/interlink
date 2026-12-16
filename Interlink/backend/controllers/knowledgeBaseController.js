const db = require("../config/db.js");
const {
    getUserAclContext,
    buildAclSqlFilter,
    canUserAccessArticle,
    extractContentMetadata,
    formatSlug,
    generateShareToken,
    safeJsonParse
} = require("../models/knowledgeBaseModel.js");
const { sendEmail, wrapInterlinkTemplate } = require("../services/emailService.js");
const { runKbStaleContentScan } = require("../services/kbStaleService.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const { getIO } = require("../socket.js");

const STOPWORDS = new Set([
    "the", "and", "for", "with", "that", "this", "from", "have", "are", "was", "were",
    "will", "would", "could", "should", "about", "what", "when", "where", "which", "who",
    "how", "can", "you", "your", "our", "they", "them", "please", "thanks", "hello", "hey",
    "need", "help", "into", "just", "more", "some", "also", "been", "being", "does", "did"
]);

const computeNextReviewDate = (intervalDays = 90) => {
    const days = Math.max(7, Math.min(parseInt(intervalDays, 10) || 90, 730));
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
};

const computeStaleState = (row) => {
    if (!row || row.status !== "published" || !row.next_review_date) {
        return { is_stale: false, days_until_review: null };
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const revDate = new Date(row.next_review_date);
    revDate.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((revDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return {
        is_stale: diffDays <= 0,
        is_review_due_soon: diffDays > 0 && diffDays <= 7,
        days_until_review: diffDays
    };
};

const formatArticleSummary = (row) => {
    const staleInfo = computeStaleState(row);
    return {
        ...row,
        tags: safeJsonParse(row.tags, []),
        labels: safeJsonParse(row.labels, []),
        faq_items: safeJsonParse(row.faq_items, []),
        toc_json: safeJsonParse(row.toc_json, []),
        is_pinned: Boolean(row.is_pinned),
        allow_external_share: Boolean(row.allow_external_share),
        ...staleInfo
    };
};

const buildUniqueSlug = async (table, companyId, title, excludeId = null) => {
    const base = formatSlug(title);
    let candidate = base;
    let suffix = 1;
    while (suffix < 50) {
        const query = excludeId
            ? `SELECT id FROM ${table} WHERE company_id = ? AND slug = ? AND id != ? LIMIT 1`
            : `SELECT id FROM ${table} WHERE company_id = ? AND slug = ? LIMIT 1`;
        const params = excludeId ? [companyId, candidate, excludeId] : [companyId, candidate];
        const [rows] = await db.execute(query, params);
        if (rows.length === 0) return candidate;
        suffix += 1;
        candidate = `${base}-${suffix}`;
    }
    return `${base}-${Date.now()}`;
};

const createVersionSnapshot = async ({
    articleId,
    versionNumber,
    title,
    summary,
    articleType,
    contentHtml,
    contentText,
    faqItems,
    tocJson,
    tags,
    labels,
    priority,
    statusSnapshot,
    changeSummary,
    editedBy
}) => {
    await db.execute(
        `INSERT INTO kb_article_versions
         (article_id, version_number, title, summary, article_type, content_html, content_text, faq_items, toc_json, tags, labels, priority, status_snapshot, change_summary, edited_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            title = VALUES(title),
            summary = VALUES(summary),
            content_html = VALUES(content_html),
            content_text = VALUES(content_text),
            faq_items = VALUES(faq_items),
            toc_json = VALUES(toc_json),
            tags = VALUES(tags),
            labels = VALUES(labels),
            priority = VALUES(priority),
            status_snapshot = VALUES(status_snapshot),
            change_summary = VALUES(change_summary),
            edited_by = VALUES(edited_by)`,
        [
            articleId,
            versionNumber,
            title,
            summary || null,
            articleType || "article",
            contentHtml || "",
            contentText || "",
            faqItems ? JSON.stringify(faqItems) : null,
            tocJson ? JSON.stringify(tocJson) : null,
            JSON.stringify(tags || []),
            JSON.stringify(labels || []),
            priority || "medium",
            statusSnapshot || "draft",
            changeSummary || null,
            editedBy
        ]
    );
};

const syncArticleRelations = async (articleId, { collectionIds, permissions }) => {
    if (Array.isArray(collectionIds)) {
        await db.execute("DELETE FROM kb_collection_articles WHERE article_id = ?", [articleId]);
        for (let i = 0; i < collectionIds.length; i++) {
            const colId = parseInt(collectionIds[i], 10);
            if (colId > 0) {
                await db.execute(
                    "INSERT IGNORE INTO kb_collection_articles (collection_id, article_id, sort_order) VALUES (?, ?, ?)",
                    [colId, articleId, i]
                );
            }
        }
    }

    if (Array.isArray(permissions)) {
        await db.execute("DELETE FROM kb_article_permissions WHERE article_id = ?", [articleId]);
        for (const p of permissions) {
            if (!p?.target_type || !p?.target_id) continue;
            await db.execute(
                `INSERT IGNORE INTO kb_article_permissions (article_id, target_type, target_id, access_level)
                 VALUES (?, ?, ?, ?)`,
                [articleId, p.target_type, parseInt(p.target_id, 10), p.access_level === "edit" ? "edit" : "view"]
            );
        }
    }
};

const extractKeywords = (text = "") => {
    const words = String(text)
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
    return Array.from(new Set(words)).slice(0, 8);
};

// ─── HOME & DISCOVERY ────────────────────────────────────────────────────────

const getKbHome = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.kbPerm.canRead && !ctx.isAdmin) {
            return res.status(403).json({ success: false, message: "Access denied to Knowledge Base." });
        }

        const acl = buildAclSqlFilter(ctx, "a", { includeUnpublishedForAuthor: false });
        const publishedOnlyAcl = `${acl.sql} AND a.status = 'published'`;

        const [
            [categories],
            [collections],
            [pinned],
            [popular],
            [recent],
            [faqs],
            [staleAlertRows],
            [pendingReviewRows]
        ] = await Promise.all([
            db.execute(
                `SELECT c.*, u.name AS owner_name,
                        (SELECT COUNT(*) FROM kb_articles a
                         WHERE a.category_id = c.id AND ${publishedOnlyAcl}) AS article_count
                 FROM kb_categories c
                 LEFT JOIN users u ON u.id = c.owner_id
                 WHERE c.company_id = ? AND c.is_active = TRUE
                 ORDER BY c.sort_order ASC, c.name ASC`,
                [...acl.params, ctx.companyId]
            ),
            db.execute(
                `SELECT col.*, u.name AS owner_name,
                        (SELECT COUNT(*) FROM kb_collection_articles ca
                         JOIN kb_articles a ON a.id = ca.article_id
                         WHERE ca.collection_id = col.id AND ${publishedOnlyAcl}) AS article_count
                 FROM kb_collections col
                 LEFT JOIN users u ON u.id = col.owner_id
                 WHERE col.company_id = ? AND col.is_active = TRUE
                 ORDER BY col.sort_order ASC, col.name ASC`,
                [...acl.params, ctx.companyId]
            ),
            db.execute(
                `SELECT a.id, a.slug, a.title, a.summary, a.article_type, a.category_id, a.priority, a.tags, a.labels,
                        a.status, a.visibility, a.is_pinned, a.helpful_count, a.view_count, a.next_review_date, a.updated_at,
                        c.name AS category_name, c.color AS category_color, u.name AS owner_name
                 FROM kb_articles a
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 LEFT JOIN users u ON u.id = a.owner_id
                 WHERE ${publishedOnlyAcl} AND a.is_pinned = TRUE
                 ORDER BY a.updated_at DESC
                 LIMIT 6`,
                acl.params
            ),
            db.execute(
                `SELECT a.id, a.slug, a.title, a.summary, a.article_type, a.category_id, a.priority, a.tags, a.labels,
                        a.status, a.visibility, a.is_pinned, a.helpful_count, a.view_count, a.next_review_date, a.updated_at,
                        c.name AS category_name, c.color AS category_color, u.name AS owner_name
                 FROM kb_articles a
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 LEFT JOIN users u ON u.id = a.owner_id
                 WHERE ${publishedOnlyAcl}
                 ORDER BY (a.helpful_count * 3 + a.view_count) DESC, a.updated_at DESC
                 LIMIT 6`,
                acl.params
            ),
            db.execute(
                `SELECT a.id, a.slug, a.title, a.summary, a.article_type, a.category_id, a.priority, a.tags, a.labels,
                        a.status, a.visibility, a.is_pinned, a.helpful_count, a.view_count, a.next_review_date, a.updated_at,
                        c.name AS category_name, c.color AS category_color, u.name AS owner_name
                 FROM kb_articles a
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 LEFT JOIN users u ON u.id = a.owner_id
                 WHERE ${publishedOnlyAcl}
                 ORDER BY a.updated_at DESC
                 LIMIT 8`,
                acl.params
            ),
            db.execute(
                `SELECT a.id, a.slug, a.title, a.summary, a.article_type, a.category_id, a.priority, a.tags, a.labels,
                        a.faq_items, a.helpful_count, a.updated_at, c.name AS category_name, u.name AS owner_name
                 FROM kb_articles a
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 LEFT JOIN users u ON u.id = a.owner_id
                 WHERE ${publishedOnlyAcl} AND a.article_type = 'faq'
                 ORDER BY a.helpful_count DESC, a.updated_at DESC
                 LIMIT 6`,
                acl.params
            ),
            db.execute(
                `SELECT COUNT(*) AS cnt
                 FROM kb_stale_alerts sa
                 JOIN kb_articles a ON a.id = sa.article_id
                 WHERE sa.owner_id = ? AND sa.status = 'open' AND a.deleted_at IS NULL`,
                [ctx.userId]
            ),
            ctx.isAdmin || ctx.kbPerm.canUpdate
                ? db.execute(
                      `SELECT COUNT(*) AS cnt
                       FROM kb_review_requests r
                       JOIN kb_articles a ON a.id = r.article_id
                       WHERE r.status = 'pending' AND a.company_id = ? AND a.deleted_at IS NULL`,
                      [ctx.companyId]
                  )
                : Promise.resolve([[{ cnt: 0 }]])
        ]);

        return res.status(200).json({
            success: true,
            stats: {
                openStaleAlerts: Number(staleAlertRows[0]?.cnt || 0),
                pendingReviews: Number(pendingReviewRows[0]?.cnt || 0),
                canWrite: ctx.isAdmin || ctx.kbPerm.canWrite,
                canReview: ctx.isAdmin || ctx.kbPerm.canUpdate,
                canManageTaxonomy: ctx.isAdmin || ctx.kbPerm.canDelete
            },
            categories,
            collections,
            pinned: pinned.map(formatArticleSummary),
            popular: popular.map(formatArticleSummary),
            recent: recent.map(formatArticleSummary),
            faqs: faqs.map(formatArticleSummary)
        });
    } catch (err) {
        console.error("[KB] getKbHome error:", err);
        return res.status(500).json({ success: false, message: "Failed to load Knowledge Base home." });
    }
};

// ─── SEARCH & CONTEXTUAL SUGGESTIONS ─────────────────────────────────────────

const searchKbArticles = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.kbPerm.canRead && !ctx.isAdmin) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const {
            q = "",
            categoryId,
            collectionId,
            tag,
            label,
            priority,
            articleType,
            status,
            ownerId,
            staleOnly,
            sort = "relevance",
            limit = 30,
            offset = 0
        } = req.query;

        const includeUnpublished = Boolean(status && status !== "published") || req.query.includeDrafts === "true";
        const acl = buildAclSqlFilter(ctx, "a", { includeUnpublishedForAuthor: includeUnpublished });

        const whereParts = [acl.sql];
        const params = [...acl.params];

        if (status && status !== "all") {
            whereParts.push("a.status = ?");
            params.push(status);
        } else if (!includeUnpublished) {
            whereParts.push("a.status = 'published'");
        }

        if (categoryId) {
            whereParts.push("a.category_id = ?");
            params.push(parseInt(categoryId, 10));
        }

        if (collectionId) {
            whereParts.push("EXISTS (SELECT 1 FROM kb_collection_articles ca WHERE ca.article_id = a.id AND ca.collection_id = ?)");
            params.push(parseInt(collectionId, 10));
        }

        if (articleType && articleType !== "all") {
            whereParts.push("a.article_type = ?");
            params.push(articleType);
        }

        if (priority && priority !== "all") {
            whereParts.push("a.priority = ?");
            params.push(priority);
        }

        if (ownerId) {
            whereParts.push("a.owner_id = ?");
            params.push(parseInt(ownerId, 10));
        }

        if (staleOnly === "true") {
            whereParts.push("a.status = 'published' AND a.next_review_date IS NOT NULL AND a.next_review_date <= CURDATE()");
        }

        if (tag) {
            whereParts.push("JSON_SEARCH(LOWER(COALESCE(a.tags, '[]')), 'one', ?) IS NOT NULL");
            params.push(String(tag).toLowerCase());
        }

        if (label) {
            whereParts.push("LOWER(COALESCE(CAST(a.labels AS CHAR), '')) LIKE ?");
            params.push(`%${String(label).toLowerCase()}%`);
        }

        const trimmedQ = String(q || "").trim();
        let relevanceSelect = "0 AS relevance_score";
        const selectParams = [];

        if (trimmedQ) {
            const likeTerm = `%${trimmedQ}%`;
            whereParts.push(
                "(a.title LIKE ? OR a.summary LIKE ? OR a.content_text LIKE ? OR LOWER(COALESCE(CAST(a.tags AS CHAR), '')) LIKE ?)"
            );
            params.push(likeTerm, likeTerm, likeTerm, `%${trimmedQ.toLowerCase()}%`);

            relevanceSelect = `(
                (CASE WHEN a.title LIKE ? THEN 10 ELSE 0 END) +
                (CASE WHEN LOWER(COALESCE(CAST(a.tags AS CHAR), '')) LIKE ? THEN 6 ELSE 0 END) +
                (CASE WHEN a.summary LIKE ? THEN 4 ELSE 0 END) +
                (CASE WHEN a.content_text LIKE ? THEN 2 ELSE 0 END)
            ) AS relevance_score`;
            selectParams.push(likeTerm, `%${trimmedQ.toLowerCase()}%`, likeTerm, likeTerm);
        }

        let orderSql = "a.is_pinned DESC, a.updated_at DESC";
        if (sort === "relevance" && trimmedQ) {
            orderSql = "relevance_score DESC, a.is_pinned DESC, a.helpful_count DESC, a.updated_at DESC";
        } else if (sort === "helpful") {
            orderSql = "(a.helpful_count - a.not_helpful_count) DESC, a.view_count DESC";
        } else if (sort === "priority") {
            orderSql = "FIELD(a.priority, 'urgent', 'high', 'medium', 'low'), a.updated_at DESC";
        } else if (sort === "views") {
            orderSql = "a.view_count DESC, a.updated_at DESC";
        }

        const safeLimit = Math.max(1, Math.min(parseInt(limit, 10) || 30, 100));
        const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

        const [rows] = await db.execute(
            `SELECT a.id, a.slug, a.title, a.summary, a.article_type, a.category_id, a.owner_id,
                    a.tags, a.labels, a.priority, a.status, a.current_version, a.published_version,
                    a.visibility, a.is_pinned, a.next_review_date, a.view_count, a.helpful_count,
                    a.not_helpful_count, a.published_at, a.updated_at,
                    c.name AS category_name, c.color AS category_color,
                    u.name AS owner_name, u.email AS owner_email,
                    ${relevanceSelect}
             FROM kb_articles a
             LEFT JOIN kb_categories c ON c.id = a.category_id
             LEFT JOIN users u ON u.id = a.owner_id
             WHERE ${whereParts.join(" AND ")}
             ORDER BY ${orderSql}
             LIMIT ${safeLimit} OFFSET ${safeOffset}`,
            [...selectParams, ...params]
        );

        return res.status(200).json({
            success: true,
            articles: rows.map(formatArticleSummary),
            total: rows.length
        });
    } catch (err) {
        console.error("[KB] searchKbArticles error:", err);
        return res.status(500).json({ success: false, message: "Knowledge Base search failed." });
    }
};

const suggestKbArticles = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.kbPerm.canRead && !ctx.isAdmin) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const q = String(req.query.q || "").trim();
        const contextText = String(req.query.contextText || "").trim();
        const combined = `${q} ${contextText}`.trim();
        const keywords = extractKeywords(combined);

        const acl = buildAclSqlFilter(ctx, "a", { includeUnpublishedForAuthor: false });
        const whereParts = [acl.sql, "a.status = 'published'"];
        const params = [...acl.params];

        let scoreExpr = "(a.is_pinned * 2 + LEAST(a.helpful_count, 20) * 0.25)";
        const scoreParams = [];

        if (keywords.length > 0) {
            const kwConditions = [];
            const scoreParts = [];
            for (const kw of keywords) {
                const likeKw = `%${kw}%`;
                kwConditions.push("(a.title LIKE ? OR a.summary LIKE ? OR a.content_text LIKE ? OR LOWER(COALESCE(CAST(a.tags AS CHAR), '')) LIKE ?)");
                params.push(likeKw, likeKw, likeKw, likeKw);

                scoreParts.push(
                    "(CASE WHEN a.title LIKE ? THEN 8 ELSE 0 END + CASE WHEN LOWER(COALESCE(CAST(a.tags AS CHAR), '')) LIKE ? THEN 5 ELSE 0 END + CASE WHEN a.summary LIKE ? THEN 3 ELSE 0 END + CASE WHEN a.content_text LIKE ? THEN 1 ELSE 0 END)"
                );
                scoreParams.push(likeKw, likeKw, likeKw, likeKw);
            }
            whereParts.push(`(${kwConditions.join(" OR ")})`);
            scoreExpr = `(${scoreParts.join(" + ")} + (a.is_pinned * 2) + LEAST(a.helpful_count, 20) * 0.2)`;
        }

        const [rows] = await db.execute(
            `SELECT a.id, a.slug, a.title, a.summary, a.article_type, a.category_id, a.priority,
                    a.tags, a.labels, a.visibility, a.helpful_count, a.next_review_date, a.updated_at,
                    c.name AS category_name, c.color AS category_color,
                    u.name AS owner_name,
                    ${scoreExpr} AS match_score
             FROM kb_articles a
             LEFT JOIN kb_categories c ON c.id = a.category_id
             LEFT JOIN users u ON u.id = a.owner_id
             WHERE ${whereParts.join(" AND ")}
             ORDER BY match_score DESC, a.helpful_count DESC, a.updated_at DESC
             LIMIT 8`,
            [...scoreParams, ...params]
        );

        return res.status(200).json({
            success: true,
            keywords,
            suggestions: rows.map(formatArticleSummary)
        });
    } catch (err) {
        console.error("[KB] suggestKbArticles error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch article suggestions." });
    }
};

// ─── CATEGORIES, COLLECTIONS & TEMPLATES ─────────────────────────────────────

const getCategories = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const [rows] = await db.execute(
            `SELECT c.*, u.name AS owner_name
             FROM kb_categories c
             LEFT JOIN users u ON u.id = c.owner_id
             WHERE c.company_id = ? AND c.is_active = TRUE
             ORDER BY c.sort_order ASC, c.name ASC`,
            [ctx.companyId]
        );
        return res.status(200).json({ success: true, categories: rows });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch categories." });
    }
};

const createCategory = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate && !ctx.kbPerm.canDelete) {
            return res.status(403).json({ success: false, message: "Only KB managers or admins can manage categories." });
        }
        const { name, description, parent_id, icon, color, sort_order, owner_id } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Category name is required." });
        }
        const slug = await buildUniqueSlug("kb_categories", ctx.companyId, name);
        const [ins] = await db.execute(
            `INSERT INTO kb_categories (organization_id, company_id, parent_id, name, slug, description, icon, color, sort_order, owner_id, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                parent_id || null,
                name.trim(),
                slug,
                description || null,
                icon || "fa-book-open",
                color || "#2878C7",
                parseInt(sort_order, 10) || 0,
                owner_id || ctx.userId,
                ctx.userId
            ]
        );
        const [rows] = await db.execute("SELECT * FROM kb_categories WHERE id = ?", [ins.insertId]);
        return res.status(201).json({ success: true, category: rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to create category." });
    }
};

const updateCategory = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate && !ctx.kbPerm.canDelete) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        const { id } = req.params;
        const { name, description, parent_id, icon, color, sort_order, owner_id } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Category name is required." });
        }
        await db.execute(
            `UPDATE kb_categories
             SET name = ?, description = ?, parent_id = ?, icon = ?, color = ?, sort_order = ?, owner_id = ?
             WHERE id = ? AND company_id = ?`,
            [name.trim(), description || null, parent_id || null, icon || "fa-book-open", color || "#2878C7", parseInt(sort_order, 10) || 0, owner_id || null, id, ctx.companyId]
        );
        const [rows] = await db.execute("SELECT * FROM kb_categories WHERE id = ?", [id]);
        return res.status(200).json({ success: true, category: rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to update category." });
    }
};

const deleteCategory = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canDelete) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        await db.execute("UPDATE kb_categories SET is_active = FALSE WHERE id = ? AND company_id = ?", [req.params.id, ctx.companyId]);
        return res.status(200).json({ success: true, message: "Category archived." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to delete category." });
    }
};

const getCollections = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const [rows] = await db.execute(
            `SELECT col.*, u.name AS owner_name
             FROM kb_collections col
             LEFT JOIN users u ON u.id = col.owner_id
             WHERE col.company_id = ? AND col.is_active = TRUE
             ORDER BY col.sort_order ASC, col.name ASC`,
            [ctx.companyId]
        );
        return res.status(200).json({ success: true, collections: rows });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch collections." });
    }
};

const createCollection = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canWrite && !ctx.kbPerm.canUpdate) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        const { name, description, icon, cover_color, visibility, sort_order, owner_id } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Collection name is required." });
        }
        const slug = await buildUniqueSlug("kb_collections", ctx.companyId, name);
        const [ins] = await db.execute(
            `INSERT INTO kb_collections (organization_id, company_id, name, slug, description, icon, cover_color, owner_id, visibility, sort_order, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                name.trim(),
                slug,
                description || null,
                icon || "fa-layer-group",
                cover_color || "#17365D",
                owner_id || ctx.userId,
                visibility === "organization" ? "organization" : "company",
                parseInt(sort_order, 10) || 0,
                ctx.userId
            ]
        );
        const [rows] = await db.execute("SELECT * FROM kb_collections WHERE id = ?", [ins.insertId]);
        return res.status(201).json({ success: true, collection: rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to create collection." });
    }
};

const updateCollection = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        const { name, description, icon, cover_color, sort_order, owner_id } = req.body;
        await db.execute(
            `UPDATE kb_collections SET name = ?, description = ?, icon = ?, cover_color = ?, sort_order = ?, owner_id = ?
             WHERE id = ? AND company_id = ?`,
            [name?.trim(), description || null, icon || "fa-layer-group", cover_color || "#17365D", parseInt(sort_order, 10) || 0, owner_id || null, req.params.id, ctx.companyId]
        );
        const [rows] = await db.execute("SELECT * FROM kb_collections WHERE id = ?", [req.params.id]);
        return res.status(200).json({ success: true, collection: rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to update collection." });
    }
};

const deleteCollection = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canDelete) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        await db.execute("UPDATE kb_collections SET is_active = FALSE WHERE id = ? AND company_id = ?", [req.params.id, ctx.companyId]);
        return res.status(200).json({ success: true, message: "Collection removed." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to delete collection." });
    }
};

const getTemplates = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const [rows] = await db.execute(
            `SELECT * FROM kb_templates
             WHERE is_active = TRUE AND (is_system = TRUE OR company_id = ?)
             ORDER BY is_system DESC, name ASC`,
            [ctx.companyId]
        );
        return res.status(200).json({
            success: true,
            templates: rows.map((t) => ({
                ...t,
                faq_items: safeJsonParse(t.faq_items, null),
                default_tags: safeJsonParse(t.default_tags, [])
            }))
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to load templates." });
    }
};

const createTemplate = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canWrite) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        const { name, description, article_type, content_html, faq_items, default_category_id, default_tags, default_priority } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Template name is required." });
        }
        const [ins] = await db.execute(
            `INSERT INTO kb_templates
             (organization_id, company_id, name, description, article_type, content_html, faq_items, default_category_id, default_tags, default_priority, is_system, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                name.trim(),
                description || null,
                article_type || "article",
                content_html || "",
                faq_items ? JSON.stringify(faq_items) : null,
                default_category_id || null,
                JSON.stringify(default_tags || []),
                default_priority || "medium",
                ctx.userId
            ]
        );
        const [rows] = await db.execute("SELECT * FROM kb_templates WHERE id = ?", [ins.insertId]);
        return res.status(201).json({ success: true, template: rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to create template." });
    }
};

// ─── ARTICLES CRUD, VIEW & PERMISSION-AWARE CARDS ────────────────────────────

const getArticles = async (req, res) => {
    req.query.includeDrafts = req.query.includeDrafts || "true";
    return searchKbArticles(req, res);
};

const getArticleById = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const { id } = req.params;
        const isNumeric = /^\d+$/.test(String(id));

        const [rows] = await db.execute(
            `SELECT a.*, c.name AS category_name, c.slug AS category_slug, c.color AS category_color,
                    u.name AS owner_name, u.email AS owner_email, u.role AS owner_role,
                    cu.name AS creator_name
             FROM kb_articles a
             LEFT JOIN kb_categories c ON c.id = a.category_id
             LEFT JOIN users u ON u.id = a.owner_id
             LEFT JOIN users cu ON cu.id = a.created_by
             WHERE ${isNumeric ? "a.id = ?" : "(a.slug = ? OR a.share_token = ?)"} AND a.deleted_at IS NULL
             LIMIT 1`,
            isNumeric ? [parseInt(id, 10)] : [id, id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Knowledge article not found." });
        }

        const article = rows[0];
        const canRead = await canUserAccessArticle(ctx, article, "read");
        if (!canRead) {
            return res.status(403).json({
                success: false,
                restricted: true,
                message: "You do not have permission to view this restricted knowledge article."
            });
        }

        const canEdit = await canUserAccessArticle(ctx, article, "edit");
        const canReview = await canUserAccessArticle(ctx, article, "review");

        // If user is a standard reader and a newer draft/review revision is underway, serve the published_version snapshot
        let displayArticle = formatArticleSummary(article);
        if (!canEdit && !canReview && article.status !== "published" && article.published_version) {
            const [verRows] = await db.execute(
                "SELECT * FROM kb_article_versions WHERE article_id = ? AND version_number = ? LIMIT 1",
                [article.id, article.published_version]
            );
            if (verRows.length > 0) {
                const pv = verRows[0];
                displayArticle = {
                    ...displayArticle,
                    title: pv.title,
                    summary: pv.summary,
                    article_type: pv.article_type,
                    content_html: pv.content_html,
                    faq_items: safeJsonParse(pv.faq_items, []),
                    toc_json: safeJsonParse(pv.toc_json, []),
                    tags: safeJsonParse(pv.tags, []),
                    labels: safeJsonParse(pv.labels, []),
                    priority: pv.priority,
                    status: "published",
                    displayed_version: pv.version_number
                };
            }
        }

        // Track unique per-user view count (skip if preview/edit query flag)
        if (req.query.trackView !== "false" && ctx.userId > 0) {
            try {
                const [viewIns] = await db.execute(
                    "INSERT IGNORE INTO kb_article_views (article_id, user_id) VALUES (?, ?)",
                    [article.id, ctx.userId]
                );
                if (viewIns.affectedRows > 0) {
                    const [cntRows] = await db.execute(
                        "SELECT COUNT(*) AS cnt FROM kb_article_views WHERE article_id = ?",
                        [article.id]
                    );
                    const uniqueViews = Number(cntRows[0]?.cnt || 1);
                    await db.execute("UPDATE kb_articles SET view_count = ? WHERE id = ?", [uniqueViews, article.id]);
                    displayArticle.view_count = uniqueViews;
                } else {
                    await db.execute(
                        "UPDATE kb_article_views SET last_viewed_at = NOW() WHERE article_id = ? AND user_id = ?",
                        [article.id, ctx.userId]
                    );
                }
            } catch (_) {}
        }

        const [[permRows], [colRows], [fbRows], [myFbRows], [versionRows], [staleRows]] = await Promise.all([
            db.execute("SELECT target_type, target_id, access_level FROM kb_article_permissions WHERE article_id = ?", [article.id]),
            db.execute(
                `SELECT col.id, col.name, col.slug, col.cover_color
                 FROM kb_collection_articles ca
                 JOIN kb_collections col ON col.id = ca.collection_id
                 WHERE ca.article_id = ?`,
                [article.id]
            ),
            db.execute(
                `SELECT f.*, u.name AS user_name, ru.name AS resolved_by_name
                 FROM kb_article_feedback f
                 JOIN users u ON u.id = f.user_id
                 LEFT JOIN users ru ON ru.id = f.resolved_by
                 WHERE f.article_id = ?
                 ORDER BY f.created_at DESC
                 LIMIT 30`,
                [article.id]
            ),
            db.execute(
                "SELECT * FROM kb_article_feedback WHERE article_id = ? AND user_id = ? LIMIT 1",
                [article.id, ctx.userId]
            ),
            db.execute(
                `SELECT v.id, v.version_number, v.title, v.status_snapshot, v.change_summary, v.created_at, u.name AS editor_name
                 FROM kb_article_versions v
                 LEFT JOIN users u ON u.id = v.edited_by
                 WHERE v.article_id = ?
                 ORDER BY v.version_number DESC`,
                [article.id]
            ),
            db.execute(
                "SELECT * FROM kb_stale_alerts WHERE article_id = ? AND status = 'open' ORDER BY triggered_at DESC LIMIT 5",
                [article.id]
            )
        ]);

        return res.status(200).json({
            success: true,
            article: displayArticle,
            permissions: permRows,
            collections: colRows,
            feedback: fbRows,
            my_feedback: myFbRows[0] || null,
            versions: versionRows,
            stale_alerts: staleRows,
            capabilities: {
                canEdit,
                canReview,
                canDelete: ctx.isAdmin || ctx.kbPerm.canDelete || Number(article.owner_id) === ctx.userId
            }
        });
    } catch (err) {
        console.error("[KB] getArticleById error:", err);
        return res.status(500).json({ success: false, message: "Failed to load article." });
    }
};

/**
 * Lightweight permission-aware card endpoint for Chat & Email embed previews.
 * Never exposes restricted article title or content to unauthorized users.
 */
const getArticleCard = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const { id } = req.params;
        const [rows] = await db.execute(
            `SELECT a.id, a.organization_id, a.company_id, a.title, a.summary, a.article_type,
                    a.priority, a.status, a.published_version, a.visibility, a.owner_id, a.created_by,
                    a.tags, a.labels, a.updated_at, a.deleted_at,
                    c.name AS category_name, c.color AS category_color, u.name AS owner_name
             FROM kb_articles a
             LEFT JOIN kb_categories c ON c.id = a.category_id
             LEFT JOIN users u ON u.id = a.owner_id
             WHERE a.id = ? AND a.deleted_at IS NULL
             LIMIT 1`,
            [parseInt(id, 10)]
        );

        if (rows.length === 0) {
            return res.status(200).json({
                success: true,
                restricted: true,
                card: { id: Number(id), restricted: true, message: "Article unavailable" }
            });
        }

        const article = rows[0];
        const allowed = await canUserAccessArticle(ctx, article, "read");
        if (!allowed) {
            return res.status(200).json({
                success: true,
                restricted: true,
                card: {
                    id: article.id,
                    restricted: true,
                    message: "Restricted Knowledge Article — You do not have permission to view this article."
                }
            });
        }

        return res.status(200).json({
            success: true,
            restricted: false,
            card: {
                id: article.id,
                restricted: false,
                title: article.title,
                summary: article.summary,
                article_type: article.article_type,
                category_name: article.category_name,
                category_color: article.category_color,
                priority: article.priority,
                owner_name: article.owner_name,
                tags: safeJsonParse(article.tags, []),
                labels: safeJsonParse(article.labels, []),
                updated_at: article.updated_at
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to resolve article card." });
    }
};

const createArticle = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canWrite) {
            return res.status(403).json({ success: false, message: "You do not have permission to create KB articles." });
        }

        const {
            title,
            summary,
            article_type = "article",
            category_id,
            template_id,
            owner_id,
            content_html = "",
            faq_items = null,
            tags = [],
            labels = [],
            priority = "medium",
            visibility = "company",
            allow_external_share = false,
            is_pinned = false,
            review_interval_days = 90,
            next_review_date,
            status = "draft",
            collection_ids = [],
            permissions = [],
            change_summary = "Initial version"
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: "Article title is required." });
        }

        const canDirectPublish = ctx.isAdmin || ctx.kbPerm.canUpdate;
        const targetStatus =
            status === "published" && canDirectPublish
                ? "published"
                : status === "in_review"
                ? "in_review"
                : "draft";

        const extracted = extractContentMetadata(content_html, faq_items);
        const slug = await buildUniqueSlug("kb_articles", ctx.companyId, title);
        const shareToken = generateShareToken();
        const parsedOwner = parseInt(owner_id, 10);
        const resolvedOwnerId = !isNaN(parsedOwner) && parsedOwner > 0 ? parsedOwner : ctx.userId;
        const resolvedReviewDate = next_review_date || computeNextReviewDate(review_interval_days);

        const [ins] = await db.execute(
            `INSERT INTO kb_articles
             (organization_id, company_id, slug, title, summary, article_type, category_id, template_id,
              owner_id, created_by, updated_by, content_html, content_text, faq_items, toc_json,
              tags, labels, priority, status, current_version, published_version, visibility,
              share_token, allow_external_share, is_pinned, review_interval_days, next_review_date,
              last_reviewed_at, last_reviewed_by, published_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                slug,
                title.trim(),
                summary || null,
                article_type === "faq" ? "faq" : "article",
                category_id || null,
                template_id || null,
                resolvedOwnerId,
                ctx.userId,
                ctx.userId,
                extracted.contentHtml,
                extracted.contentText,
                faq_items ? JSON.stringify(faq_items) : null,
                JSON.stringify(extracted.toc),
                JSON.stringify(tags || []),
                JSON.stringify(labels || []),
                priority || "medium",
                targetStatus,
                targetStatus === "published" ? 1 : null,
                visibility || "company",
                shareToken,
                allow_external_share ? 1 : 0,
                is_pinned ? 1 : 0,
                parseInt(review_interval_days, 10) || 90,
                resolvedReviewDate,
                targetStatus === "published" ? new Date() : null,
                targetStatus === "published" ? ctx.userId : null,
                targetStatus === "published" ? new Date() : null
            ]
        );

        const articleId = ins.insertId;

        await createVersionSnapshot({
            articleId,
            versionNumber: 1,
            title: title.trim(),
            summary,
            articleType: article_type === "faq" ? "faq" : "article",
            contentHtml: extracted.contentHtml,
            contentText: extracted.contentText,
            faqItems: faq_items,
            tocJson: extracted.toc,
            tags,
            labels,
            priority,
            statusSnapshot: targetStatus,
            changeSummary: change_summary,
            editedBy: ctx.userId
        });

        await syncArticleRelations(articleId, {
            collectionIds: collection_ids,
            permissions
        });

        if (targetStatus === "in_review") {
            await db.execute(
                `INSERT INTO kb_review_requests (article_id, version_number, submitted_by, status, submission_note)
                 VALUES (?, 1, ?, 'pending', ?)`,
                [articleId, ctx.userId, req.body.submission_note || "Submitted for review"]
            );
        }

        try {
            await createAuditLog(
                ctx.userId,
                req.user?.name || req.user?.username || "User",
                req.headers["x-device-id"] || "Unknown",
                "Knowledge Base",
                "created",
                null,
                { id: articleId, title: title.trim(), status: targetStatus }
            );
        } catch (_) {}

        return res.status(201).json({
            success: true,
            id: articleId,
            status: targetStatus,
            message: targetStatus === "published" ? "Article published." : "Article saved."
        });
    } catch (err) {
        console.error("[KB] createArticle error:", err);
        return res.status(500).json({ success: false, message: "Failed to create article." });
    }
};

const updateArticle = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);

        const [rows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Article not found." });
        }
        const existing = rows[0];

        const canEdit = await canUserAccessArticle(ctx, existing, "edit");
        if (!canEdit) {
            return res.status(403).json({ success: false, message: "You do not have permission to edit this article." });
        }

        const {
            title = existing.title,
            summary = existing.summary,
            article_type = existing.article_type,
            category_id = existing.category_id,
            owner_id = existing.owner_id,
            content_html = existing.content_html,
            faq_items = safeJsonParse(existing.faq_items, null),
            tags = safeJsonParse(existing.tags, []),
            labels = safeJsonParse(existing.labels, []),
            priority = existing.priority,
            visibility = existing.visibility,
            allow_external_share = existing.allow_external_share,
            is_pinned = existing.is_pinned,
            review_interval_days = existing.review_interval_days,
            next_review_date = existing.next_review_date,
            status,
            collection_ids,
            permissions,
            change_summary = "Updated article",
            create_new_version = true
        } = req.body;

        const canDirectPublish = ctx.isAdmin || ctx.kbPerm.canUpdate;
        let nextStatus = existing.status;
        if (status === "published" && canDirectPublish) nextStatus = "published";
        else if (status === "in_review") nextStatus = "in_review";
        else if (status === "draft") nextStatus = "draft";

        const extracted = extractContentMetadata(content_html, faq_items);
        const nextVersion = create_new_version ? existing.current_version + 1 : existing.current_version;
        const nextPublishedVersion = nextStatus === "published" ? nextVersion : existing.published_version;

        await db.execute(
            `UPDATE kb_articles
             SET title = ?, summary = ?, article_type = ?, category_id = ?, owner_id = ?, updated_by = ?,
                 content_html = ?, content_text = ?, faq_items = ?, toc_json = ?, tags = ?, labels = ?,
                 priority = ?, status = ?, current_version = ?, published_version = ?, visibility = ?,
                 allow_external_share = ?, is_pinned = ?, review_interval_days = ?, next_review_date = ?,
                 published_at = IF(? = 'published' AND published_at IS NULL, NOW(), published_at),
                 last_reviewed_at = IF(? = 'published', NOW(), last_reviewed_at),
                 last_reviewed_by = IF(? = 'published', ?, last_reviewed_by)
             WHERE id = ?`,
            [
                title.trim(),
                summary || null,
                article_type === "faq" ? "faq" : "article",
                category_id || null,
                !isNaN(parseInt(owner_id, 10)) ? parseInt(owner_id, 10) : existing.owner_id,
                ctx.userId,
                extracted.contentHtml,
                extracted.contentText,
                faq_items ? JSON.stringify(faq_items) : null,
                JSON.stringify(extracted.toc),
                JSON.stringify(tags || []),
                JSON.stringify(labels || []),
                priority || "medium",
                nextStatus,
                nextVersion,
                nextPublishedVersion,
                visibility || existing.visibility,
                allow_external_share ? 1 : 0,
                is_pinned ? 1 : 0,
                parseInt(review_interval_days, 10) || 90,
                next_review_date || computeNextReviewDate(review_interval_days),
                nextStatus,
                nextStatus,
                nextStatus,
                ctx.userId,
                articleId
            ]
        );

        await createVersionSnapshot({
            articleId,
            versionNumber: nextVersion,
            title: title.trim(),
            summary,
            articleType: article_type === "faq" ? "faq" : "article",
            contentHtml: extracted.contentHtml,
            contentText: extracted.contentText,
            faqItems: faq_items,
            tocJson: extracted.toc,
            tags,
            labels,
            priority,
            statusSnapshot: nextStatus,
            changeSummary: change_summary,
            editedBy: ctx.userId
        });

        await syncArticleRelations(articleId, {
            collectionIds: collection_ids,
            permissions
        });

        if (nextStatus === "in_review") {
            await db.execute(
                `INSERT INTO kb_review_requests (article_id, version_number, submitted_by, status, submission_note)
                 VALUES (?, ?, ?, 'pending', ?)`,
                [articleId, nextVersion, ctx.userId, req.body.submission_note || change_summary]
            );
        }

        if (nextStatus === "published") {
            await db.execute(
                "UPDATE kb_stale_alerts SET status = 'resolved', resolved_at = NOW() WHERE article_id = ? AND status IN ('open', 'snoozed')",
                [articleId]
            );
        }

        return res.status(200).json({
            success: true,
            id: articleId,
            version: nextVersion,
            status: nextStatus,
            message: "Article updated."
        });
    } catch (err) {
        console.error("[KB] updateArticle error:", err);
        return res.status(500).json({ success: false, message: "Failed to update article." });
    }
};

const archiveArticle = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const [rows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const canEdit = await canUserAccessArticle(ctx, rows[0], "edit");
        if (!canEdit && !ctx.kbPerm.canDelete) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        await db.execute(
            "UPDATE kb_articles SET status = 'archived', published_version = NULL, archived_at = NOW(), updated_by = ? WHERE id = ?",
            [ctx.userId, articleId]
        );
        return res.status(200).json({ success: true, message: "Article archived." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to archive article." });
    }
};

const restoreArticle = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const [rows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const canEdit = await canUserAccessArticle(ctx, rows[0], "edit");
        if (!canEdit) return res.status(403).json({ success: false, message: "Permission denied." });

        await db.execute(
            "UPDATE kb_articles SET status = 'draft', archived_at = NULL, updated_by = ? WHERE id = ?",
            [ctx.userId, articleId]
        );
        return res.status(200).json({ success: true, message: "Article restored to draft." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to restore article." });
    }
};

const deleteArticle = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const [rows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        if (!ctx.isAdmin && !ctx.kbPerm.canDelete && Number(rows[0].owner_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        await db.execute("UPDATE kb_articles SET deleted_at = NOW(), updated_by = ? WHERE id = ?", [ctx.userId, articleId]);
        return res.status(200).json({ success: true, message: "Article deleted." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to delete article." });
    }
};

// ─── VERSIONING ──────────────────────────────────────────────────────────────

const getArticleVersionDetail = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const versionNumber = parseInt(req.params.versionNumber, 10);

        const [artRows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (artRows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const canRead = await canUserAccessArticle(ctx, artRows[0], "read");
        if (!canRead) return res.status(403).json({ success: false, message: "Permission denied." });

        const [verRows] = await db.execute(
            `SELECT v.*, u.name AS editor_name
             FROM kb_article_versions v
             LEFT JOIN users u ON u.id = v.edited_by
             WHERE v.article_id = ? AND v.version_number = ? LIMIT 1`,
            [articleId, versionNumber]
        );
        if (verRows.length === 0) return res.status(404).json({ success: false, message: "Version not found." });

        const v = verRows[0];
        return res.status(200).json({
            success: true,
            version: {
                ...v,
                tags: safeJsonParse(v.tags, []),
                labels: safeJsonParse(v.labels, []),
                faq_items: safeJsonParse(v.faq_items, []),
                toc_json: safeJsonParse(v.toc_json, [])
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch version details." });
    }
};

const restoreArticleVersion = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const versionNumber = parseInt(req.params.versionNumber, 10);

        const [artRows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (artRows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const canEdit = await canUserAccessArticle(ctx, artRows[0], "edit");
        if (!canEdit) return res.status(403).json({ success: false, message: "Permission denied." });

        const [verRows] = await db.execute(
            "SELECT * FROM kb_article_versions WHERE article_id = ? AND version_number = ? LIMIT 1",
            [articleId, versionNumber]
        );
        if (verRows.length === 0) return res.status(404).json({ success: false, message: "Version not found." });

        const src = verRows[0];
        const nextVersion = artRows[0].current_version + 1;

        await db.execute(
            `UPDATE kb_articles
             SET title = ?, summary = ?, article_type = ?, content_html = ?, content_text = ?,
                 faq_items = ?, toc_json = ?, tags = ?, labels = ?, priority = ?,
                 current_version = ?, status = 'draft', updated_by = ?
             WHERE id = ?`,
            [
                src.title,
                src.summary,
                src.article_type,
                src.content_html,
                src.content_text,
                src.faq_items,
                src.toc_json,
                src.tags,
                src.labels,
                src.priority,
                nextVersion,
                ctx.userId,
                articleId
            ]
        );

        await createVersionSnapshot({
            articleId,
            versionNumber: nextVersion,
            title: src.title,
            summary: src.summary,
            articleType: src.article_type,
            contentHtml: src.content_html,
            contentText: src.content_text,
            faqItems: safeJsonParse(src.faq_items, null),
            tocJson: safeJsonParse(src.toc_json, []),
            tags: safeJsonParse(src.tags, []),
            labels: safeJsonParse(src.labels, []),
            priority: src.priority,
            statusSnapshot: "draft",
            changeSummary: `Restored from v${versionNumber}`,
            editedBy: ctx.userId
        });

        return res.status(200).json({
            success: true,
            version: nextVersion,
            message: `Restored content from v${versionNumber} as draft v${nextVersion}.`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to restore version." });
    }
};

// ─── REVIEW & APPROVAL QUEUE ─────────────────────────────────────────────────

const submitArticleForReview = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const [rows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const canEdit = await canUserAccessArticle(ctx, rows[0], "edit");
        if (!canEdit) return res.status(403).json({ success: false, message: "Permission denied." });

        const { submission_note = "Ready for review", reviewer_id = null } = req.body;
        await db.execute("UPDATE kb_articles SET status = 'in_review', updated_by = ? WHERE id = ?", [ctx.userId, articleId]);

        const [ins] = await db.execute(
            `INSERT INTO kb_review_requests (article_id, version_number, submitted_by, reviewer_id, status, submission_note)
             VALUES (?, ?, ?, 'pending', ?)`,
            [articleId, rows[0].current_version, ctx.userId, submission_note]
        );

        return res.status(201).json({ success: true, reviewId: ins.insertId, message: "Submitted for review." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to submit for review." });
    }
};

const getReviewQueue = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const isReviewer = ctx.isAdmin || ctx.kbPerm.canUpdate;
        const { status = "pending", mineOnly = "false" } = req.query;

        const whereParts = ["a.deleted_at IS NULL", "a.company_id = ?"];
        const params = [ctx.companyId];

        if (!isReviewer || mineOnly === "true") {
            whereParts.push("(r.submitted_by = ? OR a.owner_id = ?)");
            params.push(ctx.userId, ctx.userId);
        }

        if (status && status !== "all") {
            whereParts.push("r.status = ?");
            params.push(status);
        }

        const [rows] = await db.execute(
            `SELECT r.*, a.title, a.summary, a.article_type, a.priority, a.category_id, a.current_version,
                    a.published_version, a.status AS article_status, a.visibility, a.tags, a.next_review_date,
                    c.name AS category_name, su.name AS submitter_name, ou.name AS owner_name, ru.name AS reviewer_name,
                    (SELECT COUNT(*) FROM kb_review_comments rc WHERE rc.review_request_id = r.id) AS comments_count
             FROM kb_review_requests r
             JOIN kb_articles a ON a.id = r.article_id
             LEFT JOIN kb_categories c ON c.id = a.category_id
             LEFT JOIN users su ON su.id = r.submitted_by
             LEFT JOIN users ou ON ou.id = a.owner_id
             LEFT JOIN users ru ON ru.id = r.reviewer_id
             WHERE ${whereParts.join(" AND ")}
             ORDER BY FIELD(r.status, 'pending', 'changes_requested', 'approved', 'rejected'), r.created_at DESC
             LIMIT 100`,
            params
        );

        return res.status(200).json({
            success: true,
            canReview: isReviewer,
            reviews: rows.map((r) => ({ ...r, tags: safeJsonParse(r.tags, []) }))
        });
    } catch (err) {
        console.error("[KB] getReviewQueue error:", err);
        return res.status(500).json({ success: false, message: "Failed to load review queue." });
    }
};

const getReviewDiffAndComments = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const reviewId = parseInt(req.params.reviewId, 10);

        const [revRows] = await db.execute(
            `SELECT r.*, a.title AS current_title, a.published_version, a.owner_id, a.company_id
             FROM kb_review_requests r
             JOIN kb_articles a ON a.id = r.article_id
             WHERE r.id = ? AND a.deleted_at IS NULL`,
            [reviewId]
        );
        if (revRows.length === 0) return res.status(404).json({ success: false, message: "Review request not found." });

        const rev = revRows[0];
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate && rev.submitted_by !== ctx.userId && rev.owner_id !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const [[submittedVer], [publishedVer], [comments]] = await Promise.all([
            db.execute(
                "SELECT * FROM kb_article_versions WHERE article_id = ? AND version_number = ? LIMIT 1",
                [rev.article_id, rev.version_number]
            ),
            rev.published_version
                ? db.execute(
                      "SELECT * FROM kb_article_versions WHERE article_id = ? AND version_number = ? LIMIT 1",
                      [rev.article_id, rev.published_version]
                  )
                : Promise.resolve([[]]),
            db.execute(
                `SELECT rc.*, u.name AS author_name
                 FROM kb_review_comments rc
                 JOIN users u ON u.id = rc.author_id
                 WHERE rc.review_request_id = ?
                 ORDER BY rc.created_at ASC`,
                [reviewId]
            )
        ]);

        return res.status(200).json({
            success: true,
            review: rev,
            submittedVersion: submittedVer[0] || null,
            publishedVersion: publishedVer[0] || null,
            comments
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to fetch review details." });
    }
};

const approveReviewRequest = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate) {
            return res.status(403).json({ success: false, message: "Only reviewers or admins can approve articles." });
        }

        const reviewId = parseInt(req.params.reviewId, 10);
        const { decision_note = "Approved and published", next_review_date } = req.body;

        const [rows] = await db.execute(
            `SELECT r.*, a.review_interval_days, a.title, a.owner_id
             FROM kb_review_requests r
             JOIN kb_articles a ON a.id = r.article_id
             WHERE r.id = ? AND a.deleted_at IS NULL`,
            [reviewId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Review request not found." });

        const rev = rows[0];
        const resolvedReviewDate = next_review_date || computeNextReviewDate(rev.review_interval_days);

        await db.execute(
            `UPDATE kb_review_requests
             SET status = 'approved', reviewer_id = ?, decision_note = ?, reviewed_at = NOW()
             WHERE id = ?`,
            [ctx.userId, decision_note, reviewId]
        );

        await db.execute(
            `UPDATE kb_articles
             SET status = 'published',
                 published_version = ?,
                 published_at = COALESCE(published_at, NOW()),
                 last_reviewed_at = NOW(),
                 last_reviewed_by = ?,
                 next_review_date = ?
             WHERE id = ?`,
            [rev.version_number, ctx.userId, resolvedReviewDate, rev.article_id]
        );

        await db.execute(
            "UPDATE kb_article_versions SET status_snapshot = 'published' WHERE article_id = ? AND version_number = ?",
            [rev.article_id, rev.version_number]
        );

        await db.execute(
            "UPDATE kb_stale_alerts SET status = 'resolved', resolved_at = NOW() WHERE article_id = ? AND status IN ('open', 'snoozed')",
            [rev.article_id]
        );

        const io = getIO();
        if (io) {
            io.to(`user_${rev.submitted_by}`).emit("kb_review_updated", {
                articleId: rev.article_id,
                title: rev.title,
                status: "approved",
                decisionNote: decision_note
            });
        }

        return res.status(200).json({ success: true, message: "Article approved and published." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to approve review request." });
    }
};

const requestReviewChanges = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const reviewId = parseInt(req.params.reviewId, 10);
        const { decision_note = "Changes requested" } = req.body;

        const [rows] = await db.execute(
            `SELECT r.*, a.title FROM kb_review_requests r JOIN kb_articles a ON a.id = r.article_id WHERE r.id = ?`,
            [reviewId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Review request not found." });

        const rev = rows[0];
        await db.execute(
            `UPDATE kb_review_requests
             SET status = 'changes_requested', reviewer_id = ?, decision_note = ?, reviewed_at = NOW()
             WHERE id = ?`,
            [ctx.userId, decision_note, reviewId]
        );

        await db.execute("UPDATE kb_articles SET status = 'changes_requested' WHERE id = ?", [rev.article_id]);

        const io = getIO();
        if (io) {
            io.to(`user_${rev.submitted_by}`).emit("kb_review_updated", {
                articleId: rev.article_id,
                title: rev.title,
                status: "changes_requested",
                decisionNote: decision_note
            });
        }

        return res.status(200).json({ success: true, message: "Changes requested." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to request changes." });
    }
};

const addReviewComment = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const reviewId = parseInt(req.params.reviewId, 10);
        const { comment_text, section_ref = null } = req.body;
        if (!comment_text || !comment_text.trim()) {
            return res.status(400).json({ success: false, message: "Comment text is required." });
        }

        const [revRows] = await db.execute("SELECT article_id FROM kb_review_requests WHERE id = ?", [reviewId]);
        if (revRows.length === 0) return res.status(404).json({ success: false, message: "Review request not found." });

        const [ins] = await db.execute(
            `INSERT INTO kb_review_comments (review_request_id, article_id, author_id, section_ref, comment_text)
             VALUES (?, ?, ?, ?, ?)`,
            [reviewId, revRows[0].article_id, ctx.userId, section_ref, comment_text.trim()]
        );

        const [rows] = await db.execute(
            `SELECT rc.*, u.name AS author_name FROM kb_review_comments rc JOIN users u ON u.id = rc.author_id WHERE rc.id = ?`,
            [ins.insertId]
        );

        return res.status(201).json({ success: true, comment: rows[0] });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to add review comment." });
    }
};

const resolveReviewComment = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        await db.execute(
            "UPDATE kb_review_comments SET is_resolved = TRUE, resolved_by = ? WHERE id = ?",
            [ctx.userId, req.params.commentId]
        );
        return res.status(200).json({ success: true, message: "Comment resolved." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to resolve comment." });
    }
};

// ─── FEEDBACK & STALE CONTENT ALERTS ─────────────────────────────────────────

const submitArticleFeedback = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const { is_helpful, reason_code = null, comment = null } = req.body;

        const [artRows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (artRows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const canRead = await canUserAccessArticle(ctx, artRows[0], "read");
        if (!canRead) return res.status(403).json({ success: false, message: "Permission denied." });

        const helpfulFlag = is_helpful ? 1 : 0;
        await db.execute(
            `INSERT INTO kb_article_feedback (article_id, user_id, version_number, is_helpful, reason_code, comment, is_resolved)
             VALUES (?, ?, ?, ?, ?, ?, FALSE)
             ON DUPLICATE KEY UPDATE
                is_helpful = VALUES(is_helpful),
                reason_code = VALUES(reason_code),
                comment = VALUES(comment),
                version_number = VALUES(version_number),
                is_resolved = FALSE,
                updated_at = NOW()`,
            [articleId, ctx.userId, artRows[0].published_version || artRows[0].current_version, helpfulFlag, helpfulFlag ? null : reason_code, comment || null]
        );

        // Recalculate aggregate counts
        const [counts] = await db.execute(
            `SELECT
                SUM(CASE WHEN is_helpful = 1 THEN 1 ELSE 0 END) AS helpful_cnt,
                SUM(CASE WHEN is_helpful = 0 THEN 1 ELSE 0 END) AS not_helpful_cnt
             FROM kb_article_feedback WHERE article_id = ?`,
            [articleId]
        );
        const helpfulCnt = Number(counts[0]?.helpful_cnt || 0);
        const notHelpfulCnt = Number(counts[0]?.not_helpful_cnt || 0);

        await db.execute(
            "UPDATE kb_articles SET helpful_count = ?, not_helpful_count = ? WHERE id = ?",
            [helpfulCnt, notHelpfulCnt, articleId]
        );

        // Trigger stale alert if article accumulates negative feedback spike
        if (notHelpfulCnt >= 3 && notHelpfulCnt > helpfulCnt) {
            const [openAlerts] = await db.execute(
                "SELECT id FROM kb_stale_alerts WHERE article_id = ? AND alert_type = 'low_helpfulness' AND status = 'open' LIMIT 1",
                [articleId]
            );
            if (openAlerts.length === 0) {
                const msg = `Low helpfulness alert: ${notHelpfulCnt} users marked this article not helpful.`;
                await db.execute(
                    `INSERT INTO kb_stale_alerts (article_id, owner_id, alert_type, message, status)
                     VALUES (?, ?, 'low_helpfulness', ?, 'open')`,
                    [articleId, artRows[0].owner_id, msg]
                );
                const io = getIO();
                if (io) {
                    io.to(`user_${artRows[0].owner_id}`).emit("kb_stale_alert", {
                        articleId,
                        title: artRows[0].title,
                        alertType: "low_helpfulness",
                        message: msg,
                        deepLinkUrl: `/knowledge/articles/${articleId}`
                    });
                }
            }
        }

        return res.status(200).json({
            success: true,
            helpful_count: helpfulCnt,
            not_helpful_count: notHelpfulCnt,
            message: "Thank you for your feedback!"
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to record feedback." });
    }
};

const resolveFeedbackItem = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        await db.execute(
            "UPDATE kb_article_feedback SET is_resolved = TRUE, resolved_by = ?, resolved_at = NOW() WHERE id = ?",
            [ctx.userId, req.params.feedbackId]
        );
        return res.status(200).json({ success: true, message: "Feedback marked resolved." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to resolve feedback." });
    }
};

const getStaleAlerts = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const includeAll = (ctx.isAdmin || ctx.kbPerm.canUpdate) && req.query.scope === "all";

        const [rows] = await db.execute(
            `SELECT sa.*, a.title, a.status AS article_status, a.next_review_date, a.helpful_count, a.not_helpful_count,
                    c.name AS category_name, u.name AS owner_name
             FROM kb_stale_alerts sa
             JOIN kb_articles a ON a.id = sa.article_id
             LEFT JOIN kb_categories c ON c.id = a.category_id
             LEFT JOIN users u ON u.id = sa.owner_id
             WHERE a.deleted_at IS NULL
               AND a.company_id = ?
               AND (${includeAll ? "TRUE" : "sa.owner_id = ?"})
               AND sa.status IN ('open', 'snoozed')
             ORDER BY FIELD(sa.alert_type, 'review_overdue', 'low_helpfulness', 'review_due'), sa.triggered_at DESC`,
            includeAll ? [ctx.companyId] : [ctx.companyId, ctx.userId]
        );

        return res.status(200).json({ success: true, alerts: rows });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to load stale-content alerts." });
    }
};

const snoozeStaleAlert = async (req, res) => {
    try {
        const days = Math.max(1, Math.min(parseInt(req.body.days, 10) || 7, 30));
        await db.execute(
            "UPDATE kb_stale_alerts SET status = 'snoozed', snoozed_until = DATE_ADD(NOW(), INTERVAL ? DAY) WHERE id = ?",
            [days, req.params.id]
        );
        return res.status(200).json({ success: true, message: `Alert snoozed for ${days} days.` });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to snooze alert." });
    }
};

const resolveStaleAlert = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const alertId = parseInt(req.params.id, 10);
        const [rows] = await db.execute("SELECT article_id FROM kb_stale_alerts WHERE id = ?", [alertId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Alert not found." });

        const [artRows] = await db.execute("SELECT review_interval_days FROM kb_articles WHERE id = ?", [rows[0].article_id]);
        const nextDate = req.body.next_review_date || computeNextReviewDate(artRows[0]?.review_interval_days || 90);

        await db.execute(
            "UPDATE kb_articles SET last_reviewed_at = NOW(), last_reviewed_by = ?, next_review_date = ? WHERE id = ?",
            [ctx.userId, nextDate, rows[0].article_id]
        );
        await db.execute(
            "UPDATE kb_stale_alerts SET status = 'resolved', resolved_at = NOW() WHERE article_id = ? AND status IN ('open', 'snoozed')",
            [rows[0].article_id]
        );

        return res.status(200).json({ success: true, next_review_date: nextDate, message: "Article marked reviewed and alert resolved." });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to resolve alert." });
    }
};

const triggerStaleScan = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        if (!ctx.isAdmin && !ctx.kbPerm.canUpdate) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        const result = await runKbStaleContentScan(getIO(), true);
        return res.status(200).json({ success: true, ...result });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to run stale scan." });
    }
};

// ─── PERMISSION-AWARE SHARING (LINK & EMAIL) ─────────────────────────────────

const shareArticleLink = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const [rows] = await db.execute("SELECT * FROM kb_articles WHERE id = ? AND deleted_at IS NULL", [articleId]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const article = rows[0];
        const canRead = await canUserAccessArticle(ctx, article, "read");
        if (!canRead) {
            return res.status(403).json({ success: false, message: "You cannot share an article you do not have permission to view." });
        }

        const { resolveTenantFrontendOrigin } = require("../utils/tenantSlug.js");
        const frontendOrigin = (req.body.origin || resolveTenantFrontendOrigin(req)).replace(/\/+$/, "");
        const shareUrl = `${frontendOrigin}/knowledge/articles/${article.id}?share=${article.share_token}`;

        await db.execute("UPDATE kb_articles SET share_count = share_count + 1 WHERE id = ?", [article.id]);
        await db.execute(
            "INSERT INTO kb_share_logs (article_id, shared_by, channel, target_ref) VALUES (?, ?, ?, ?)",
            [article.id, ctx.userId, req.body.channel || "copy_link", req.body.target_ref || null]
        );

        return res.status(200).json({
            success: true,
            shareUrl,
            visibility: article.visibility,
            isRestricted: ["department", "user_types", "restricted"].includes(article.visibility),
            warning:
                ["department", "user_types", "restricted"].includes(article.visibility)
                    ? "Only users with permission to this article can open this link."
                    : null
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Failed to generate share link." });
    }
};

const shareArticleEmail = async (req, res) => {
    try {
        const ctx = await getUserAclContext(req.user);
        const articleId = parseInt(req.params.id, 10);
        const { recipients = [], subject = "", note = "", include_excerpt = false, origin } = req.body;

        if (!Array.isArray(recipients) || recipients.length === 0) {
            return res.status(400).json({ success: false, message: "At least one recipient email is required." });
        }

        const [rows] = await db.execute(
            `SELECT a.*, c.name AS category_name
             FROM kb_articles a
             LEFT JOIN kb_categories c ON c.id = a.category_id
             WHERE a.id = ? AND a.deleted_at IS NULL`,
            [articleId]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: "Article not found." });

        const article = rows[0];
        const canRead = await canUserAccessArticle(ctx, article, "read");
        if (!canRead) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const isRestricted = ["department", "user_types", "restricted"].includes(article.visibility);
        const { resolveTenantFrontendOrigin } = require("../utils/tenantSlug.js");
        const frontendOrigin = (origin || resolveTenantFrontendOrigin(req)).replace(/\/+$/, "");
        const shareUrl = `${frontendOrigin}/knowledge/articles/${article.id}?share=${article.share_token}`;
        const senderName = req.user?.name || req.user?.username || "A teammate";

        // Prevent leaking full excerpt of restricted articles via email unless explicitly allowed and non-restricted
        const safeExcerpt =
            include_excerpt && !isRestricted
                ? `<p style="margin:12px 0;color:#cbd5e1;font-size:13px;line-height:1.6;">${article.summary || String(article.content_text || "").slice(0, 280)}</p>`
                : "";

        const emailSubject = (subject || "").trim() || `${senderName} shared a Knowledge Base article: ${article.title}`;
        let sentCount = 0;

        for (const toEmail of recipients) {
            const cleanEmail = String(toEmail || "").trim();
            if (!cleanEmail) continue;
            await sendEmail({
                to: cleanEmail,
                subject: emailSubject,
                text: `${senderName} shared a Knowledge Base link with you.\n\n${note ? `Note: ${note}\n\n` : ""}Open article: ${shareUrl}\n\nNote: Access is permission-aware and requires signing in to Interlink.`,
                html: wrapInterlinkTemplate({
                    title: "Knowledge Base Article Shared",
                    preheader: `${senderName} shared a Knowledge Base link`,
                    contentHtml: `
                        <h2 style="margin:0 0 10px 0;color:#ffffff;font-size:20px;">Knowledge Base Resource</h2>
                        <p style="margin:0 0 14px 0;color:#cbd5e1;font-size:14px;">
                            <strong>${senderName}</strong> shared a Knowledge Base ${article.article_type === "faq" ? "FAQ" : "article"} with you.
                        </p>
                        ${note ? `<div style="background:#0f172a;border-left:3px solid #2878C7;padding:12px;margin-bottom:16px;color:#e2e8f0;font-size:13px;">${note}</div>` : ""}
                        ${!isRestricted ? `<p style="margin:0 0 6px 0;color:#38bdf8;font-size:15px;font-weight:700;">${article.title}</p>` : `<p style="margin:0 0 6px 0;color:#fbbf24;font-size:13px;">This resource has permission-aware access. Sign in to view if authorized.</p>`}
                        ${safeExcerpt}
                        <div style="margin-top:20px;">
                            <a href="${shareUrl}" style="display:inline-block;padding:12px 24px;background:#2878C7;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:13px;">
                                Open in Interlink Knowledge Base
                            </a>
                        </div>
                    `
                })
            });
            sentCount += 1;
        }

        await db.execute("UPDATE kb_articles SET share_count = share_count + ? WHERE id = ?", [sentCount, article.id]);
        await db.execute(
            "INSERT INTO kb_share_logs (article_id, shared_by, channel, target_ref) VALUES (?, ?, 'email', ?)",
            [article.id, ctx.userId, recipients.join(", ").slice(0, 250)]
        );

        return res.status(200).json({
            success: true,
            sentCount,
            message: `Shared via email with ${sentCount} recipient(s).`
        });
    } catch (err) {
        console.error("[KB] shareArticleEmail error:", err);
        return res.status(500).json({ success: false, message: err.message || "Failed to send article email." });
    }
};

module.exports = {
    getKbHome,
    searchKbArticles,
    suggestKbArticles,
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    getCollections,
    createCollection,
    updateCollection,
    deleteCollection,
    getTemplates,
    createTemplate,
    getArticles,
    getArticleById,
    getArticleCard,
    createArticle,
    updateArticle,
    archiveArticle,
    restoreArticle,
    deleteArticle,
    getArticleVersionDetail,
    restoreArticleVersion,
    submitArticleForReview,
    getReviewQueue,
    getReviewDiffAndComments,
    approveReviewRequest,
    requestReviewChanges,
    addReviewComment,
    resolveReviewComment,
    submitArticleFeedback,
    resolveFeedbackItem,
    getStaleAlerts,
    snoozeStaleAlert,
    resolveStaleAlert,
    triggerStaleScan,
    shareArticleLink,
    shareArticleEmail
};
