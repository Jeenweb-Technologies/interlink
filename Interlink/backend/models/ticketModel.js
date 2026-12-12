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
            console.error(`[Ticket Model] ensureColumn ${tableName}.${columnName} warning:`, err.message);
        }
    }
};

const safeJsonParse = (val, fallback = null) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== "string") return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

const slugify = (text = "") => {
    const clean = String(text)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-")
        .slice(0, 80);
    return clean || `item-${Date.now()}`;
};

/**
 * Resolve eligible active support agents/admins for seeding empty auto-assign queues.
 */
const getDefaultQueueAgents = async (tenantId = 1, companyId = 1) => {
    const [companyAgents] = await db.execute(
        `SELECT DISTINCT u.id, u.role
         FROM users u
         LEFT JOIN user_companies uc ON uc.user_id = u.id AND uc.company_id = ?
         LEFT JOIN user_type_permissions utp ON utp.user_type_id = u.user_type_id AND utp.master_name = 'tickets'
         WHERE u.active = 1
           AND u.organization_id = ?
           AND (u.company_id = ? OR uc.company_id IS NOT NULL)
           AND (
               LOWER(u.role) IN ('admin', 'super admin', 'super_admin', 'developer')
               OR utp.can_update = 1
           )
         ORDER BY FIELD(LOWER(u.role), 'admin', 'super admin', 'super_admin', 'developer', 'user'), u.id ASC
         LIMIT 10`,
        [companyId, tenantId, companyId]
    );
    if (companyAgents.length > 0) return companyAgents;

    const [companyUsers] = await db.execute(
        `SELECT DISTINCT u.id, u.role
         FROM users u
         LEFT JOIN user_companies uc ON uc.user_id = u.id AND uc.company_id = ?
         WHERE u.active = 1
           AND u.organization_id = ?
           AND (u.company_id = ? OR uc.company_id IS NOT NULL)
         ORDER BY u.id ASC
         LIMIT 5`,
        [companyId, tenantId, companyId]
    );
    if (companyUsers.length > 0) return companyUsers;

    const [orgUsers] = await db.execute(
        `SELECT id, role FROM users
         WHERE active = 1 AND organization_id = ?
         ORDER BY FIELD(LOWER(role), 'admin', 'super admin', 'super_admin', 'developer', 'user'), id ASC
         LIMIT 5`,
        [tenantId]
    );
    return orgUsers;
};

/**
 * Ensure baseline categories, queues, and SLA policies exist for a given company
 */
const ensureCompanyTicketDefaults = async (tenantId = 1, companyId = 1) => {
    try {
        // 1. SLA Policies
        const [existingSla] = await db.execute(
            "SELECT id FROM ticket_sla_policies WHERE tenant_id = ? AND company_id = ? LIMIT 1",
            [tenantId, companyId]
        );
        let defaultSlaId = existingSla.length ? existingSla[0].id : null;

        if (existingSla.length === 0) {
            const defaultPolicies = [
                {
                    name: "Urgent Incident SLA",
                    description: "Critical outage or security incident response target",
                    priority: "urgent",
                    first_response_minutes: 15,
                    resolution_minutes: 240,
                    warning_threshold_pct: 75,
                    auto_escalate_on_breach: 1,
                    escalate_to_role: "queue_lead",
                    is_default: 0
                },
                {
                    name: "High Priority SLA",
                    description: "High business-impact request",
                    priority: "high",
                    first_response_minutes: 60,
                    resolution_minutes: 480,
                    warning_threshold_pct: 80,
                    auto_escalate_on_breach: 1,
                    escalate_to_role: "queue_lead",
                    is_default: 0
                },
                {
                    name: "Standard Support SLA (Default)",
                    description: "Default SLA for medium priority internal tickets",
                    priority: "medium",
                    first_response_minutes: 240,
                    resolution_minutes: 1440,
                    warning_threshold_pct: 80,
                    auto_escalate_on_breach: 1,
                    escalate_to_role: "queue_lead",
                    is_default: 1
                },
                {
                    name: "Low Priority SLA",
                    description: "General inquiries and non-blocking requests",
                    priority: "low",
                    first_response_minutes: 480,
                    resolution_minutes: 2880,
                    warning_threshold_pct: 85,
                    auto_escalate_on_breach: 0,
                    escalate_to_role: "queue_lead",
                    is_default: 0
                }
            ];

            for (const p of defaultPolicies) {
                const [ins] = await db.execute(
                    `INSERT INTO ticket_sla_policies
                     (tenant_id, company_id, name, description, priority, first_response_minutes, resolution_minutes, warning_threshold_pct, auto_escalate_on_breach, escalate_to_role, is_default, is_active)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
                    [
                        tenantId,
                        companyId,
                        p.name,
                        p.description,
                        p.priority,
                        p.first_response_minutes,
                        p.resolution_minutes,
                        p.warning_threshold_pct,
                        p.auto_escalate_on_breach,
                        p.escalate_to_role,
                        p.is_default
                    ]
                );
                if (p.is_default) defaultSlaId = ins.insertId;
            }
        }

        // 2. Default Queues
        const [existingQueues] = await db.execute(
            "SELECT id, slug FROM ticket_queues WHERE tenant_id = ? AND company_id = ?",
            [tenantId, companyId]
        );
        const queueMap = new Map(existingQueues.map((q) => [q.slug, q.id]));

        if (existingQueues.length === 0) {
            const defaultQueues = [
                { name: "General Service Desk", slug: "general-service-desk", description: "Default triage queue for internal support requests", strategy: "round_robin", is_default: 1 },
                { name: "IT & Infrastructure", slug: "it-infrastructure", description: "Hardware, software, network, and access issues", strategy: "round_robin", is_default: 0 },
                { name: "People & HR Support", slug: "people-hr-support", description: "HR queries, onboarding, attendance, and benefits", strategy: "least_loaded", is_default: 0 },
                { name: "Facilities & Workplace", slug: "facilities-workplace", description: "Office equipment, seating, maintenance, and badges", strategy: "manual", is_default: 0 }
            ];

            for (const q of defaultQueues) {
                const [ins] = await db.execute(
                    `INSERT INTO ticket_queues
                     (tenant_id, company_id, name, slug, description, assignment_strategy, is_default, is_active)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
                    [tenantId, companyId, q.name, q.slug, q.description, q.strategy, q.is_default]
                );
                queueMap.set(q.slug, ins.insertId);
            }
        }

        // 2b. Ensure unconfigured auto-assign queues (e.g. seeded defaults) have at least one available agent
        const [emptyAutoQueues] = await db.execute(
            `SELECT q.id, q.slug
             FROM ticket_queues q
             LEFT JOIN ticket_queue_members tqm ON tqm.queue_id = q.id
             WHERE q.tenant_id = ? AND q.company_id = ?
               AND q.is_active = 1
               AND q.assignment_strategy IN ('round_robin', 'least_loaded')
               AND (q.slug IN ('general-service-desk', 'it-infrastructure', 'people-hr-support') OR q.updated_at = q.created_at)
             GROUP BY q.id, q.slug
             HAVING COUNT(tqm.id) = 0`,
            [tenantId, companyId]
        );
        if (emptyAutoQueues.length > 0) {
            const defaultAgents = await getDefaultQueueAgents(tenantId, companyId);
            for (const q of emptyAutoQueues) {
                for (let idx = 0; idx < defaultAgents.length; idx++) {
                    const ag = defaultAgents[idx];
                    await db.execute(
                        `INSERT IGNORE INTO ticket_queue_members (queue_id, user_id, member_role, is_available)
                         VALUES (?, ?, ?, 1)`,
                        [q.id, ag.id, idx === 0 ? "lead" : "agent"]
                    );
                }
            }
        }

        // 3. Default Categories
        const [existingCats] = await db.execute(
            "SELECT id FROM ticket_categories WHERE tenant_id = ? AND company_id = ? LIMIT 1",
            [tenantId, companyId]
        );
        if (existingCats.length === 0) {
            const defaultCategories = [
                {
                    name: "IT Support",
                    slug: "it-support",
                    description: "Software, hardware, VPN, email, and workstation issues",
                    icon: "fa-laptop-code",
                    color: "#2878C7",
                    default_priority: "medium",
                    queue_slug: "it-infrastructure"
                },
                {
                    name: "Access & Security",
                    slug: "access-security",
                    description: "Account permissions, MFA resets, and security incidents",
                    icon: "fa-shield-halved",
                    color: "#7C3AED",
                    default_priority: "high",
                    queue_slug: "it-infrastructure"
                },
                {
                    name: "HR Query",
                    slug: "hr-query",
                    description: "Leave policies, payroll inquiries, onboarding, and records",
                    icon: "fa-users",
                    color: "#10B981",
                    default_priority: "medium",
                    queue_slug: "people-hr-support"
                },
                {
                    name: "Facilities",
                    slug: "facilities",
                    description: "Workspace maintenance, meeting rooms, and building access",
                    icon: "fa-building",
                    color: "#F59E0B",
                    default_priority: "low",
                    queue_slug: "facilities-workplace"
                },
                {
                    name: "Finance & Billing Inquiry",
                    slug: "finance-inquiry",
                    description: "Reimbursement status, invoice questions, and tax documents",
                    icon: "fa-file-invoice-dollar",
                    color: "#17365D",
                    default_priority: "medium",
                    queue_slug: "general-service-desk"
                }
            ];

            for (let i = 0; i < defaultCategories.length; i++) {
                const c = defaultCategories[i];
                const qId = queueMap.get(c.queue_slug) || queueMap.get("general-service-desk") || null;
                await db.execute(
                    `INSERT INTO ticket_categories
                     (tenant_id, company_id, name, slug, description, icon, color, default_priority, default_queue_id, default_sla_policy_id, sort_order, is_active)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
                    [tenantId, companyId, c.name, c.slug, c.description, c.icon, c.color, c.default_priority, qId, defaultSlaId, i + 1]
                );
            }
        }
    } catch (err) {
        console.warn("[Ticket Model] ensureCompanyTicketDefaults warning:", err.message);
    }
};

/**
 * Initialize all Internal Ticket Management tables
 */
const initTicketTables = async () => {
    // 1. Queues
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_queues (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(120) NOT NULL,
            slug VARCHAR(140) NOT NULL,
            description TEXT NULL,
            department_id INT NULL,
            assignment_strategy ENUM('manual', 'round_robin', 'least_loaded') NOT NULL DEFAULT 'round_robin',
            default_assignee_id INT NULL,
            escalation_user_id INT NULL,
            is_default BOOLEAN DEFAULT FALSE,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ticket_queue_slug (company_id, slug),
            INDEX idx_tq_company (tenant_id, company_id, is_active),
            FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
            FOREIGN KEY (default_assignee_id) REFERENCES users(id) ON DELETE SET NULL,
            FOREIGN KEY (escalation_user_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Queue Members
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_queue_members (
            id INT AUTO_INCREMENT PRIMARY KEY,
            queue_id INT NOT NULL,
            user_id INT NOT NULL,
            member_role ENUM('agent', 'lead') NOT NULL DEFAULT 'agent',
            is_available BOOLEAN DEFAULT TRUE,
            last_assigned_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_tqm_queue_user (queue_id, user_id),
            INDEX idx_tqm_user (user_id),
            FOREIGN KEY (queue_id) REFERENCES ticket_queues(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. SLA Policies
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_sla_policies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            description TEXT NULL,
            priority ENUM('all', 'low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'all',
            category_id INT NULL,
            first_response_minutes INT NOT NULL DEFAULT 240,
            resolution_minutes INT NOT NULL DEFAULT 1440,
            warning_threshold_pct INT NOT NULL DEFAULT 80,
            business_hours_only BOOLEAN DEFAULT FALSE,
            business_hours_json JSON NULL,
            auto_escalate_on_breach BOOLEAN DEFAULT TRUE,
            escalate_to_role ENUM('queue_lead', 'department_head', 'specific_user', 'admin') DEFAULT 'queue_lead',
            escalate_to_user_id INT NULL,
            is_default BOOLEAN DEFAULT FALSE,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tsp_company (tenant_id, company_id, is_active),
            FOREIGN KEY (escalate_to_user_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Categories
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_categories (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(120) NOT NULL,
            slug VARCHAR(140) NOT NULL,
            description TEXT NULL,
            icon VARCHAR(80) DEFAULT 'fa-ticket',
            color VARCHAR(32) DEFAULT '#2878C7',
            default_priority ENUM('low', 'medium', 'high', 'urgent') DEFAULT 'medium',
            default_queue_id INT NULL,
            default_sla_policy_id INT NULL,
            sort_order INT DEFAULT 0,
            is_active BOOLEAN DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ticket_cat_slug (company_id, slug),
            INDEX idx_tc_company (tenant_id, company_id, is_active),
            FOREIGN KEY (default_queue_id) REFERENCES ticket_queues(id) ON DELETE SET NULL,
            FOREIGN KEY (default_sla_policy_id) REFERENCES ticket_sla_policies(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Assignment Rules
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_assignment_rules (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            name VARCHAR(150) NOT NULL,
            description TEXT NULL,
            priority_order INT NOT NULL DEFAULT 100,
            conditions_json JSON NOT NULL,
            actions_json JSON NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tar_order (tenant_id, company_id, is_active, priority_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Core Tickets Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS tickets (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            ticket_code VARCHAR(32) NOT NULL,
            subject VARCHAR(255) NOT NULL,
            description LONGTEXT NULL,
            category_id INT NULL,
            queue_id INT NULL,
            requester_id INT NOT NULL,
            assignee_id INT NULL,
            assigned_team_id INT NULL,
            project_id INT NULL,
            status ENUM('open', 'in_progress', 'pending_requester', 'escalated', 'resolved', 'closed', 'merged') NOT NULL DEFAULT 'open',
            priority ENUM('low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'medium',
            source ENUM('portal', 'chat', 'email', 'task') NOT NULL DEFAULT 'portal',
            sla_policy_id INT NULL,
            first_response_due_at DATETIME NULL,
            first_response_at DATETIME NULL,
            first_response_breached BOOLEAN DEFAULT FALSE,
            resolution_due_at DATETIME NULL,
            resolved_at DATETIME NULL,
            closed_at DATETIME NULL,
            sla_paused_at DATETIME NULL,
            sla_paused_seconds INT NOT NULL DEFAULT 0,
            sla_warning_sent_at DATETIME NULL,
            resolution_breached BOOLEAN DEFAULT FALSE,
            escalation_level INT NOT NULL DEFAULT 0,
            escalated_at DATETIME NULL,
            escalated_to_id INT NULL,
            reopened_count INT NOT NULL DEFAULT 0,
            last_reopened_at DATETIME NULL,
            merged_into_ticket_id INT NULL,
            duplicate_of_ticket_id INT NULL,
            resolution_summary TEXT NULL,
            created_by INT NOT NULL,
            deleted_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_ticket_code (tenant_id, ticket_code),
            INDEX idx_tickets_scope_status (tenant_id, company_id, status, deleted_at),
            INDEX idx_tickets_queue (queue_id, status),
            INDEX idx_tickets_assignee (assignee_id, status),
            INDEX idx_tickets_requester (requester_id, status),
            INDEX idx_tickets_sla_due (resolution_due_at, resolution_breached),
            FOREIGN KEY (category_id) REFERENCES ticket_categories(id) ON DELETE SET NULL,
            FOREIGN KEY (queue_id) REFERENCES ticket_queues(id) ON DELETE SET NULL,
            FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE RESTRICT,
            FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
            FOREIGN KEY (assigned_team_id) REFERENCES departments(id) ON DELETE SET NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
            FOREIGN KEY (sla_policy_id) REFERENCES ticket_sla_policies(id) ON DELETE SET NULL,
            FOREIGN KEY (escalated_to_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Labels Map (reusing universal task_labels) & Watchers
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_labels_map (
            ticket_id INT NOT NULL,
            label_id INT NOT NULL,
            PRIMARY KEY (ticket_id, label_id),
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
            FOREIGN KEY (label_id) REFERENCES task_labels(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_watchers (
            ticket_id INT NOT NULL,
            user_id INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (ticket_id, user_id),
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Comments (Public Requester-Visible Replies & Internal Agent Notes)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_comments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            ticket_id INT NOT NULL,
            user_id INT NOT NULL,
            body LONGTEXT NOT NULL,
            visibility ENUM('public_reply', 'internal_note') NOT NULL DEFAULT 'public_reply',
            is_resolution BOOLEAN DEFAULT FALSE,
            parent_comment_id INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_tc_ticket (ticket_id, created_at),
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
            FOREIGN KEY (parent_comment_id) REFERENCES ticket_comments(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Attachments
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_attachments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            ticket_id INT NOT NULL,
            comment_id INT NULL,
            file_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(500) NOT NULL,
            file_size INT NOT NULL DEFAULT 0,
            mime_type VARCHAR(150) NOT NULL DEFAULT 'application/octet-stream',
            uploaded_by INT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_ta_ticket (ticket_id),
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
            FOREIGN KEY (comment_id) REFERENCES ticket_comments(id) ON DELETE SET NULL,
            FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Ticket <-> Knowledge Base Links & Pre-Creation Deflection Events
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_kb_links (
            id INT AUTO_INCREMENT PRIMARY KEY,
            ticket_id INT NOT NULL,
            article_id INT NOT NULL,
            link_type ENUM('suggested', 'resolution_cited', 'deflected') NOT NULL DEFAULT 'resolution_cited',
            is_helpful BOOLEAN NULL,
            linked_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_tkl_ticket_article (ticket_id, article_id, link_type),
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE,
            FOREIGN KEY (linked_by) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_kb_deflections (
            id INT AUTO_INCREMENT PRIMARY KEY,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            user_id INT NOT NULL,
            article_id INT NOT NULL,
            category_id INT NULL,
            search_query VARCHAR(255) NULL,
            outcome ENUM('viewed', 'deflected_resolved', 'proceeded_to_ticket') NOT NULL DEFAULT 'viewed',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tkd_company_date (tenant_id, company_id, created_at),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (article_id) REFERENCES kb_articles(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Ticket Audit Trail
    await db.execute(`
        CREATE TABLE IF NOT EXISTS ticket_audit_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            ticket_id INT NOT NULL,
            tenant_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            actor_id INT NULL,
            action VARCHAR(64) NOT NULL,
            old_value JSON NULL,
            new_value JSON NULL,
            description TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tal_ticket (ticket_id, created_at),
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
            FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Ensure tasks.ticket_id has an index for fast ticket-to-task lookups
    try {
        const [idxRows] = await db.execute(
            `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tasks' AND INDEX_NAME = 'idx_tasks_ticket_id'`
        );
        if (idxRows.length === 0) {
            await db.execute("CREATE INDEX idx_tasks_ticket_id ON tasks (ticket_id)");
        }
    } catch (_) {}

    // Seed defaults for default tenant/company and backfill existing companies' empty auto-assign queues
    await ensureCompanyTicketDefaults(1, 1);
    try {
        const [existingScopes] = await db.execute(
            `SELECT DISTINCT tenant_id, company_id FROM ticket_queues WHERE NOT (tenant_id = 1 AND company_id = 1)`
        );
        for (const scope of existingScopes) {
            await ensureCompanyTicketDefaults(scope.tenant_id, scope.company_id);
        }
    } catch (_) {}

    console.log("Internal Ticket Management tables initialized successfully.");
};

module.exports = {
    initTicketTables,
    ensureCompanyTicketDefaults,
    getDefaultQueueAgents,
    ensureColumn,
    safeJsonParse,
    slugify
};
