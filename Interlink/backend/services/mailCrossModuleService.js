const db = require("../config/db.js");
const { getUserAclContext, buildAclSqlFilter, extractContentMetadata, generateShareToken } = require("../models/knowledgeBaseModel.js");
const { ensureCompanyTicketDefaults } = require("../models/ticketModel.js");
const { evaluateTicketRouting } = require("./ticketRoutingService.js");
const { resolveSlaPolicy, computeSlaDeadlines } = require("./ticketSlaService.js");
const { logMailActivity } = require("../models/mailModel.js");

const STOPWORDS = new Set([
    "the", "and", "for", "with", "that", "this", "from", "have", "are", "was", "were",
    "will", "would", "could", "should", "about", "what", "when", "where", "which", "who",
    "how", "can", "you", "your", "our", "they", "them", "please", "thanks", "hello", "hey",
    "need", "help", "into", "just", "more", "some", "also", "been", "being", "fwd", "re"
]);

function extractSearchKeywords(subject = "", bodyText = "") {
    const raw = `${subject} ${String(bodyText || "").slice(0, 400)}`;
    const tokens = raw
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
    return [...new Set(tokens)].slice(0, 6);
}

/**
 * Suggest relevant Knowledge Base articles for an email (respecting KB ACLs).
 */
async function suggestKbArticlesForEmail({ user, subject = "", bodyText = "" }) {
    const keywords = extractSearchKeywords(subject, bodyText);
    if (keywords.length === 0) return [];

    const kbCtx = await getUserAclContext(user);
    const acl = buildAclSqlFilter(kbCtx, "a", { includeUnpublishedForAuthor: false });

    const likeClauses = keywords.map(() => "(a.title LIKE ? OR a.summary LIKE ? OR a.content_text LIKE ?)").join(" OR ");
    const likeParams = [];
    for (const kw of keywords) {
        const t = `%${kw}%`;
        likeParams.push(t, t, t);
    }

    const [rows] = await db.execute(
        `SELECT a.id, a.slug, a.title, a.summary, a.updated_at, c.name AS category_name
         FROM kb_articles a
         LEFT JOIN kb_categories c ON a.category_id = c.id
         WHERE a.organization_id = ? AND a.company_id = ?
           AND a.status = 'published'
           AND a.deleted_at IS NULL
           AND (${likeClauses})
           AND ${acl.sql}
         ORDER BY a.is_pinned DESC, a.updated_at DESC
         LIMIT 5`,
        [kbCtx.organizationId, kbCtx.companyId, ...likeParams, ...acl.params]
    );

    return rows.map((row) => {
        const hay = `${row.title || ""} ${row.summary || ""}`.toLowerCase();
        const hits = keywords.filter((kw) => hay.includes(kw)).length;
        return {
            ...row,
            score: Math.min(99, Math.round((hits / keywords.length) * 100) || 40)
        };
    });
}

/**
 * User-confirmed creation of a Task from an email.
 */
async function confirmCreateTaskFromEmail({ user, connection, externalMessageId, payload }) {
    const tenantId = user.organization_id || user.tenant_id || 1;
    const companyId = user.company_id || 1;
    const title = String(payload.title || "").trim();
    if (!title) throw new Error("Task title is required.");

    const [countRow] = await db.execute("SELECT COUNT(*) AS total FROM tasks");
    const taskCode = `TSK-${1000 + Number(countRow[0]?.total || 0) + 1}`;

    const [res] = await db.execute(
        `INSERT INTO tasks (
            tenant_id, company_id, task_code, title, description, status, priority, owner_id, project_id, due_date
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            tenantId,
            companyId,
            taskCode,
            title.slice(0, 255),
            payload.description || "",
            payload.status || "todo",
            payload.priority || "medium",
            user.id,
            payload.project_id ? Number(payload.project_id) : null,
            payload.due_date || null
        ]
    );
    const taskId = res.insertId;

    const assignees = Array.isArray(payload.assignees) && payload.assignees.length > 0 ? payload.assignees : [user.id];
    for (const uid of assignees) {
        await db.execute("INSERT IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)", [taskId, Number(uid)]);
    }

    await db.execute(
        `INSERT INTO mail_action_links
         (organization_id, company_id, connection_id, external_message_id, message_subject, action_type, target_entity_id, confirmed_by)
         VALUES (?, ?, ?, ?, ?, 'CREATE_TASK', ?, ?)`,
        [tenantId, companyId, connection.id, externalMessageId, title.slice(0, 500), taskId, user.id]
    );

    await logMailActivity({
        organizationId: tenantId,
        companyId,
        connectionId: connection.id,
        actorUserId: user.id,
        eventCategory: "CROSS_MODULE_ACTION",
        severity: "INFO",
        eventCode: "EMAIL_TO_TASK_CONFIRMED",
        summary: `User confirmed Task ${taskCode} creation from email "${title.slice(0, 80)}".`,
        metadata: { taskId, taskCode, externalMessageId }
    });

    return { id: taskId, task_code: taskCode, title };
}

/**
 * User-confirmed creation of a Support Ticket from an email.
 */
async function confirmCreateTicketFromEmail({ user, connection, externalMessageId, payload }) {
    const tenantId = user.organization_id || user.tenant_id || 1;
    const companyId = user.company_id || 1;
    const subject = String(payload.subject || "").trim();
    if (!subject) throw new Error("Ticket subject is required.");

    await ensureCompanyTicketDefaults(tenantId, companyId);

    const priority = payload.priority || "medium";
    const categoryId = payload.category_id ? Number(payload.category_id) : null;
    const routing = await evaluateTicketRouting({
        tenantId,
        companyId,
        categoryId,
        priority,
        subject,
        description: payload.description || "",
        explicitQueueId: payload.queue_id ? Number(payload.queue_id) : null,
        explicitAssigneeId: payload.assignee_id ? Number(payload.assignee_id) : null
    });
    const slaPolicy = await resolveSlaPolicy({
        tenantId,
        companyId,
        categoryId,
        priority: routing.priority,
        explicitPolicyId: routing.slaPolicyId
    });
    const slaDeadlines = computeSlaDeadlines(slaPolicy, new Date());

    const [maxRow] = await db.execute("SELECT COUNT(*) AS total FROM tickets WHERE tenant_id = ?", [tenantId]);
    const ticketCode = `TKT-${1000 + Number(maxRow[0]?.total || 0) + 1}`;

    const [ins] = await db.execute(
        `INSERT INTO tickets (
            tenant_id, company_id, ticket_code, subject, description,
            category_id, queue_id, requester_id, assignee_id, assigned_team_id,
            status, priority, source, sla_policy_id, first_response_due_at, resolution_due_at, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, 'email', ?, ?, ?, ?)`,
        [
            tenantId,
            companyId,
            ticketCode,
            subject.slice(0, 255),
            payload.description || "",
            categoryId,
            routing.queueId || null,
            user.id,
            routing.assigneeId || null,
            routing.assignedTeamId || null,
            routing.priority,
            slaDeadlines.sla_policy_id,
            slaDeadlines.first_response_due_at,
            slaDeadlines.resolution_due_at,
            user.id
        ]
    );
    const ticketId = ins.insertId;

    await db.execute(
        `INSERT INTO mail_action_links
         (organization_id, company_id, connection_id, external_message_id, message_subject, action_type, target_entity_id, confirmed_by)
         VALUES (?, ?, ?, ?, ?, 'CREATE_TICKET', ?, ?)`,
        [tenantId, companyId, connection.id, externalMessageId, subject.slice(0, 500), ticketId, user.id]
    );

    await logMailActivity({
        organizationId: tenantId,
        companyId,
        connectionId: connection.id,
        actorUserId: user.id,
        eventCategory: "CROSS_MODULE_ACTION",
        severity: "INFO",
        eventCode: "EMAIL_TO_TICKET_CONFIRMED",
        summary: `User confirmed Ticket ${ticketCode} creation from email "${subject.slice(0, 80)}".`,
        metadata: { ticketId, ticketCode, externalMessageId }
    });

    return { id: ticketId, ticket_code: ticketCode, subject };
}

/**
 * User-confirmed creation of a Knowledge Base draft article from an email.
 */
async function confirmCreateKbDraftFromEmail({ user, connection, externalMessageId, payload }) {
    const tenantId = user.organization_id || user.tenant_id || 1;
    const companyId = user.company_id || 1;
    const title = String(payload.title || "").trim();
    if (!title) throw new Error("Article title is required.");

    const extracted = extractContentMetadata(payload.content_html || payload.description || "", []);
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "email-kb"}-${Date.now().toString(36)}`;
    const shareToken = generateShareToken();
    const nextReviewDate = new Date(Date.now() + 90 * 86400000);

    const [ins] = await db.execute(
        `INSERT INTO kb_articles
         (organization_id, company_id, slug, title, summary, article_type, category_id,
          owner_id, created_by, updated_by, content_html, content_text, toc_json,
          tags, labels, priority, status, current_version, visibility, share_token, review_interval_days, next_review_date)
         VALUES (?, ?, ?, ?, ?, 'article', ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 'medium', 'draft', 1, 'company', ?, 90, ?)`,
        [
            tenantId,
            companyId,
            slug,
            title.slice(0, 255),
            payload.summary || null,
            payload.category_id ? Number(payload.category_id) : null,
            user.id,
            user.id,
            user.id,
            extracted.contentHtml,
            extracted.contentText,
            JSON.stringify(extracted.toc),
            shareToken,
            nextReviewDate
        ]
    );
    const articleId = ins.insertId;

    await db.execute(
        `INSERT INTO mail_action_links
         (organization_id, company_id, connection_id, external_message_id, message_subject, action_type, target_entity_id, confirmed_by)
         VALUES (?, ?, ?, ?, ?, 'CREATE_KB_DRAFT', ?, ?)`,
        [tenantId, companyId, connection.id, externalMessageId, title.slice(0, 500), articleId, user.id]
    );

    await logMailActivity({
        organizationId: tenantId,
        companyId,
        connectionId: connection.id,
        actorUserId: user.id,
        eventCategory: "CROSS_MODULE_ACTION",
        severity: "INFO",
        eventCode: "EMAIL_TO_KB_DRAFT_CONFIRMED",
        summary: `User confirmed Knowledge Base draft "${title.slice(0, 80)}" from email.`,
        metadata: { articleId, slug, externalMessageId }
    });

    return { id: articleId, slug, title, status: "draft" };
}

module.exports = {
    suggestKbArticlesForEmail,
    confirmCreateTaskFromEmail,
    confirmCreateTicketFromEmail,
    confirmCreateKbDraftFromEmail
};
