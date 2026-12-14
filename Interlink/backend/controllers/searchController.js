const db = require("../config/db.js");
const { getUserAclContext, buildAclSqlFilter } = require("../models/knowledgeBaseModel.js");
const { searchChatMessages } = require("../models/chatModel.js");
const { getEnabledModulesForOrg } = require("../services/moduleService.js");

/**
 * Universal Global Search across all records:
 * - Projects
 * - Tasks
 * - Users
 * - Documents
 * - User Types
 * - Audit Logs
 */
exports.searchAllRecords = async (req, res) => {
    try {
        const query = (req.query.q || req.query.query || "").trim();
        if (!query) {
            return res.status(200).json({
                success: true,
                query: "",
                total: 0,
                results: {
                    projects: [],
                    tasks: [],
                    tickets: [],
                    expense_claims: [],
                    notes: [],
                    kb_articles: [],
                    users: [],
                    documents: [],
                    user_types: [],
                    audit_logs: [],
                    chat_messages: []
                }
            });
        }

        const term = `%${query}%`;
        const userId = req.user?.id || 0;
        const userTypeId = req.user?.user_type_id || -1;
        const userRole = (req.user?.role || "").toLowerCase();
        const isPrivileged = userRole === "admin" || userRole === "super_admin" || userRole === "super admin" || userRole === "developer";
        const kbCtx = await getUserAclContext(req.user);
        const kbAcl = buildAclSqlFilter(kbCtx, "a", { includeUnpublishedForAuthor: false });

        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const enabledModules = await getEnabledModulesForOrg(tenantId);
        const hasMod = (k) => enabledModules.includes(k);
        const emptyRes = Promise.resolve([[]]);

        // Run queries in parallel across enabled entity tables only
        const [
            projectsRes,
            tasksRes,
            ticketsRes,
            expensesRes,
            notesRes,
            kbRes,
            usersRes,
            documentsRes,
            userTypesRes,
            auditLogsRes,
            chatMsgsRes
        ] = await Promise.allSettled([
            // 1. Projects
            hasMod("projects") ? db.execute(
                `SELECT p.id, p.name AS title, p.code AS subtitle, p.description, p.status, p.priority, 'project' AS entity_type
                 FROM projects p
                 WHERE p.deleted_at IS NULL
                   AND p.tenant_id = ? AND COALESCE(p.company_id, 1) = ?
                   AND (
                       ? = 1
                       OR p.owner_id = ?
                       OR p.sponsor_id = ?
                       OR p.id IN (SELECT project_id FROM project_members WHERE user_id = ?)
                       OR p.parent_project_id IN (
                           SELECT project_id FROM project_members WHERE user_id = ?
                           UNION
                           SELECT id FROM projects WHERE owner_id = ? OR sponsor_id = ?
                       )
                   )
                   AND (p.name LIKE ? OR p.code LIKE ? OR p.description LIKE ?)
                 ORDER BY p.created_at DESC
                 LIMIT 8`,
                [
                    tenantId, companyId,
                    isPrivileged ? 1 : 0,
                    userId, userId, userId, userId, userId, userId,
                    term, term, term
                ]
            ) : emptyRes,
            // 2. Tasks
            hasMod("tasks") ? db.execute(
                `SELECT t.id, t.title, t.task_code AS subtitle, t.description, t.status, t.priority, t.project_id, 'task' AS entity_type
                 FROM tasks t
                 LEFT JOIN projects p ON t.project_id = p.id
                 WHERE t.deleted_at IS NULL
                   AND t.tenant_id = ? AND t.company_id = ?
                   AND (t.project_id IS NULL OR p.deleted_at IS NULL)
                   AND (? = 1 OR t.owner_id = ?
                        OR t.id IN (SELECT task_id FROM task_assignees WHERE user_id = ?)
                        OR t.id IN (SELECT task_id FROM task_watchers WHERE user_id = ?))
                   AND (t.title LIKE ? OR t.task_code LIKE ? OR t.description LIKE ?)
                 LIMIT 8`,
                [tenantId, companyId, isPrivileged ? 1 : 0, userId, userId, userId, term, term, term]
            ) : emptyRes,
            // 2b. Support Tickets
            hasMod("tickets") ? db.execute(
                `SELECT id, subject AS title, CONCAT(ticket_code, ' • ', UPPER(status)) AS subtitle,
                        description, status, priority, 'ticket' AS entity_type
                 FROM tickets
                 WHERE deleted_at IS NULL
                   AND tenant_id = ? AND company_id = ?
                   AND (requester_id = ? OR assignee_id = ? OR ? = 1)
                   AND (ticket_code LIKE ? OR subject LIKE ? OR description LIKE ?)
                 ORDER BY updated_at DESC
                 LIMIT 8`,
                [tenantId, companyId, userId, userId, isPrivileged ? 1 : 0, term, term, term]
            ) : emptyRes,
            // 2c. Expense Claims
            hasMod("expenses") ? db.execute(
                `SELECT ec.id, ec.title, CONCAT(ec.claim_code, ' • ', ec.base_currency, ' ', FORMAT(ec.total_base_amount, 2)) AS subtitle,
                        ec.status, 'expense_claim' AS entity_type
                 FROM expense_claims ec
                 WHERE ec.deleted_at IS NULL
                   AND ec.organization_id = ? AND ec.company_id = ?
                   AND (ec.user_id = ? OR ? = 1)
                   AND (ec.claim_code LIKE ? OR ec.title LIKE ? OR ec.payment_reference LIKE ?)
                 ORDER BY ec.updated_at DESC
                 LIMIT 8`,
                [tenantId, companyId, userId, isPrivileged ? 1 : 0, term, term, term]
            ) : emptyRes,
            // 3. Notes (Owned or Shared)
            hasMod("notes") ? db.execute(
                `SELECT 
                    n.id, 
                    n.title, 
                    CONCAT(COALESCE(n.priority, 'medium'), ' priority • v', n.version) AS subtitle, 
                    n.content AS description, 
                    n.priority, 
                    n.color, 
                    'note' AS entity_type
                 FROM notes n
                 LEFT JOIN note_shares ns ON n.id = ns.note_id AND (ns.user_id = ? OR (ns.user_type_id IS NOT NULL AND ns.user_type_id = ?))
                 WHERE n.deleted_at IS NULL
                   AND (n.owner_id = ? OR ns.id IS NOT NULL OR ? = 1)
                   AND (n.title LIKE ? OR n.content LIKE ?)
                 GROUP BY n.id
                 ORDER BY n.is_pinned DESC, n.updated_at DESC
                 LIMIT 8`,
                [userId, userTypeId, userId, isPrivileged ? 1 : 0, term, term]
            ) : emptyRes,
            // 3b. Knowledge Base Articles (Permission-Aware)
            hasMod("knowledge_base") ? db.execute(
                `SELECT
                    a.id,
                    a.title,
                    CONCAT(COALESCE(c.name, 'Knowledge Base'), ' • ', UPPER(a.article_type)) AS subtitle,
                    a.summary AS description,
                    a.priority,
                    a.article_type,
                    'kb_article' AS entity_type
                 FROM kb_articles a
                 LEFT JOIN kb_categories c ON c.id = a.category_id
                 WHERE ${kbAcl.sql}
                   AND a.status = 'published'
                   AND (a.title LIKE ? OR a.summary LIKE ? OR a.content_text LIKE ?)
                 ORDER BY a.is_pinned DESC, a.helpful_count DESC
                 LIMIT 8`,
                [...kbAcl.params, term, term, term]
            ) : emptyRes,
            // 4. Users
            db.execute(
                `SELECT id, name AS title, CONCAT(COALESCE(role, 'Member'), ' • ', email) AS subtitle, email, role, 'user' AS entity_type
                 FROM users
                 WHERE organization_id = ? AND (name LIKE ? OR username LIKE ? OR email LIKE ? OR mob_no LIKE ?)
                 LIMIT 8`,
                [tenantId, term, term, term, term]
            ),
            // 5. Enterprise Documents (EDMS) & Project Documents
            hasMod("documents") ? db.execute(
                `SELECT d.id, d.title,
                        CONCAT(d.doc_code, ' • ', UPPER(d.classification_key)) AS subtitle,
                        d.project_id, 'edms' AS source, 'document' AS entity_type
                 FROM documents d
                 JOIN doc_spaces s ON s.id = d.space_id
                 WHERE d.deleted_at IS NULL
                   AND d.organization_id = ? AND d.company_id = ?
                   AND (
                       ? = 1 OR d.owner_id = ?
                       OR (s.space_type = 'personal' AND s.owner_user_id = ?)
                       OR (s.space_type = 'department' AND (
                           EXISTS (SELECT 1 FROM user_departments ud WHERE ud.department_id = s.department_id AND ud.user_id = ?)
                           OR EXISTS (SELECT 1 FROM users u2 WHERE u2.id = ? AND u2.department_id = s.department_id)
                       ))
                       OR (s.space_type = 'team' AND (
                           EXISTS (SELECT 1 FROM doc_team_members tm WHERE tm.team_id = s.team_id AND tm.user_id = ?)
                           OR EXISTS (SELECT 1 FROM doc_teams dt WHERE dt.id = s.team_id AND dt.lead_user_id = ?)
                       ))
                       OR (s.space_type = 'project' AND (
                           EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = s.project_id AND pm.user_id = ?)
                           OR EXISTS (SELECT 1 FROM projects p2 WHERE p2.id = s.project_id AND p2.owner_id = ?)
                       ))
                       OR EXISTS (
                           SELECT 1 FROM document_permissions dp
                           WHERE dp.organization_id = d.organization_id AND dp.company_id = d.company_id
                             AND dp.resource_type = 'document' AND dp.resource_id = d.id
                             AND dp.revoked_at IS NULL AND (dp.expires_at IS NULL OR dp.expires_at > NOW())
                             AND dp.can_view = 1 AND dp.principal_type = 'user' AND dp.principal_id = ?
                       )
                   )
                   AND (d.title LIKE ? OR d.doc_code LIKE ? OR d.description LIKE ?)
                 ORDER BY d.updated_at DESC
                 LIMIT 8`,
                [tenantId, companyId, isPrivileged ? 1 : 0, userId, userId, userId, userId, userId, userId, userId, userId, userId, term, term, term]
            ) : emptyRes,
            // 6. User Types (Roles)
            db.execute(
                `SELECT id, type_name AS title, COALESCE(description, 'Role Permission Master') AS subtitle, 'user_type' AS entity_type
                 FROM user_types
                 WHERE type_name LIKE ? OR description LIKE ?
                 LIMIT 8`,
                [term, term]
            ),
            // 7. Audit Logs
            db.execute(
                `SELECT id, action AS title, CONCAT(master_name, ' • ', user_name) AS subtitle, master_name, user_name, created_at, 'audit_log' AS entity_type
                 FROM audit_logs
                 WHERE action LIKE ? OR master_name LIKE ? OR user_name LIKE ?
                 ORDER BY created_at DESC
                 LIMIT 8`,
                [term, term, term]
            ),
            // 8. Chat Messages (scoped to authorized conversations, removal cutoffs, & retention)
            (hasMod("chat") && req.user?.id)
                ? searchChatMessages(req.user.id, req.user.company_id || 1, query, 8)
                : Promise.resolve([])
        ]);

        const searchBuckets = [
            ["projects", projectsRes],
            ["tasks", tasksRes],
            ["tickets", ticketsRes],
            ["expense_claims", expensesRes],
            ["notes", notesRes],
            ["kb_articles", kbRes],
            ["users", usersRes],
            ["documents", documentsRes],
            ["user_types", userTypesRes],
            ["audit_logs", auditLogsRes],
            ["chat_messages", chatMsgsRes]
        ];
        for (const [label, result] of searchBuckets) {
            if (result.status === "rejected") {
                console.error(`Global search query failed (${label}):`, result.reason?.message || result.reason);
            }
        }

        const projects = projectsRes.status === "fulfilled" && projectsRes.value[0] ? projectsRes.value[0] : [];
        const tasks = tasksRes.status === "fulfilled" && tasksRes.value[0] ? tasksRes.value[0] : [];
        const tickets = ticketsRes.status === "fulfilled" && ticketsRes.value[0] ? ticketsRes.value[0] : [];
        const expense_claims = expensesRes.status === "fulfilled" && expensesRes.value[0] ? expensesRes.value[0] : [];
        const notes = notesRes.status === "fulfilled" && notesRes.value[0] ? notesRes.value[0] : [];
        const kb_articles = kbRes.status === "fulfilled" && kbRes.value[0] ? kbRes.value[0] : [];
        const users = usersRes.status === "fulfilled" && usersRes.value[0] ? usersRes.value[0] : [];
        const documents = documentsRes.status === "fulfilled" && documentsRes.value[0] ? documentsRes.value[0] : [];
        const userTypes = userTypesRes.status === "fulfilled" && userTypesRes.value[0] ? userTypesRes.value[0] : [];
        const auditLogs = auditLogsRes.status === "fulfilled" && auditLogsRes.value[0] ? auditLogsRes.value[0] : [];
        const rawChatMsgs = chatMsgsRes.status === "fulfilled" && Array.isArray(chatMsgsRes.value) ? chatMsgsRes.value : [];
        const chat_messages = rawChatMsgs.map((m) => ({
            id: m.id,
            conversation_id: m.conversation_id,
            title: m.announcement_title || m.message_text || m.file_name || "Chat Message",
            subtitle: `${m.sender_name} • ${m.conversation_title || m.other_user_name || (m.conversation_type === "DIRECT" ? "Direct Message" : "Channel")}`,
            created_at: m.created_at,
            entity_type: "chat_message"
        }));

        const total = projects.length + tasks.length + tickets.length + expense_claims.length + notes.length + kb_articles.length + users.length + documents.length + userTypes.length + auditLogs.length + chat_messages.length;

        return res.status(200).json({
            success: true,
            query,
            total,
            results: {
                projects,
                tasks,
                tickets,
                expense_claims,
                notes,
                kb_articles,
                users,
                documents,
                user_types: userTypes,
                audit_logs: auditLogs,
                chat_messages
            }
        });
    } catch (error) {
        console.error("Global search error:", error);
        return res.status(500).json({ success: false, message: "Search failed", error: error.message });
    }
};
