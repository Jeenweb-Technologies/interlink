const db = require("../config/db.js");
const path = require("path");
const fs = require("fs");
const uploadConfig = require("../config/uploadConfig.js");
const { persistUploadedFile, cleanupTempFile } = require("../middleware/uploadMiddleware.js");
const storageService = require("../services/storageService.js");
const { sendProjectEnrollmentEmail, sendProjectBroadcastEmail } = require("../services/emailService.js");
const { logRequestAudit } = require("../models/auditLogModel.js");

const computeProjectProgress = ({ totalTasks = 0, completedTasks = 0, fallbackProgress = 0 }) => {
    const total = Number(totalTasks) || 0;
    const completed = Number(completedTasks) || 0;
    if (total > 0) {
        return Math.min(Math.max(Math.round((completed / total) * 100), 0), 100);
    }
    return Math.min(Math.max(Math.round(Number(fallbackProgress) || 0), 0), 100);
};

// ─── 0. Project Metadata (Independent of Tasks Module) ─────────────────────────
exports.getProjectMetadata = async (req, res) => {
    try {
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;

        const [users] = await db.execute(
            `SELECT DISTINCT
                u.id, u.name, u.username, u.email, u.role, u.company_id, u.department_id,
                COALESCE(c.name, 'Default Company') AS company_name,
                COALESCE(dept.department_name, 'General') AS department_name
             FROM users u
             LEFT JOIN user_companies uc ON uc.user_id = u.id AND uc.company_id = ?
             LEFT JOIN companies c ON u.company_id = c.id
             LEFT JOIN departments dept ON u.department_id = dept.id
             WHERE u.organization_id = ?
               AND (u.company_id = ? OR uc.company_id IS NOT NULL)
               AND u.active = 1
               AND LOWER(COALESCE(u.role, 'user')) NOT IN ('developer', 'super_admin')
             ORDER BY u.name ASC`,
            [companyId, tenantId, companyId]
        );

        const [companies] = await db.execute(
            "SELECT id, name FROM companies WHERE organization_id = ? ORDER BY name ASC",
            [tenantId]
        );
        const [departments] = await db.execute(
            "SELECT id, department_name, company_id FROM departments WHERE company_id = ? AND status = 'ACTIVE' ORDER BY department_name ASC",
            [companyId]
        );

        return res.json({
            success: true,
            data: {
                users,
                companies,
                departments
            }
        });
    } catch (err) {
        console.error("Error fetching project metadata:", err);
        return res.status(500).json({ success: false, message: "Failed to load project metadata" });
    }
};

// ─── 1. Portfolio Metrics (PROJ-01) ──────────────────────────────────────────
exports.getPortfolioMetrics = async (req, res) => {
    try {
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id || 1;
        const userRole = (req.user?.role || "").toLowerCase();
        const isAdmin = userRole === "admin" || userRole === "super admin" || userRole === "super_admin" || userRole === "developer";

        let memberFilter = "";
        let memberParams = [];
        if (!isAdmin) {
            memberFilter = ` AND (
                p.owner_id = ? 
                OR p.sponsor_id = ? 
                OR p.id IN (SELECT project_id FROM project_members WHERE user_id = ?)
                OR p.parent_project_id IN (
                    SELECT project_id FROM project_members WHERE user_id = ?
                    UNION
                    SELECT id FROM projects WHERE owner_id = ? OR sponsor_id = ?
                )
            )`;
            memberParams = [userId, userId, userId, userId, userId, userId];
        }

        // Base project counts
        const [counts] = await db.execute(`
            SELECT 
                COUNT(*) as total_projects,
                SUM(CASE WHEN status IN ('active', 'planning') THEN 1 ELSE 0 END) as active_projects,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as in_progress_projects,
                SUM(CASE WHEN status = 'planning' THEN 1 ELSE 0 END) as planning_projects,
                SUM(CASE WHEN status = 'on_hold' THEN 1 ELSE 0 END) as on_hold_projects,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_projects,
                SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) as archived_projects,
                SUM(estimated_budget) as total_estimated_budget,
                SUM(approved_budget) as total_approved_budget,
                SUM(actual_cost) as total_actual_cost,
                COUNT(DISTINCT COALESCE(currency, 'INR')) as currency_count,
                MAX(COALESCE(currency, 'INR')) as single_currency
            FROM projects p
            WHERE p.tenant_id = ? AND COALESCE(p.company_id, 1) = ? AND p.deleted_at IS NULL
            ${memberFilter}
        `, [tenantId, companyId, ...memberParams]);

        // Health distribution (On Track, At Risk, Delayed) for live initiatives (active & planning)
        const [projects] = await db.execute(`
            SELECT p.id, p.end_date, p.progress_percentage, p.approved_budget, p.actual_cost,
                   (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL) as total_tasks,
                   (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done' AND t.deleted_at IS NULL) as completed_tasks,
                   (SELECT COUNT(*) FROM project_risks r WHERE r.project_id = p.id AND r.severity_score >= 12 AND r.status != 'closed') as high_risks_count,
                   (SELECT COUNT(*) FROM project_milestones m WHERE m.project_id = p.id AND COALESCE(m.status, 'pending') != 'achieved' AND m.due_date < CURDATE()) as overdue_milestones_count
            FROM projects p
            WHERE p.tenant_id = ? AND COALESCE(p.company_id, 1) = ? AND p.deleted_at IS NULL AND p.status IN ('active', 'planning')
            ${memberFilter}
        `, [tenantId, companyId, ...memberParams]);

        let onTrack = 0;
        let atRisk = 0;
        let delayed = 0;
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        projects.forEach(p => {
            const effectiveProgress = computeProjectProgress({
                totalTasks: p.total_tasks,
                completedTasks: p.completed_tasks,
                fallbackProgress: p.progress_percentage
            });
            const endDate = p.end_date ? new Date(p.end_date) : null;
            const isPastDue = endDate && endDate < today && effectiveProgress < 100;
            const isBudgetOverrun = Number(p.approved_budget) > 0 && Number(p.actual_cost) > Number(p.approved_budget);
            const hasOverdueMilestones = Number(p.overdue_milestones_count) > 0;
            const hasSevereRisks = Number(p.high_risks_count) > 0;

            if (isPastDue || isBudgetOverrun || hasOverdueMilestones) {
                delayed++;
            } else if (hasSevereRisks || (endDate && (endDate - today) / (1000 * 3600 * 24) < 7 && effectiveProgress < 75)) {
                atRisk++;
            } else {
                onTrack++;
            }
        });

        // Upcoming & overdue milestones across permitted live projects
        const [[upcomingMilestones], [overdueMilestones]] = await Promise.all([
            db.execute(`
                SELECT m.id, m.title, m.due_date, m.status,
                       DATEDIFF(m.due_date, CURDATE()) as days_remaining,
                       ph.name as phase_name,
                       p.id as project_id, p.name as project_name, p.code as project_code
                FROM project_milestones m
                JOIN projects p ON m.project_id = p.id
                LEFT JOIN project_phases ph ON m.phase_id = ph.id
                WHERE p.tenant_id = ? AND COALESCE(p.company_id, 1) = ? AND p.deleted_at IS NULL
                  AND COALESCE(p.status, 'planning') NOT IN ('completed', 'archived', 'cancelled')
                  AND COALESCE(m.status, 'pending') != 'achieved'
                  AND m.due_date >= CURDATE()
                  ${memberFilter}
                ORDER BY m.due_date ASC, m.sort_order ASC
            `, [tenantId, companyId, ...memberParams]),
            db.execute(`
                SELECT m.id, m.title, m.due_date, m.status,
                       DATEDIFF(CURDATE(), m.due_date) as days_overdue,
                       ph.name as phase_name,
                       p.id as project_id, p.name as project_name, p.code as project_code
                FROM project_milestones m
                JOIN projects p ON m.project_id = p.id
                LEFT JOIN project_phases ph ON m.phase_id = ph.id
                WHERE p.tenant_id = ? AND COALESCE(p.company_id, 1) = ? AND p.deleted_at IS NULL
                  AND COALESCE(p.status, 'planning') NOT IN ('completed', 'archived', 'cancelled')
                  AND COALESCE(m.status, 'pending') != 'achieved'
                  AND m.due_date < CURDATE()
                  ${memberFilter}
                ORDER BY m.due_date ASC, m.sort_order ASC
            `, [tenantId, companyId, ...memberParams])
        ]);
        const upcomingMilestonesCount = upcomingMilestones.length;
        const upcoming30DaysCount = upcomingMilestones.filter(
            (m) => Number(m.days_remaining) >= 0 && Number(m.days_remaining) <= 30
        ).length;
        const overdueMilestonesCount = overdueMilestones.length;

        const rawSummary = counts[0] || {};
        const summary = {
            total_projects: Number(rawSummary.total_projects || 0),
            active_projects: Number(rawSummary.active_projects || 0),
            in_progress_projects: Number(rawSummary.in_progress_projects || 0),
            planning_projects: Number(rawSummary.planning_projects || 0),
            on_hold_projects: Number(rawSummary.on_hold_projects || 0),
            completed_projects: Number(rawSummary.completed_projects || 0),
            archived_projects: Number(rawSummary.archived_projects || 0),
            total_estimated_budget: Number(rawSummary.total_estimated_budget || 0),
            total_approved_budget: Number(rawSummary.total_approved_budget || 0),
            total_actual_cost: Number(rawSummary.total_actual_cost || 0),
            currency: Number(rawSummary.currency_count) === 1 ? (rawSummary.single_currency || 'INR') : 'INR'
        };

        res.json({
            success: true,
            data: {
                summary,
                health: {
                    onTrack,
                    atRisk,
                    delayed,
                    totalActive: projects.length
                },
                upcomingMilestones,
                upcomingMilestonesCount,
                upcoming30DaysCount,
                overdueMilestones,
                overdueMilestonesCount
            }
        });
    } catch (err) {
        console.error("Error fetching portfolio metrics:", err);
        res.status(500).json({ success: false, message: "Failed to load portfolio metrics" });
    }
};

// ─── 2. List Projects with Filters (PROJ-02) ─────────────────────────────────
exports.getProjects = async (req, res) => {
    try {
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id || 1;
        const userRole = (req.user?.role || "").toLowerCase();
        const isAdmin = userRole === "admin" || userRole === "super admin" || userRole === "super_admin" || userRole === "developer";

        const { search, status, priority, owner_id, sponsor_id, visibility, include_subprojects } = req.query;

        let query = `
            SELECT p.*,
                   u_owner.name as owner_name, u_owner.email as owner_email,
                   u_sponsor.name as sponsor_name, u_sponsor.email as sponsor_email,
                   parent.name as parent_project_name, parent.code as parent_project_code,
                   (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL) as tasks_count,
                   (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done' AND t.deleted_at IS NULL) as completed_tasks_count,
                   (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) as members_count,
                   (SELECT COUNT(*) FROM project_risks pr WHERE pr.project_id = p.id AND pr.status != 'closed') as open_risks_count,
                   (SELECT COUNT(*) FROM project_milestones pm_up WHERE pm_up.project_id = p.id AND COALESCE(pm_up.status, 'pending') != 'achieved' AND pm_up.due_date >= CURDATE()) as upcoming_milestones_count,
                   (SELECT COUNT(*) FROM project_milestones pm_od WHERE pm_od.project_id = p.id AND COALESCE(pm_od.status, 'pending') != 'achieved' AND pm_od.due_date < CURDATE()) as overdue_milestones_count,
                   (SELECT COUNT(*) FROM projects sub WHERE sub.parent_project_id = p.id AND sub.deleted_at IS NULL) as subprojects_count
            FROM projects p
            LEFT JOIN users u_owner ON p.owner_id = u_owner.id AND u_owner.organization_id = p.tenant_id AND LOWER(u_owner.role) NOT IN ('developer', 'super_admin')
            LEFT JOIN users u_sponsor ON p.sponsor_id = u_sponsor.id AND u_sponsor.organization_id = p.tenant_id AND LOWER(u_sponsor.role) NOT IN ('developer', 'super_admin')
            LEFT JOIN projects parent ON p.parent_project_id = parent.id
            WHERE p.tenant_id = ? AND COALESCE(p.company_id, 1) = ? AND p.deleted_at IS NULL
        `;

        const params = [tenantId, companyId];

        // Non-admin members only see projects where they are explicitly included as a member, owner, sponsor, or parent project member
        if (!isAdmin) {
            query += ` AND (
                p.owner_id = ?
                OR p.sponsor_id = ?
                OR p.id IN (SELECT project_id FROM project_members WHERE user_id = ?)
                OR p.parent_project_id IN (
                    SELECT project_id FROM project_members WHERE user_id = ?
                    UNION
                    SELECT id FROM projects WHERE owner_id = ? OR sponsor_id = ?
                )
            )`;
            params.push(userId, userId, userId, userId, userId, userId);
        }

        // Support explicit filtering: top-level only or by parent project
        if (req.query.top_level_only === 'true') {
            query += " AND p.parent_project_id IS NULL";
        } else if (req.query.parent_project_id) {
            query += " AND p.parent_project_id = ?";
            params.push(req.query.parent_project_id);
        }

        if (status) {
            query += " AND p.status = ?";
            params.push(status);
        }

        if (priority) {
            query += " AND p.priority = ?";
            params.push(priority);
        }

        if (owner_id) {
            query += " AND p.owner_id = ?";
            params.push(owner_id);
        }

        if (sponsor_id) {
            query += " AND p.sponsor_id = ?";
            params.push(sponsor_id);
        }

        if (visibility) {
            query += " AND p.visibility = ?";
            params.push(visibility);
        }

        if (search && search.trim()) {
            query += " AND (p.name LIKE ? OR p.code LIKE ? OR p.description LIKE ?)";
            const term = `%${search.trim()}%`;
            params.push(term, term, term);
        }

        query += " ORDER BY p.created_at DESC";

        const [rows] = await db.execute(query, params);
        const normalizedRows = rows.map((row) => {
            const calculatedProgress = computeProjectProgress({
                totalTasks: row.tasks_count,
                completedTasks: row.completed_tasks_count,
                fallbackProgress: row.progress_percentage
            });
            return {
                ...row,
                progress_percentage: calculatedProgress,
                calculatedProgress
            };
        });

        res.json({
            success: true,
            data: normalizedRows,
            projects: normalizedRows
        });
    } catch (err) {
        console.error("Error fetching projects:", err);
        res.status(500).json({ success: false, message: "Failed to load projects" });
    }
};

// ─── 3. Get Project Workspace Detail (PROJ-04) ───────────────────────────────
exports.getProjectById = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id || 1;
        const userRole = (req.user?.role || "").toLowerCase();
        const isAdmin = userRole === "admin" || userRole === "super admin" || userRole === "super_admin" || userRole === "developer";

        // Access control: Only included members, owner, sponsor, parent project members, or administrators can view
        if (!isAdmin) {
            const [membership] = await db.execute(`
                SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?
                UNION
                SELECT 1 FROM projects WHERE id = ? AND (owner_id = ? OR sponsor_id = ?)
                UNION
                SELECT 1 FROM project_members WHERE project_id = (SELECT parent_project_id FROM projects WHERE id = ?) AND user_id = ?
                UNION
                SELECT 1 FROM projects WHERE id = (SELECT parent_project_id FROM projects WHERE id = ?) AND (owner_id = ? OR sponsor_id = ?)
            `, [id, userId, id, userId, userId, id, userId, id, userId, userId]);

            if (membership.length === 0) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied. Only included members can view this project."
                });
            }
        }

        const [rows] = await db.execute(`
            SELECT p.*,
                   u_owner.name as owner_name, u_owner.email as owner_email,
                   u_sponsor.name as sponsor_name, u_sponsor.email as sponsor_email,
                   parent.name as parent_project_name, parent.code as parent_project_code
            FROM projects p
            LEFT JOIN users u_owner ON p.owner_id = u_owner.id AND u_owner.organization_id = p.tenant_id AND LOWER(u_owner.role) NOT IN ('developer', 'super_admin')
            LEFT JOIN users u_sponsor ON p.sponsor_id = u_sponsor.id AND u_sponsor.organization_id = p.tenant_id AND LOWER(u_sponsor.role) NOT IN ('developer', 'super_admin')
            LEFT JOIN projects parent ON p.parent_project_id = parent.id
            WHERE p.id = ? AND p.deleted_at IS NULL
              AND (
                  (p.tenant_id = ? AND p.company_id = ?)
                  OR (p.parent_project_id IS NOT NULL AND parent.tenant_id = ? AND parent.company_id = ?)
              )
        `, [id, tenantId, companyId, tenantId, companyId]);

        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }

        const project = rows[0];

        // Fetch Members (strictly scoped to project's organization & company, excluding platform developers)
        const [members] = await db.execute(`
            SELECT pm.id as membership_id,
                   CASE
                       WHEN p.owner_id = u.id THEN 'project_manager'
                       ELSE COALESCE(pm.role, 'contributor')
                   END as role,
                   COALESCE(pm.allocation_percentage, 100) as allocation_percentage,
                   COALESCE(pm.hourly_billing_rate, 0.00) as hourly_billing_rate,
                   pm.joined_at,
                   u.id, u.name, u.email, u.role as system_role
            FROM projects p
            JOIN users u ON (
                u.id = p.owner_id
                OR u.id IN (SELECT user_id FROM project_members WHERE project_id = p.id)
            )
            LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = u.id
            WHERE p.id = ?
              AND u.organization_id = p.tenant_id
              AND (u.company_id = p.company_id OR u.id IN (SELECT user_id FROM user_companies WHERE company_id = p.company_id))
              AND LOWER(u.role) NOT IN ('developer', 'super_admin')
              AND u.active = 1
            ORDER BY CASE WHEN p.owner_id = u.id THEN 0 ELSE 1 END ASC, role ASC, u.name ASC
        `, [id]);

        // Fetch Phases & Milestones
        const [phases] = await db.execute(`
            SELECT * FROM project_phases WHERE project_id = ? ORDER BY sort_order ASC, id ASC
        `, [id]);

        const [milestones] = await db.execute(`
            SELECT m.*, p.name as phase_name 
            FROM project_milestones m
            LEFT JOIN project_phases p ON m.phase_id = p.id
            WHERE m.project_id = ?
            ORDER BY m.due_date ASC, m.sort_order ASC
        `, [id]);

        // Fetch Counts
        const [counts] = await db.execute(`
            SELECT 
                (SELECT COUNT(*) FROM tasks WHERE project_id = ? AND deleted_at IS NULL) as total_tasks,
                (SELECT COUNT(*) FROM tasks WHERE project_id = ? AND status = 'done' AND deleted_at IS NULL) as completed_tasks,
                (SELECT COUNT(*) FROM project_risks WHERE project_id = ? AND status != 'closed') as open_risks,
                (SELECT COUNT(*) FROM project_documents WHERE project_id = ?) as total_documents,
                (SELECT COUNT(*) FROM projects sub WHERE sub.parent_project_id = ? AND sub.deleted_at IS NULL) as subprojects_count
        `, [id, id, id, id, id]);

        // Calculate dynamic task completion % using the same formula as portfolio list
        const taskCounts = counts[0] || {};
        const calculatedProgress = computeProjectProgress({
            totalTasks: taskCounts.total_tasks,
            completedTasks: taskCounts.completed_tasks,
            fallbackProgress: project.progress_percentage
        });

        res.json({
            success: true,
            data: {
                ...project,
                progress_percentage: calculatedProgress,
                calculatedProgress,
                members,
                phases,
                milestones,
                metrics: taskCounts
            }
        });
    } catch (err) {
        console.error("Error fetching project by ID:", err);
        res.status(500).json({ success: false, message: "Failed to load project details" });
    }
};

// ─── 4. Create Project (PROJ-03) ─────────────────────────────────────────────
exports.createProject = async (req, res) => {
    try {
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id || 1;
        const {
            name,
            code,
            description,
            notes,
            parent_project_id,
            status = 'planning',
            priority = 'medium',
            visibility = 'public',
            owner_id,
            sponsor_id,
            start_date,
            end_date,
            currency = 'INR',
            estimated_budget = 0,
            approved_budget = 0,
            is_budget_approved = false,
            members = [],
            phases = []
        } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Project name is required" });
        }

        // Auto-generate project code if not provided
        let projectCode = code ? code.trim().toUpperCase() : null;
        if (!projectCode) {
            const cleanName = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
            const randomSuffix = Math.floor(100 + Math.random() * 900);
            projectCode = `PRJ-${cleanName}-${randomSuffix}`;
        }

        const projectOwnerId = owner_id || userId;
        const allowedStatuses = ['planning', 'active', 'on_hold', 'completed', 'archived', 'cancelled'];
        const projectStatus = allowedStatuses.includes(String(status).toLowerCase())
            ? String(status).toLowerCase()
            : 'planning';

        let effectiveTenantId = tenantId;
        let effectiveCompanyId = companyId;
        if (parent_project_id) {
            const [parentRows] = await db.execute(
                `SELECT tenant_id, company_id FROM projects WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
                [parent_project_id]
            );
            if (parentRows.length > 0) {
                effectiveTenantId = parentRows[0].tenant_id || tenantId;
                effectiveCompanyId = parentRows[0].company_id || companyId;
            }
        }

        const [result] = await db.execute(`
            INSERT INTO projects (
                tenant_id, company_id, code, name, description, notes, parent_project_id, status, priority, visibility,
                owner_id, sponsor_id, start_date, end_date, baseline_start_date, baseline_end_date,
                currency, estimated_budget, approved_budget, is_budget_approved, actual_cost, progress_percentage
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, 0.00)
        `, [
            effectiveTenantId,
            effectiveCompanyId,
            projectCode,
            name.trim(),
            description || null,
            notes || null,
            parent_project_id || null,
            projectStatus,
            priority,
            visibility,
            projectOwnerId,
            sponsor_id || null,
            start_date || null,
            end_date || null,
            start_date || null,
            end_date || null,
            currency,
            estimated_budget || 0,
            approved_budget || 0,
            is_budget_approved ? 1 : 0
        ]);

        const newProjectId = result.insertId;

        // Automatically assign owner as project manager member
        await db.execute(`
            INSERT IGNORE INTO project_members (project_id, user_id, role, allocation_percentage)
            VALUES (?, ?, 'project_manager', 100)
        `, [newProjectId, projectOwnerId]);

        // Add additional team members
        if (Array.isArray(members) && members.length > 0) {
            for (const m of members) {
                const uId = typeof m === 'object' ? m.id || m.user_id : m;
                const role = (typeof m === 'object' && m.role) ? m.role : 'contributor';
                const alloc = (typeof m === 'object' && m.allocation_percentage) ? m.allocation_percentage : 100;
                if (uId && Number(uId) !== Number(projectOwnerId)) {
                    const [validUser] = await db.execute(`
                        SELECT id FROM users 
                        WHERE id = ? AND organization_id = ? AND (company_id = ? OR id IN (SELECT user_id FROM user_companies WHERE company_id = ?)) AND active = 1
                    `, [uId, tenantId, companyId, companyId]);
                    if (validUser.length > 0) {
                        await db.execute(`
                            INSERT IGNORE INTO project_members (project_id, user_id, role, allocation_percentage)
                            VALUES (?, ?, ?, ?)
                        `, [newProjectId, uId, role, alloc]);
                    }
                }
            }
        }

        // Add initial phases if specified
        if (Array.isArray(phases) && phases.length > 0) {
            for (let i = 0; i < phases.length; i++) {
                const p = phases[i];
                await db.execute(`
                    INSERT INTO project_phases (project_id, name, description, sort_order, status, start_date, end_date)
                    VALUES (?, ?, ?, ?, 'pending', ?, ?)
                `, [newProjectId, p.name, p.description || null, i + 1, p.start_date || null, p.end_date || null]);
            }
        }

        // Notify enrolled team members asynchronously via email
        try {
            const { resolveTenantFrontendOrigin } = require("../utils/tenantSlug.js");
            const frontendUrl = resolveTenantFrontendOrigin(req);
            const [enrolledUsers] = await db.execute(`
                SELECT pm.role, u.name, u.email 
                FROM project_members pm
                JOIN users u ON pm.user_id = u.id
                WHERE pm.project_id = ? AND u.email IS NOT NULL AND u.email != ''
            `, [newProjectId]);

            for (const member of enrolledUsers) {
                sendProjectEnrollmentEmail({
                    to: member.email,
                    userName: member.name,
                    projectName: name,
                    projectCode,
                    role: member.role,
                    projectManagerName: req.user?.name || "Project Lead",
                    description,
                    deepLinkUrl: `${frontendUrl}/projects/${newProjectId}`
                }).catch(e => console.warn(`[ProjectEmail] Failed sending initial enrollment email to ${member.email}:`, e.message));
            }
        } catch (mailErr) {
            console.warn("[ProjectEmail] Non-fatal error dispatching creation enrollment emails:", mailErr.message);
        }

        await logRequestAudit(req, "Projects", "created", null, {
            id: newProjectId,
            code: projectCode,
            name: name.trim(),
            status: projectStatus,
            priority
        });

        res.status(201).json({
            success: true,
            message: "Project created successfully",
            data: { id: newProjectId, code: projectCode, name }
        });
    } catch (err) {
        console.error("Error creating project:", err);
        res.status(500).json({ success: false, message: err.message || "Failed to create project" });
    }
};

// ─── 5. Update Project ───────────────────────────────────────────────────────
exports.updateProject = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;

        const {
            name,
            code,
            description,
            notes,
            status,
            priority,
            visibility,
            owner_id,
            sponsor_id,
            start_date,
            end_date,
            currency,
            estimated_budget,
            approved_budget,
            is_budget_approved,
            actual_cost,
            progress_percentage,
            members
        } = req.body;

        const updates = [];
        const params = [];

        if (name !== undefined) { updates.push("name = ?"); params.push(name.trim()); }
        if (code !== undefined) { updates.push("code = ?"); params.push(code.trim().toUpperCase()); }
        if (description !== undefined) { updates.push("description = ?"); params.push(description); }
        if (notes !== undefined) { updates.push("notes = ?"); params.push(notes); }
        if (status !== undefined) {
            const allowedStatuses = ['planning', 'active', 'on_hold', 'completed', 'archived', 'cancelled'];
            const validStatus = allowedStatuses.includes(String(status).toLowerCase())
                ? String(status).toLowerCase()
                : 'planning';
            updates.push("status = ?");
            params.push(validStatus);
        }
        if (priority !== undefined) { updates.push("priority = ?"); params.push(priority); }
        if (visibility !== undefined) { updates.push("visibility = ?"); params.push(visibility); }
        if (owner_id !== undefined) { updates.push("owner_id = ?"); params.push(owner_id || null); }
        if (sponsor_id !== undefined) { updates.push("sponsor_id = ?"); params.push(sponsor_id || null); }
        if (start_date !== undefined) { updates.push("start_date = ?"); params.push(start_date || null); }
        if (end_date !== undefined) { updates.push("end_date = ?"); params.push(end_date || null); }
        if (currency !== undefined) { updates.push("currency = ?"); params.push(currency); }
        if (estimated_budget !== undefined) { updates.push("estimated_budget = ?"); params.push(estimated_budget); }
        if (approved_budget !== undefined) { updates.push("approved_budget = ?"); params.push(approved_budget); }
        if (is_budget_approved !== undefined) { updates.push("is_budget_approved = ?"); params.push(is_budget_approved ? 1 : 0); }
        if (actual_cost !== undefined) { updates.push("actual_cost = ?"); params.push(actual_cost); }
        if (progress_percentage !== undefined) { updates.push("progress_percentage = ?"); params.push(progress_percentage); }
        if (status === 'completed') {
            updates.push("completed_at = COALESCE(completed_at, NOW())");
            updates.push("actual_completion_duration_days = COALESCE(actual_completion_duration_days, DATEDIFF(COALESCE(completed_at, NOW()), COALESCE(start_date, created_at)))");
            updates.push("total_logged_hours = (SELECT COALESCE(SUM(actual_hours), 0) FROM tasks WHERE project_id = ? AND deleted_at IS NULL)");
            params.push(id);
        }

        const [prevProjRows] = await db.execute(
            `SELECT id, code, name, status, priority, visibility, owner_id, start_date, end_date, approved_budget, progress_percentage FROM projects WHERE id = ? AND tenant_id = ? LIMIT 1`,
            [id, tenantId]
        );
        const prevProj = prevProjRows[0] || null;

        if (updates.length > 0) {
            params.push(id, tenantId);
            await db.execute(`
                UPDATE projects SET ${updates.join(", ")} WHERE id = ? AND tenant_id = ?
            `, params);
        }

        // Sync members if provided (preserve existing roles/allocations and always enforce project_manager for owner_id)
        const [projMetaRows] = await db.execute(
            `SELECT owner_id, company_id FROM projects WHERE id = ? AND tenant_id = ? LIMIT 1`,
            [id, tenantId]
        );
        const effectiveOwnerId = owner_id !== undefined ? owner_id : projMetaRows[0]?.owner_id;
        const effectiveCompanyId = projMetaRows[0]?.company_id || companyId;

        if (Array.isArray(members)) {
            const [existingMembers] = await db.execute(
                `SELECT user_id, role, allocation_percentage, hourly_billing_rate FROM project_members WHERE project_id = ?`,
                [id]
            );
            const existingMap = new Map(existingMembers.map((m) => [Number(m.user_id), m]));

            await db.execute(`DELETE FROM project_members WHERE project_id = ?`, [id]);

            const seenUserIds = new Set();
            const normalizedItems = [...members];
            if (effectiveOwnerId && !normalizedItems.some((item) => Number(typeof item === 'object' ? (item.id || item.user_id) : item) === Number(effectiveOwnerId))) {
                normalizedItems.push(effectiveOwnerId);
            }

            for (const item of normalizedItems) {
                const uId = Number(typeof item === 'object' ? (item.id || item.user_id) : item);
                if (!uId || seenUserIds.has(uId)) continue;
                seenUserIds.add(uId);

                const prevMember = existingMap.get(uId);
                const isOwner = effectiveOwnerId && uId === Number(effectiveOwnerId);
                const explicitRole = (typeof item === 'object' && item.role) ? item.role : null;
                const role = isOwner ? 'project_manager' : (explicitRole || prevMember?.role || 'contributor');
                const alloc = (typeof item === 'object' && item.allocation_percentage !== undefined)
                    ? item.allocation_percentage
                    : (prevMember?.allocation_percentage ?? 100);
                const rate = (typeof item === 'object' && item.hourly_billing_rate !== undefined)
                    ? item.hourly_billing_rate
                    : (prevMember?.hourly_billing_rate ?? 0);

                const [validUser] = await db.execute(`
                    SELECT id FROM users 
                    WHERE id = ? AND organization_id = ? AND (company_id = ? OR id IN (SELECT user_id FROM user_companies WHERE company_id = ?)) AND active = 1
                `, [uId, tenantId, effectiveCompanyId, effectiveCompanyId]);
                if (validUser.length > 0) {
                    await db.execute(`
                        INSERT IGNORE INTO project_members (project_id, user_id, role, allocation_percentage, hourly_billing_rate)
                        VALUES (?, ?, ?, ?, ?)
                    `, [id, uId, role, alloc, rate]);
                }
            }
        } else if (owner_id !== undefined && effectiveOwnerId) {
            await db.execute(`
                INSERT INTO project_members (project_id, user_id, role, allocation_percentage)
                VALUES (?, ?, 'project_manager', 100)
                ON DUPLICATE KEY UPDATE role = 'project_manager'
            `, [id, effectiveOwnerId]);
        }

        await logRequestAudit(
            req,
            "Projects",
            status !== undefined && prevProj && status !== prevProj.status ? "status_changed" : "updated",
            prevProj ? { id: prevProj.id, code: prevProj.code, name: prevProj.name, status: prevProj.status, priority: prevProj.priority } : null,
            { id: Number(id), name: name ?? prevProj?.name, status: status ?? prevProj?.status, priority: priority ?? prevProj?.priority }
        );

        res.json({
            success: true,
            message: "Project specifications updated successfully"
        });
    } catch (err) {
        console.error("Error updating project:", err);
        res.status(500).json({ success: false, message: "Failed to update project" });
    }
};

// ─── 6. Delete or Archive Project ───────────────────────────────────────────
exports.deleteProject = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const userId = req.user?.id || 1;
        const userRole = (req.user?.role || "").toLowerCase();
        const isAdmin = userRole === "admin" || userRole === "super admin" || userRole === "super_admin" || userRole === "developer";
        const { archive } = req.query;

        // Fetch project to verify existence and check owner / sponsor permission
        const [projRows] = await db.execute(`
            SELECT id, owner_id, sponsor_id, tenant_id FROM projects WHERE id = ? AND deleted_at IS NULL
        `, [id]);

        if (projRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }

        const project = projRows[0];

        // Permission check: Only Admin, Project Owner, or Project Sponsor can delete
        const isOwner = Number(project.owner_id) === Number(userId);
        const isSponsor = Number(project.sponsor_id) === Number(userId);

        if (!isAdmin && !isOwner && !isSponsor) {
            return res.status(403).json({
                success: false,
                message: "Access denied. Only administrators and the project owner can delete this project."
            });
        }

        if (archive === 'true') {
            await db.execute(`UPDATE projects SET status = 'archived' WHERE id = ? AND tenant_id = ?`, [id, tenantId]);
            await logRequestAudit(req, "Projects", "archived", { id: project.id, status: "active" }, { id: project.id, status: "archived" });
            return res.json({ success: true, message: "Project archived successfully" });
        }

        // Soft delete project
        await db.execute(`UPDATE projects SET deleted_at = NOW() WHERE id = ? AND tenant_id = ?`, [id, tenantId]);
        await logRequestAudit(req, "Projects", "deleted", { id: project.id }, null);
        res.json({ success: true, message: "Project deleted successfully" });
    } catch (err) {
        console.error("Error deleting project:", err);
        res.status(500).json({ success: false, message: "Failed to delete project" });
    }
};

// ─── 7. Project Templates & Cloning ─────────────────────────────────────────
exports.getTemplates = async (req, res) => {
    try {
        const tenantId = req.user?.tenant_id || 1;
        const [templates] = await db.execute(`
            SELECT * FROM project_templates WHERE tenant_id = ? ORDER BY id ASC
        `, [tenantId]);

        res.json({ success: true, data: templates });
    } catch (err) {
        console.error("Error fetching templates:", err);
        res.status(500).json({ success: false, message: "Failed to load project templates" });
    }
};

exports.createProjectFromTemplate = async (req, res) => {
    try {
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;
        const userId = req.user?.id || 1;
        const { template_id, name, code, start_date, end_date, owner_id, sponsor_id, estimated_budget, members = [] } = req.body;

        const [templates] = await db.execute("SELECT * FROM project_templates WHERE id = ? AND tenant_id = ?", [template_id, tenantId]);
        if (templates.length === 0) {
            return res.status(404).json({ success: false, message: "Template not found" });
        }

        const tpl = templates[0];
        const phases = typeof tpl.default_phases === 'string' ? JSON.parse(tpl.default_phases) : tpl.default_phases;
        const milestones = typeof tpl.default_milestones === 'string' ? JSON.parse(tpl.default_milestones) : tpl.default_milestones;
        const tasks = typeof tpl.default_tasks === 'string' ? JSON.parse(tpl.default_tasks) : tpl.default_tasks;

        // Auto code
        const projectCode = code ? code.trim().toUpperCase() : `PRJ-${Math.floor(1000 + Math.random() * 9000)}`;

        const [resProj] = await db.execute(`
            INSERT INTO projects (
                tenant_id, company_id, code, name, description, status, priority, visibility, owner_id, sponsor_id,
                start_date, end_date, estimated_budget, approved_budget, is_budget_approved
            ) VALUES (?, ?, ?, ?, ?, 'planning', 'high', 'public', ?, ?, ?, ?, ?, ?, TRUE)
        `, [
            tenantId, companyId, projectCode, name, tpl.description, owner_id || userId, sponsor_id || null,
            start_date || new Date().toISOString().slice(0, 10),
            end_date || null,
            estimated_budget || 50000,
            estimated_budget || 50000
        ]);

        const newProjectId = resProj.insertId;

        // Add owner as member
        await db.execute(`
            INSERT IGNORE INTO project_members (project_id, user_id, role, allocation_percentage)
            VALUES (?, ?, 'project_manager', 100)
        `, [newProjectId, owner_id || userId]);

        // Add additional team members
        if (Array.isArray(members) && members.length > 0) {
            for (const m of members) {
                const uId = typeof m === 'object' ? m.user_id : m;
                const role = (typeof m === 'object' && m.role) ? m.role : 'contributor';
                const alloc = (typeof m === 'object' && m.allocation_percentage) ? m.allocation_percentage : 100;
                if (uId && Number(uId) !== Number(owner_id || userId)) {
                    await db.execute(`
                        INSERT IGNORE INTO project_members (project_id, user_id, role, allocation_percentage)
                        VALUES (?, ?, ?, ?)
                    `, [newProjectId, uId, role, alloc]);
                }
            }
        }

        // Insert Phases & track IDs
        const phaseIdMap = {};
        if (Array.isArray(phases)) {
            for (let i = 0; i < phases.length; i++) {
                const p = phases[i];
                const [rPhase] = await db.execute(`
                    INSERT INTO project_phases (project_id, name, sort_order, status)
                    VALUES (?, ?, ?, 'pending')
                `, [newProjectId, p.name, p.order || i + 1]);
                phaseIdMap[i] = rPhase.insertId;
            }
        }

        // Insert Milestones
        if (Array.isArray(milestones)) {
            for (let i = 0; i < milestones.length; i++) {
                const m = milestones[i];
                const targetPhaseId = phaseIdMap[m.phaseIndex] || null;
                const d = new Date(start_date || new Date());
                d.setDate(d.getDate() + (m.daysFromStart || 14));
                await db.execute(`
                    INSERT INTO project_milestones (project_id, phase_id, title, due_date, status, sort_order)
                    VALUES (?, ?, ?, ?, 'pending', ?)
                `, [newProjectId, targetPhaseId, m.title, d.toISOString().slice(0, 10), i + 1]);
            }
        }

        // Insert Starter Tasks
        if (Array.isArray(tasks)) {
            for (let i = 0; i < tasks.length; i++) {
                const t = tasks[i];
                const tCode = `TSK-${Math.floor(1000 + Math.random() * 9000)}`;
                await db.execute(`
                    INSERT INTO tasks (
                        tenant_id, task_code, title, priority, status, owner_id, project_id, estimated_hours
                    ) VALUES (1, ?, ?, ?, 'todo', ?, ?, ?)
                `, [tCode, t.title, t.priority || 'medium', owner_id || userId, newProjectId, t.estHours || 8.0]);
            }
        }

        await logRequestAudit(req, "Projects", "created", null, {
            id: newProjectId,
            code: projectCode,
            name,
            template_id,
            template_name: tpl.name
        });

        res.status(201).json({
            success: true,
            message: `Project created from template "${tpl.name}"`,
            data: { id: newProjectId, code: projectCode }
        });
    } catch (err) {
        console.error("Error creating project from template:", err);
        res.status(500).json({ success: false, message: "Failed to instantiate project from template" });
    }
};

// ─── 8. Sub-projects Hierarchy (PROJ-05) ────────────────────────────────────
exports.getSubprojects = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const companyId = req.user?.company_id || 1;

        const [parentRows] = await db.execute(
            `SELECT id FROM projects WHERE id = ? AND tenant_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
            [id, tenantId, companyId]
        );
        if (parentRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }

        const [rows] = await db.execute(`
            SELECT p.*,
                   u.name as owner_name, u.email as owner_email,
                   (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL) as tasks_count,
                   (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done' AND t.deleted_at IS NULL) as completed_tasks_count
            FROM projects p
            LEFT JOIN users u ON p.owner_id = u.id
            WHERE p.parent_project_id = ? AND p.deleted_at IS NULL
            ORDER BY p.created_at ASC
        `, [id]);

        const normalizedRows = rows.map((row) => {
            const calculatedProgress = computeProjectProgress({
                totalTasks: row.tasks_count,
                completedTasks: row.completed_tasks_count,
                fallbackProgress: row.progress_percentage
            });
            return {
                ...row,
                progress_percentage: calculatedProgress,
                calculatedProgress
            };
        });

        res.json({ success: true, data: normalizedRows });
    } catch (err) {
        console.error("Error fetching subprojects:", err);
        res.status(500).json({ success: false, message: "Failed to load sub-projects" });
    }
};

// ─── 9. Project Members & Roles ──────────────────────────────────────────────
exports.getMembers = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const [members] = await db.execute(`
            SELECT DISTINCT 
                u.id, 
                u.id as user_id, 
                u.name, 
                u.username, 
                u.email, 
                u.role, 
                u.company_id, 
                u.department_id,
                COALESCE(c.name, 'Default Company') as company_name,
                COALESCE(dept.department_name, 'General') as department_name,
                pm.id as membership_id,
                CASE
                    WHEN p.owner_id = u.id THEN 'project_manager'
                    WHEN pm.role IS NOT NULL THEN pm.role
                    WHEN p.sponsor_id = u.id THEN 'sponsor'
                    ELSE 'contributor'
                END as project_role,
                COALESCE(pm.allocation_percentage, 100) as allocation_percentage,
                COALESCE(pm.hourly_billing_rate, 0.00) as hourly_billing_rate,
                pm.joined_at
            FROM users u
            JOIN projects p ON p.id = ? AND p.tenant_id = ? AND p.deleted_at IS NULL
            LEFT JOIN project_members pm ON pm.user_id = u.id AND pm.project_id = p.id
            LEFT JOIN companies c ON u.company_id = c.id
            LEFT JOIN departments dept ON u.department_id = dept.id
            WHERE (
                pm.project_id = p.id 
                OR p.owner_id = u.id 
                OR p.sponsor_id = u.id
                OR (p.parent_project_id IS NOT NULL AND (
                    u.id IN (SELECT user_id FROM project_members WHERE project_id = p.parent_project_id)
                    OR u.id = (SELECT owner_id FROM projects WHERE id = p.parent_project_id)
                    OR u.id = (SELECT sponsor_id FROM projects WHERE id = p.parent_project_id)
                ))
            )
            AND u.organization_id = p.tenant_id
            AND (u.company_id = p.company_id OR u.id IN (SELECT user_id FROM user_companies WHERE company_id = p.company_id))
            AND LOWER(u.role) NOT IN ('developer', 'super_admin')
            AND u.active = 1
            ORDER BY u.name ASC
        `, [id, tenantId]);

        res.json({ success: true, data: members });
    } catch (err) {
        console.error("Error fetching project members:", err);
        res.status(500).json({ success: false, message: "Failed to load members" });
    }
};

exports.addMember = async (req, res) => {
    try {
        const { id } = req.params;
        const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
        const { user_id, allocation_percentage = 100, hourly_billing_rate = 0 } = req.body;
        if (!user_id) {
            return res.status(400).json({ success: false, message: "User ID is required" });
        }

        const [projRows] = await db.execute("SELECT id, company_id, owner_id FROM projects WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL", [id, tenantId]);
        if (projRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        const role = Number(user_id) === Number(projRows[0].owner_id) ? 'project_manager' : (req.body.role || 'contributor');

        const [userValid] = await db.execute(`
            SELECT id FROM users 
            WHERE id = ? AND organization_id = ?
              AND (company_id = ? OR id IN (SELECT user_id FROM user_companies WHERE company_id = ?))
              AND LOWER(role) NOT IN ('developer', 'super_admin')
              AND active = 1
        `, [user_id, tenantId, projRows[0].company_id, projRows[0].company_id]);
        if (userValid.length === 0) {
            return res.status(400).json({ success: false, message: "User does not belong to the project company" });
        }

        await db.execute(`
            INSERT INTO project_members (project_id, user_id, role, allocation_percentage, hourly_billing_rate)
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
                role = VALUES(role),
                allocation_percentage = VALUES(allocation_percentage),
                hourly_billing_rate = VALUES(hourly_billing_rate)
        `, [id, user_id, role, allocation_percentage, hourly_billing_rate]);

        // Dispatch enrollment email to newly assigned member
        try {
            const [userRows] = await db.execute("SELECT name, email FROM users WHERE id = ?", [user_id]);
            const [projRows] = await db.execute(`
                SELECT p.id, p.name, p.code, p.description, u.name as owner_name 
                FROM projects p 
                LEFT JOIN users u ON p.owner_id = u.id 
                WHERE p.id = ?
            `, [id]);

            if (userRows.length > 0 && userRows[0].email && projRows.length > 0) {
                const targetUser = userRows[0];
                const proj = projRows[0];
                const { resolveTenantFrontendOrigin } = require("../utils/tenantSlug.js");
                const frontendUrl = resolveTenantFrontendOrigin(req);

                sendProjectEnrollmentEmail({
                    to: targetUser.email,
                    userName: targetUser.name,
                    projectName: proj.name,
                    projectCode: proj.code,
                    role,
                    projectManagerName: proj.owner_name || "Project Lead",
                    description: proj.description,
                    deepLinkUrl: `${frontendUrl}/projects/${id}`
                }).catch(e => console.warn(`[ProjectEmail] Failed to send enrollment email to ${targetUser.email}:`, e.message));
            }
        } catch (emailErr) {
            console.warn("[ProjectEmail] Non-fatal error while preparing enrollment email:", emailErr.message);
        }

        await logRequestAudit(req, "Projects", "member_added", null, {
            project_id: Number(id),
            user_id: Number(user_id),
            role,
            allocation_percentage
        });

        res.json({ success: true, message: "Team member updated successfully" });
    } catch (err) {
        console.error("Error adding project member:", err);
        res.status(500).json({ success: false, message: "Failed to add member" });
    }
};

exports.removeMember = async (req, res) => {
    try {
        const { id, userId } = req.params;
        await db.execute("DELETE FROM project_members WHERE project_id = ? AND user_id = ?", [id, userId]);
        await logRequestAudit(req, "Projects", "member_removed", { project_id: Number(id), user_id: Number(userId) }, null);
        res.json({ success: true, message: "Member removed from project" });
    } catch (err) {
        console.error("Error removing member:", err);
        res.status(500).json({ success: false, message: "Failed to remove member" });
    }
};

// ─── 10. Phases & Milestones ────────────────────────────────────────────────
exports.getPhases = async (req, res) => {
    try {
        const { id } = req.params;
        const [phases] = await db.execute(`
            SELECT p.*,
                   (SELECT COUNT(*) FROM project_milestones m WHERE m.phase_id = p.id) as milestones_count,
                   (SELECT COUNT(*) FROM tasks t WHERE t.phase_id = p.id AND t.deleted_at IS NULL) as tasks_count
            FROM project_phases p
            WHERE p.project_id = ?
            ORDER BY p.sort_order ASC, p.id ASC
        `, [id]);

        res.json({ success: true, data: phases });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to load phases" });
    }
};

exports.createPhase = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description, start_date, end_date, sort_order } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Phase name is required" });
        }

        const [result] = await db.execute(`
            INSERT INTO project_phases (project_id, name, description, start_date, end_date, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [id, name.trim(), description || null, start_date || null, end_date || null, sort_order || 0]);

        res.status(201).json({ success: true, message: "Phase created", data: { id: result.insertId } });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to create phase" });
    }
};

exports.updatePhase = async (req, res) => {
    try {
        const { phaseId } = req.params;
        const { name, description, status, start_date, end_date, sort_order } = req.body;

        await db.execute(`
            UPDATE project_phases SET
                name = IFNULL(?, name),
                description = IFNULL(?, description),
                status = IFNULL(?, status),
                start_date = IFNULL(?, start_date),
                end_date = IFNULL(?, end_date),
                sort_order = IFNULL(?, sort_order)
            WHERE id = ?
        `, [name, description, status, start_date, end_date, sort_order, phaseId]);

        res.json({ success: true, message: "Phase updated" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to update phase" });
    }
};

exports.deletePhase = async (req, res) => {
    try {
        const { phaseId } = req.params;
        await db.execute("DELETE FROM project_phases WHERE id = ?", [phaseId]);
        res.json({ success: true, message: "Phase deleted" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to delete phase" });
    }
};

// ─── 11. Milestones & Deliverables ──────────────────────────────────────────
const validateMilestoneDateAgainstProject = (dueDate, project) => {
    const dueYmd = dueDate ? String(dueDate).slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueYmd)) {
        return "Target due date must be a valid YYYY-MM-DD date.";
    }
    const [y, m, d] = dueYmd.split("-").map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (
        Number.isNaN(parsed.getTime()) ||
        parsed.getUTCFullYear() !== y ||
        parsed.getUTCMonth() + 1 !== m ||
        parsed.getUTCDate() !== d
    ) {
        return "Target due date is not a valid calendar date.";
    }
    const projectStartYmd = project?.start_date ? String(project.start_date).slice(0, 10) : "";
    const projectEndYmd = project?.end_date ? String(project.end_date).slice(0, 10) : "";
    if (projectStartYmd && dueYmd < projectStartYmd) {
        return `Milestone due date (${dueYmd}) cannot be before the project start date (${projectStartYmd}).`;
    }
    if (projectEndYmd && dueYmd > projectEndYmd) {
        return `Milestone due date (${dueYmd}) cannot be after the project end date (${projectEndYmd}).`;
    }
    return null;
};

exports.getMilestones = async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await db.execute(`
            SELECT m.*, p.name as phase_name,
                   CASE WHEN COALESCE(m.status, 'pending') != 'achieved' AND m.due_date < CURDATE() THEN 1 ELSE 0 END as is_overdue,
                   CASE WHEN proj.start_date IS NOT NULL AND m.due_date < proj.start_date THEN 1 ELSE 0 END as is_before_project_start,
                   CASE WHEN proj.end_date IS NOT NULL AND m.due_date > proj.end_date THEN 1 ELSE 0 END as is_after_project_end,
                   (SELECT COUNT(*) FROM project_deliverables d WHERE d.milestone_id = m.id) as deliverables_count,
                   (SELECT COUNT(*) FROM project_deliverables d WHERE d.milestone_id = m.id AND d.status = 'approved') as approved_deliverables_count
            FROM project_milestones m
            JOIN projects proj ON m.project_id = proj.id
            LEFT JOIN project_phases p ON m.phase_id = p.id
            WHERE m.project_id = ?
            ORDER BY m.due_date ASC, m.sort_order ASC
        `, [id]);

        const normalized = rows.map((m) => ({
            ...m,
            is_overdue: Boolean(m.is_overdue),
            is_before_project_start: Boolean(m.is_before_project_start),
            is_after_project_end: Boolean(m.is_after_project_end),
            effective_status: m.is_overdue ? "overdue" : m.status
        }));

        res.json({ success: true, data: normalized });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to load milestones" });
    }
};

exports.createMilestone = async (req, res) => {
    try {
        const { id } = req.params;
        const { phase_id, title, description, due_date, sort_order } = req.body;

        if (!title || !title.trim() || !due_date) {
            return res.status(400).json({ success: false, message: "Title and target due date are required" });
        }

        const [projRows] = await db.execute(
            "SELECT id, start_date, end_date FROM projects WHERE id = ? AND deleted_at IS NULL LIMIT 1",
            [id]
        );
        if (projRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }

        const dueYmd = String(due_date).slice(0, 10);
        const dateError = validateMilestoneDateAgainstProject(dueYmd, projRows[0]);
        if (dateError) {
            return res.status(400).json({ success: false, message: dateError });
        }

        const [result] = await db.execute(`
            INSERT INTO project_milestones (project_id, phase_id, title, description, due_date, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [id, phase_id || null, title.trim(), description || null, dueYmd, sort_order || 0]);

        await logRequestAudit(req, "Projects", "milestone_created", null, {
            project_id: Number(id),
            milestone_id: result.insertId,
            title: title.trim(),
            due_date: dueYmd
        });

        res.status(201).json({ success: true, message: "Milestone created", data: { id: result.insertId } });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to create milestone" });
    }
};

exports.updateMilestone = async (req, res) => {
    try {
        const { milestoneId } = req.params;
        const { title, description, due_date, achieved_date, status, phase_id } = req.body;

        const [existingRows] = await db.execute(`
            SELECT m.id, m.project_id, proj.start_date, proj.end_date
            FROM project_milestones m
            JOIN projects proj ON m.project_id = proj.id
            WHERE m.id = ? AND proj.deleted_at IS NULL
            LIMIT 1
        `, [milestoneId]);

        if (existingRows.length === 0) {
            return res.status(404).json({ success: false, message: "Milestone not found" });
        }

        if (title !== undefined && !String(title).trim()) {
            return res.status(400).json({ success: false, message: "Milestone title cannot be empty" });
        }

        const updates = [];
        const params = [];

        if (title !== undefined) {
            updates.push("title = ?");
            params.push(String(title).trim());
        }
        if (description !== undefined) {
            updates.push("description = ?");
            params.push(description || null);
        }
        if (due_date !== undefined) {
            const dueYmd = due_date ? String(due_date).slice(0, 10) : "";
            const dateError = validateMilestoneDateAgainstProject(dueYmd, existingRows[0]);
            if (dateError) {
                return res.status(400).json({ success: false, message: dateError });
            }
            updates.push("due_date = ?");
            params.push(dueYmd);
        }
        if (achieved_date !== undefined) {
            updates.push("achieved_date = ?");
            params.push(achieved_date ? String(achieved_date).slice(0, 10) : null);
        }
        if (status !== undefined) {
            updates.push("status = ?");
            params.push(status);
        }
        if (phase_id !== undefined) {
            updates.push("phase_id = ?");
            params.push(phase_id || null);
        }

        if (updates.length > 0) {
            params.push(milestoneId);
            await db.execute(
                `UPDATE project_milestones SET ${updates.join(", ")} WHERE id = ?`,
                params
            );
            await logRequestAudit(req, "Projects", "milestone_updated", null, {
                project_id: existingRows[0].project_id,
                milestone_id: Number(milestoneId),
                ...(title !== undefined ? { title: String(title).trim() } : {}),
                ...(status !== undefined ? { status } : {}),
                ...(due_date !== undefined ? { due_date: String(due_date).slice(0, 10) } : {})
            });
        }

        res.json({ success: true, message: "Milestone updated" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to update milestone" });
    }
};

exports.deleteMilestone = async (req, res) => {
    try {
        const { milestoneId } = req.params;
        await db.execute("DELETE FROM project_milestones WHERE id = ?", [milestoneId]);
        await logRequestAudit(req, "Projects", "milestone_deleted", { milestone_id: Number(milestoneId) }, null);
        res.json({ success: true, message: "Milestone deleted" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to delete milestone" });
    }
};

// ─── 12. Project Risks (5x5 Matrix) ─────────────────────────────────────────
exports.getRisks = async (req, res) => {
    try {
        const { id } = req.params;
        const [risks] = await db.execute(`
            SELECT r.*, u.name as owner_name, u.email as owner_email
            FROM project_risks r
            LEFT JOIN users u ON r.owner_id = u.id
            WHERE r.project_id = ?
            ORDER BY r.severity_score DESC, r.created_at DESC
        `, [id]);

        // Calculate 5x5 heatmap distribution
        const matrix = {};
        for (let p = 1; p <= 5; p++) {
            matrix[p] = {};
            for (let i = 1; i <= 5; i++) {
                matrix[p][i] = [];
            }
        }

        risks.forEach(r => {
            const prob = Math.min(Math.max(r.probability, 1), 5);
            const imp = Math.min(Math.max(r.impact, 1), 5);
            matrix[prob][imp].push(r);
        });

        res.json({
            success: true,
            data: {
                risks,
                matrix
            }
        });
    } catch (err) {
        console.error("Error fetching risks:", err);
        res.status(500).json({ success: false, message: "Failed to load risks" });
    }
};

exports.createRisk = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?.id || 1;
        const { title, category = 'technical', probability = 3, impact = 3, status = 'identified', owner_id, mitigation_plan, contingency_plan } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: "Risk title is required" });
        }

        const prob = Math.min(Math.max(Number(probability), 1), 5);
        const imp = Math.min(Math.max(Number(impact), 1), 5);
        const score = prob * imp;

        const [resRisk] = await db.execute(`
            INSERT INTO project_risks (
                project_id, title, category, probability, impact, severity_score, status, owner_id, mitigation_plan, contingency_plan
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            id, title.trim(), category, prob, imp, score, status, owner_id || userId, mitigation_plan || null, contingency_plan || null
        ]);

        res.status(201).json({ success: true, message: "Risk logged", data: { id: resRisk.insertId } });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to create risk" });
    }
};

exports.updateRisk = async (req, res) => {
    try {
        const { riskId } = req.params;
        const { title, category, probability, impact, status, owner_id, mitigation_plan, contingency_plan } = req.body;

        let score = null;
        if (probability && impact) {
            score = Number(probability) * Number(impact);
        }

        await db.execute(`
            UPDATE project_risks SET
                title = IFNULL(?, title),
                category = IFNULL(?, category),
                probability = IFNULL(?, probability),
                impact = IFNULL(?, impact),
                severity_score = IFNULL(?, severity_score),
                status = IFNULL(?, status),
                owner_id = IFNULL(?, owner_id),
                mitigation_plan = IFNULL(?, mitigation_plan),
                contingency_plan = IFNULL(?, contingency_plan)
            WHERE id = ?
        `, [title, category, probability, impact, score, status, owner_id, mitigation_plan, contingency_plan, riskId]);

        res.json({ success: true, message: "Risk updated" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to update risk" });
    }
};

exports.deleteRisk = async (req, res) => {
    try {
        const { riskId } = req.params;
        await db.execute("DELETE FROM project_risks WHERE id = ?", [riskId]);
        res.json({ success: true, message: "Risk deleted" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to delete risk" });
    }
};

// ─── 13. Project Gantt with Baselines (PROJ-06) ──────────────────────────────
exports.getGanttData = async (req, res) => {
    try {
        const { id } = req.params;

        const [projectRows] = await db.execute("SELECT * FROM projects WHERE id = ?", [id]);
        if (projectRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        const project = projectRows[0];

        const [phases] = await db.execute("SELECT * FROM project_phases WHERE project_id = ? ORDER BY sort_order ASC", [id]);
        const [milestones] = await db.execute("SELECT * FROM project_milestones WHERE project_id = ? ORDER BY due_date ASC", [id]);
        const [baselineRows] = await db.execute(
            "SELECT id, name, created_at, created_by FROM project_baselines WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
            [id]
        );
        
        // Fetch tasks with dependencies
        const [tasks] = await db.execute(`
            SELECT t.*, u.name as owner_name,
                   GROUP_CONCAT(td.predecessor_id) as predecessor_ids
            FROM tasks t
            LEFT JOIN users u ON t.owner_id = u.id
            LEFT JOIN task_dependencies td ON t.id = td.successor_id
            WHERE t.project_id = ? AND t.deleted_at IS NULL
            GROUP BY t.id
            ORDER BY t.start_date ASC, t.id ASC
        `, [id]);

        res.json({
            success: true,
            data: {
                project,
                phases,
                milestones,
                tasks,
                latestBaseline: baselineRows[0] || null
            }
        });
    } catch (err) {
        console.error("Error fetching project Gantt data:", err);
        res.status(500).json({ success: false, message: "Failed to load Gantt data" });
    }
};

exports.createBaselineSnapshot = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?.id || 1;
        const { name = 'Approved Baseline Plan' } = req.body || {};

        const [projRows] = await db.execute(
            "SELECT id, start_date, end_date FROM projects WHERE id = ? AND deleted_at IS NULL LIMIT 1",
            [id]
        );
        if (projRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        const proj = projRows[0];

        const [phases] = await db.execute("SELECT id, start_date, end_date FROM project_phases WHERE project_id = ?", [id]);
        const [milestones] = await db.execute("SELECT id, due_date FROM project_milestones WHERE project_id = ?", [id]);
        const [tasks] = await db.execute("SELECT id, start_date, due_date FROM tasks WHERE project_id = ? AND deleted_at IS NULL", [id]);

        const snapshot = {
            timestamp: new Date().toISOString(),
            project: { start_date: proj.start_date, end_date: proj.end_date },
            phases,
            milestones,
            tasks
        };

        const [insRes] = await db.execute(`
            INSERT INTO project_baselines (project_id, name, snapshot_data, created_by)
            VALUES (?, ?, ?, ?)
        `, [id, name, JSON.stringify(snapshot), userId]);

        // Copy project dates to baseline fields
        await db.execute(
            `UPDATE projects SET baseline_start_date = ?, baseline_end_date = ? WHERE id = ?`,
            [proj.start_date, proj.end_date, id]
        );

        // Copy task dates to task baseline fields so Gantt drift bars render immediately
        const [taskUpdateRes] = await db.execute(
            `UPDATE tasks
             SET baseline_start_date = DATE(COALESCE(start_date, ?)),
                 baseline_due_date = DATE(COALESCE(due_date, ?))
             WHERE project_id = ? AND deleted_at IS NULL`,
            [proj.start_date, proj.end_date, id]
        );

        await logRequestAudit(req, "Projects", "baseline_created", null, {
            project_id: Number(id),
            baseline_id: insRes.insertId,
            name
        });

        res.json({
            success: true,
            message: "Schedule baseline snapshot frozen successfully.",
            data: {
                id: insRes.insertId,
                name,
                baseline_start_date: proj.start_date,
                baseline_end_date: proj.end_date,
                tasksUpdated: taskUpdateRes.affectedRows || 0
            }
        });
    } catch (err) {
        console.error("Error creating baseline:", err);
        res.status(500).json({ success: false, message: "Failed to snapshot baseline" });
    }
};

// ─── 14. Project Workload & Capacity Planning ────────────────────────────────
exports.getWorkload = async (req, res) => {
    try {
        const { id } = req.params;

        const [projRows] = await db.execute(
            "SELECT id, owner_id, sponsor_id FROM projects WHERE id = ? AND deleted_at IS NULL LIMIT 1",
            [id]
        );
        if (projRows.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        const project = projRows[0];

        // Fetch explicit project members, active task hours per assignee, and unassigned active task hours
        const [[members], [taskHours], [unassignedRows]] = await Promise.all([
            db.execute(`
                SELECT pm.user_id, pm.role, pm.allocation_percentage,
                       u.name, u.email
                FROM project_members pm
                JOIN users u ON pm.user_id = u.id
                WHERE pm.project_id = ?
            `, [id]),
            db.execute(`
                SELECT ta.user_id,
                       u.name, u.email,
                       COUNT(DISTINCT t.id) as assigned_tasks,
                       COALESCE(SUM(t.estimated_hours), 0) as total_estimated_hours,
                       COALESCE(SUM(t.actual_hours), 0) as total_actual_hours
                FROM task_assignees ta
                JOIN tasks t ON ta.task_id = t.id
                JOIN users u ON ta.user_id = u.id
                WHERE t.project_id = ?
                  AND t.deleted_at IS NULL
                  AND COALESCE(t.status, 'todo') NOT IN ('done', 'cancelled')
                GROUP BY ta.user_id, u.name, u.email
            `, [id]),
            db.execute(`
                SELECT COUNT(*) as tasks_count,
                       COALESCE(SUM(t.estimated_hours), 0) as total_estimated_hours,
                       COALESCE(SUM(t.actual_hours), 0) as total_actual_hours
                FROM tasks t
                WHERE t.project_id = ?
                  AND t.deleted_at IS NULL
                  AND COALESCE(t.status, 'todo') NOT IN ('done', 'cancelled')
                  AND NOT EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id)
            `, [id])
        ]);

        const rosterMap = new Map();
        members.forEach((m) => {
            const uid = Number(m.user_id);
            const isOwner = uid === Number(project.owner_id);
            rosterMap.set(uid, {
                user_id: uid,
                name: m.name,
                email: m.email,
                role: isOwner ? "project_manager" : (m.role || "contributor"),
                allocation_percentage: Number(m.allocation_percentage) || 100,
                is_project_member: true
            });
        });

        // Include project owner/sponsor if they are not explicitly listed in project_members
        const leaderIds = [project.owner_id, project.sponsor_id]
            .map((uid) => Number(uid))
            .filter((uid) => uid > 0 && !rosterMap.has(uid));

        if (leaderIds.length > 0) {
            const placeholders = leaderIds.map(() => "?").join(", ");
            const [leaderUsers] = await db.execute(
                `SELECT id, name, email FROM users WHERE id IN (${placeholders}) AND active = 1`,
                leaderIds
            );
            leaderUsers.forEach((u) => {
                const uid = Number(u.id);
                const isOwner = uid === Number(project.owner_id);
                rosterMap.set(uid, {
                    user_id: uid,
                    name: u.name,
                    email: u.email,
                    role: isOwner ? "project_manager" : "sponsor",
                    allocation_percentage: 100,
                    is_project_member: false
                });
            });
        }

        const hoursMap = {};
        taskHours.forEach((h) => {
            const uid = Number(h.user_id);
            hoursMap[uid] = h;
            // Include any task assignee (e.g. parent-project member or linked-task assignee) missing from project_members
            if (!rosterMap.has(uid)) {
                rosterMap.set(uid, {
                    user_id: uid,
                    name: h.name,
                    email: h.email,
                    role: "task_assignee",
                    allocation_percentage: 100,
                    is_project_member: false
                });
            }
        });

        const roundHours = (val) => Math.round((Number(val) || 0) * 100) / 100;

        const workload = Array.from(rosterMap.values())
            .map((m) => {
                const h = hoursMap[m.user_id] || { assigned_tasks: 0, total_estimated_hours: 0, total_actual_hours: 0 };
                const weeklyCapacityHours = roundHours(40 * (m.allocation_percentage / 100));
                const estHours = roundHours(h.total_estimated_hours);
                const actHours = roundHours(h.total_actual_hours);
                const utilizationPercentage = weeklyCapacityHours > 0 ? Math.round((estHours / weeklyCapacityHours) * 100) : 0;
                const isOverAllocated = utilizationPercentage > 100;

                return {
                    user_id: m.user_id,
                    name: m.name,
                    email: m.email,
                    role: m.role,
                    is_project_member: m.is_project_member,
                    allocation_percentage: m.allocation_percentage,
                    weeklyCapacityHours,
                    assigned_tasks: Number(h.assigned_tasks) || 0,
                    total_estimated_hours: estHours,
                    total_actual_hours: actHours,
                    utilizationPercentage,
                    isOverAllocated
                };
            })
            .sort((a, b) =>
                b.total_estimated_hours - a.total_estimated_hours ||
                b.assigned_tasks - a.assigned_tasks ||
                String(a.name || "").localeCompare(String(b.name || ""))
            );

        const unassignedRow = unassignedRows[0] || {};

        res.json({
            success: true,
            data: workload,
            unassigned: {
                assigned_tasks: Number(unassignedRow.tasks_count) || 0,
                total_estimated_hours: roundHours(unassignedRow.total_estimated_hours),
                total_actual_hours: roundHours(unassignedRow.total_actual_hours)
            }
        });
    } catch (err) {
        console.error("Error fetching workload:", err);
        res.status(500).json({ success: false, message: "Failed to load team workload" });
    }
};

const ALLOWED_PROJECT_DOC_CATEGORIES = new Set(["brief", "contract", "architecture", "report", "meeting_notes", "general"]);

const canAccessProject = async (req, projectId) => {
    const tenantId = req.user?.organization_id || req.user?.tenant_id || 1;
    const companyId = req.user?.company_id || 1;
    const userId = req.user?.id;
    const userRole = (req.user?.role || "").toLowerCase();
    const isAdmin = userRole === "admin" || userRole === "super admin" || userRole === "super_admin" || userRole === "developer";

    const [projRows] = await db.execute(
        `SELECT id, owner_id, sponsor_id FROM projects WHERE id = ? AND tenant_id = ? AND company_id = ? AND deleted_at IS NULL LIMIT 1`,
        [projectId, tenantId, companyId]
    );
    if (projRows.length === 0) return { found: false, allowed: false };
    const proj = projRows[0];
    if (isAdmin || Number(proj.owner_id) === Number(userId) || Number(proj.sponsor_id) === Number(userId)) {
        return { found: true, allowed: true };
    }
    const [memRows] = await db.execute(
        `SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ? LIMIT 1`,
        [projectId, userId]
    );
    return { found: true, allowed: memRows.length > 0 };
};

// ─── 15. Documents & Files ──────────────────────────────────────────────────
exports.getDocuments = async (req, res) => {
    try {
        const { id } = req.params;
        const access = await canAccessProject(req, id);
        if (!access.found) return res.status(404).json({ success: false, message: "Project not found" });
        if (!access.allowed) return res.status(403).json({ success: false, message: "Access denied to project documents" });

        const [docs] = await db.execute(`
            SELECT d.*, u.name as uploader_name, u.email as uploader_email
            FROM project_documents d
            LEFT JOIN users u ON d.uploaded_by = u.id
            WHERE d.project_id = ?
            ORDER BY d.created_at DESC
        `, [id]);

        const formattedDocs = (docs || []).map(d => ({
            ...d,
            file_url: uploadConfig.getFileUrl(d.file_path)
        }));

        res.json({ success: true, data: formattedDocs });
    } catch (err) {
        console.error("Error getDocuments:", err);
        res.status(500).json({ success: false, message: "Failed to load documents" });
    }
};

exports.uploadDocument = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user?.id || 1;
        const rawCategory = String(req.body?.category || "general").toLowerCase();
        const category = ALLOWED_PROJECT_DOC_CATEGORIES.has(rawCategory) ? rawCategory : "general";

        if (!req.file) {
            return res.status(400).json({ success: false, message: "File upload is required" });
        }

        const access = await canAccessProject(req, id);
        if (!access.found || !access.allowed) {
            cleanupTempFile(req.file);
            return res.status(access.found ? 403 : 404).json({
                success: false,
                message: access.found ? "Access denied to upload to this project" : "Project not found"
            });
        }

        const stored = await persistUploadedFile(req, req.file, "public");
        const relativePath = stored.key;

        const [result] = await db.execute(`
            INSERT INTO project_documents (project_id, file_name, file_path, file_size, mime_type, category, uploaded_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
            id,
            req.file.originalname,
            relativePath,
            req.file.size,
            req.file.mimetype,
            category,
            userId
        ]);

        res.status(201).json({
            success: true,
            message: "Document uploaded successfully",
            data: { id: result.insertId, fileName: req.file.originalname }
        });
    } catch (err) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
            fs.unlink(req.file.path, () => {});
        }
        console.error("Error uploading project document:", err);
        res.status(500).json({ success: false, message: "Failed to upload document" });
    }
};

exports.deleteDocument = async (req, res) => {
    try {
        const { docId } = req.params;
        const [rows] = await db.execute(
            `SELECT id, project_id, file_path FROM project_documents WHERE id = ? LIMIT 1`,
            [docId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "Document not found" });
        }
        const doc = rows[0];
        const access = await canAccessProject(req, doc.project_id);
        if (!access.found || !access.allowed) {
            return res.status(access.found ? 403 : 404).json({
                success: false,
                message: access.found ? "Access denied to delete this project document" : "Project not found"
            });
        }

        await db.execute("DELETE FROM project_documents WHERE id = ?", [docId]);

        if (doc.file_path) {
            await storageService.deleteObject({
                tenant: req.tenant,
                scope: "public",
                key: doc.file_path
            }).catch(() => {});
        }

        res.json({ success: true, message: "Document deleted" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to delete document" });
    }
};

// ─── 16. Project Executive Report ───────────────────────────────────────────
exports.getProjectReport = async (req, res) => {
    try {
        const { id } = req.params;
        const access = await canAccessProject(req, id);
        if (!access.found) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        if (!access.allowed) {
            return res.status(403).json({ success: false, message: "Access denied to project report" });
        }

        const [projRows] = await db.execute(`
            SELECT p.*,
                   u_owner.name as owner_name, u_sponsor.name as sponsor_name
            FROM projects p
            LEFT JOIN users u_owner ON p.owner_id = u_owner.id AND u_owner.organization_id = p.tenant_id AND LOWER(u_owner.role) NOT IN ('developer', 'super_admin')
            LEFT JOIN users u_sponsor ON p.sponsor_id = u_sponsor.id AND u_sponsor.organization_id = p.tenant_id AND LOWER(u_sponsor.role) NOT IN ('developer', 'super_admin')
            WHERE p.id = ? AND p.deleted_at IS NULL
        `, [id]);

        if (projRows.length === 0) return res.status(404).json({ success: false, message: "Project not found" });
        const p = projRows[0];

        const [tasks] = await db.execute(`
            SELECT status, COUNT(*) as count, SUM(estimated_hours) as total_est, SUM(actual_hours) as total_act
            FROM tasks WHERE project_id = ? AND deleted_at IS NULL GROUP BY status
        `, [id]);

        const [milestones] = await db.execute(`
            SELECT status, COUNT(*) as count FROM project_milestones WHERE project_id = ? GROUP BY status
        `, [id]);

        const [topRisks] = await db.execute(`
            SELECT title, category, severity_score, status, mitigation_plan
            FROM project_risks WHERE project_id = ? AND status != 'closed'
            ORDER BY severity_score DESC LIMIT 4
        `, [id]);

        // Variance + Approved Project Expenses
        let expenseSummary = { total_approved_expenses: 0, billable_expenses: 0, claim_count: 0 };
        try {
            const [expRows] = await db.execute(
                `SELECT COUNT(DISTINCT ec.id) AS claim_count,
                        COALESCE(SUM(eci.base_amount), 0) AS total_approved_expenses,
                        COALESCE(SUM(CASE WHEN eci.is_billable = 1 THEN eci.base_amount ELSE 0 END), 0) AS billable_expenses
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 WHERE eci.project_id = ?
                   AND ec.deleted_at IS NULL
                   AND ec.status IN ('APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID')`,
                [id]
            );
            if (expRows[0]) {
                expenseSummary = {
                    claim_count: Number(expRows[0].claim_count || 0),
                    total_approved_expenses: Number(expRows[0].total_approved_expenses || 0),
                    billable_expenses: Number(expRows[0].billable_expenses || 0)
                };
            }
        } catch (_) {}

        const budgetVariance = Number(p.approved_budget) - Number(p.actual_cost);
        const budgetBurnPercent = Number(p.approved_budget) > 0 ? Math.round((Number(p.actual_cost) / Number(p.approved_budget)) * 100) : 0;

        res.json({
            success: true,
            data: {
                project: p,
                budgetSummary: {
                    approved: Number(p.approved_budget),
                    actual: Number(p.actual_cost),
                    variance: budgetVariance,
                    burnRate: budgetBurnPercent
                },
                expenseSummary,
                taskBreakdown: tasks,
                milestoneBreakdown: milestones,
                topRisks
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, message: "Failed to generate report" });
    }
};

// ─── 13. Send Email to Enrolled Project Members ─────────────────────────────
exports.sendEmailToProjectMembers = async (req, res) => {
    try {
        const { id } = req.params;
        const { subject, message } = req.body;
        const senderName = req.user?.name || req.user?.username || "Project Lead";

        // 1. Fetch project details
        const [projects] = await db.execute(`
            SELECT p.*, u.name as owner_name, u.email as owner_email
            FROM projects p
            LEFT JOIN users u ON p.owner_id = u.id
            WHERE p.id = ?
        `, [id]);

        if (projects.length === 0) {
            return res.status(404).json({ success: false, message: "Project not found" });
        }
        const project = projects[0];

        // 2. Fetch all enrolled members with valid emails
        const [members] = await db.execute(`
            SELECT pm.role, u.id as user_id, u.name, u.email
            FROM project_members pm
            JOIN users u ON pm.user_id = u.id
            WHERE pm.project_id = ? AND u.email IS NOT NULL AND u.email != ''
        `, [id]);

        if (members.length === 0) {
            return res.status(400).json({ 
                success: false, 
                message: "No enrolled members with email addresses found in this project." 
            });
        }

        const { resolveTenantFrontendOrigin } = require("../utils/tenantSlug.js");
        const frontendUrl = resolveTenantFrontendOrigin(req);
        const deepLinkUrl = `${frontendUrl}/projects/${id}`;

        const sendPromises = members.map(member => 
            sendProjectBroadcastEmail({
                to: member.email,
                userName: member.name,
                projectName: project.name,
                projectCode: project.code,
                subject: subject || `Update on Project: ${project.name}`,
                message: message || `This is an update regarding ${project.name} (${project.code}).`,
                senderName,
                deepLinkUrl
            }).then(() => ({ email: member.email, name: member.name, status: "sent" }))
              .catch(err => ({ email: member.email, name: member.name, status: "failed", error: err.message }))
        );

        const results = await Promise.all(sendPromises);
        const sentCount = results.filter(r => r.status === "sent").length;

        await logRequestAudit(req, "Project Report", "report_emailed", null, {
            project_id: Number(id),
            project_code: project.code,
            project_name: project.name,
            subject: subject || `Update on Project: ${project.name}`,
            recipients_count: sentCount
        });

        return res.json({
            success: true,
            message: `Email dispatched to ${sentCount} enrolled member(s)`,
            total: members.length,
            sentCount,
            results
        });
    } catch (err) {
        console.error("Error sending email to project members:", err);
        return res.status(500).json({ success: false, message: err.message || "Failed to send email to project members" });
    }
};
