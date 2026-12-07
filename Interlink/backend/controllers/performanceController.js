const db = require("../config/db.js");
const { createAuditLog } = require("../models/auditLogModel.js");
const {
    safeJsonParse,
    ensurePerformanceDefaults
} = require("../models/performanceModel.js");
const {
    getPerformancePermissions,
    getManagedUserIds,
    isDirectOrDeptManager,
    redactReviewForViewer,
    redactPeerFeedbackList
} = require("../services/perfAccessService.js");
const {
    computeMetricProgress,
    rollupParentGoalProgress,
    computeReviewScore,
    mapScoreToLabel,
    syncOperationalKpiGoals
} = require("../services/perfScoreService.js");
const {
    buildPerformanceExcelBuffer,
    buildPerformancePdfBuffer
} = require("../services/perfExportService.js");
const {
    sendPerfNotification,
    runRetentionSweep
} = require("../services/perfRetentionService.js");

const getCtx = (req) => ({
    organizationId: Number(req.user?.organization_id || req.user?.tenant_id || 1),
    companyId: Number(req.user?.company_id || 1),
    userId: Number(req.user?.id),
    username: req.user?.username || req.user?.name || `user_${req.user?.id}`,
    deviceId: req.headers["x-device-id"] || req.headers["device-id"] || null
});

const isManagerOrAdminForTarget = async (ctx, perms, targetUserId) => {
    if (perms.isAdmin || perms.performance_admin.read) return true;
    if (!perms.performance_reviews.read && !perms.performance_reviews.write) return false;
    return isDirectOrDeptManager(ctx.userId, targetUserId, ctx.organizationId, ctx.companyId);
};

// ─── METADATA & DASHBOARD ─────────────────────────────────────────────────────

exports.getMeta = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const perms = await getPerformancePermissions(req);
        const managedIds = await getManagedUserIds(ctx.userId, ctx.organizationId, ctx.companyId);

        const [[users], [departments], [policyRows]] = await Promise.all([
            db.execute(
                `SELECT id, name, username, email, designation, employee_code, department_id, manager_id
                 FROM users
                 WHERE organization_id = ? AND (company_id = ? OR company_id IS NULL) AND active = 1
                 ORDER BY name ASC`,
                [ctx.organizationId, ctx.companyId]
            ),
            db.execute(
                `SELECT id, department_name, head_user_id
                 FROM departments
                 WHERE (company_id = ? OR company_id IS NULL) AND status = 'ACTIVE'
                 ORDER BY department_name ASC`,
                [ctx.companyId]
            ),
            db.execute(
                "SELECT * FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
                [ctx.organizationId, ctx.companyId]
            )
        ]);

        res.json({
            success: true,
            data: {
                currentUserId: ctx.userId,
                permissions: perms,
                managedUserIds: managedIds,
                users,
                departments,
                policy: policyRows[0] || null
            }
        });
    } catch (err) {
        console.error("[Performance] getMeta error:", err);
        res.status(500).json({ success: false, message: "Failed to load performance metadata." });
    }
};

exports.getDashboard = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const perms = await getPerformancePermissions(req);
        const managedIds = await getManagedUserIds(ctx.userId, ctx.organizationId, ctx.companyId);

        const [
            [activeCycles],
            [myGoals],
            [myReviews],
            [pendingPeerRequests],
            [upcomingCheckins],
            [recentFeedback],
            [teamReviews]
        ] = await Promise.all([
            db.execute(
                `SELECT * FROM perf_review_cycles
                 WHERE organization_id = ? AND company_id = ? AND status IN ('ACTIVE', 'CALIBRATION', 'RELEASED')
                 ORDER BY end_date ASC LIMIT 5`,
                [ctx.organizationId, ctx.companyId]
            ),
            db.execute(
                `SELECT g.*, k.name AS kpi_name
                 FROM perf_goals g
                 LEFT JOIN perf_kpi_library k ON k.id = g.kpi_id
                 WHERE g.organization_id = ? AND g.company_id = ? AND g.owner_user_id = ? AND g.status <> 'CANCELLED'
                 ORDER BY g.updated_at DESC`,
                [ctx.organizationId, ctx.companyId, ctx.userId]
            ),
            db.execute(
                `SELECT r.*, c.name AS cycle_name, c.self_review_deadline, c.manager_review_deadline,
                        c.status AS cycle_status, u.name AS manager_name
                 FROM perf_reviews r
                 JOIN perf_review_cycles c ON c.id = r.cycle_id
                 LEFT JOIN users u ON u.id = r.manager_id
                 WHERE r.organization_id = ? AND r.company_id = ? AND r.employee_id = ?
                 ORDER BY c.end_date DESC`,
                [ctx.organizationId, ctx.companyId, ctx.userId]
            ),
            db.execute(
                `SELECT fr.*, subj.name AS subject_name, c.name AS cycle_name
                 FROM perf_feedback_requests fr
                 JOIN users subj ON subj.id = fr.subject_user_id
                 LEFT JOIN perf_review_cycles c ON c.id = fr.cycle_id
                 WHERE fr.organization_id = ? AND fr.company_id = ? AND fr.reviewer_user_id = ? AND fr.status = 'PENDING'
                 ORDER BY fr.due_date ASC`,
                [ctx.organizationId, ctx.companyId, ctx.userId]
            ),
            db.execute(
                `SELECT ci.*, emp.name AS employee_name, mgr.name AS manager_name
                 FROM perf_one_on_one_checkins ci
                 JOIN users emp ON emp.id = ci.employee_id
                 JOIN users mgr ON mgr.id = ci.manager_id
                 WHERE ci.organization_id = ? AND ci.company_id = ?
                   AND (ci.employee_id = ? OR ci.manager_id = ?)
                 ORDER BY ci.scheduled_at DESC LIMIT 6`,
                [ctx.organizationId, ctx.companyId, ctx.userId, ctx.userId]
            ),
            db.execute(
                `SELECT fe.*, auth.name AS author_name, c.name AS cycle_name, c.status AS cycle_status, c.disclosure_timing
                 FROM perf_feedback_entries fe
                 LEFT JOIN users auth ON auth.id = fe.author_user_id
                 LEFT JOIN perf_review_cycles c ON c.id = fe.cycle_id
                 WHERE fe.organization_id = ? AND fe.company_id = ? AND fe.subject_user_id = ?
                 ORDER BY fe.created_at DESC LIMIT 20`,
                [ctx.organizationId, ctx.companyId, ctx.userId]
            ),
            managedIds.length > 0 && (perms.isAdmin || perms.performance_reviews.read)
                ? db.execute(
                      `SELECT r.id, r.status, r.employee_id, u.name AS employee_name, c.name AS cycle_name
                       FROM perf_reviews r
                       JOIN users u ON u.id = r.employee_id
                       JOIN perf_review_cycles c ON c.id = r.cycle_id
                       WHERE r.organization_id = ? AND r.company_id = ?
                         AND r.employee_id IN (${managedIds.map(() => "?").join(",")})
                         AND r.status IN ('SELF_SUBMITTED', 'MANAGER_IN_PROGRESS')
                       ORDER BY r.updated_at DESC LIMIT 10`,
                      [ctx.organizationId, ctx.companyId, ...managedIds]
                  )
                : Promise.resolve([[]])
        ]);

        const totalWeight = myGoals.reduce((s, g) => s + Math.max(0, Number(g.weight_pct || 0)), 0);
        const overallGoalProgress = myGoals.length
            ? totalWeight > 0
                ? Number(
                      (
                          myGoals.reduce((s, g) => s + Number(g.progress_pct || 0) * Math.max(0, Number(g.weight_pct || 0)), 0) /
                          totalWeight
                      ).toFixed(1)
                  )
                : Number((myGoals.reduce((s, g) => s + Number(g.progress_pct || 0), 0) / myGoals.length).toFixed(1))
            : 0;

        const [policyRows] = await db.execute(
            "SELECT min_anonymous_responses FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [ctx.organizationId, ctx.companyId]
        );
        const minAnon = policyRows[0]?.min_anonymous_responses || 3;

        const latestReleased = myReviews.some((r) => Boolean(r.released_to_employee));
        const feedbackSummary = redactPeerFeedbackList({
            entries: recentFeedback,
            viewerUserId: ctx.userId,
            isHrAdmin: perms.isAdmin || perms.performance_admin.read,
            isManagerOfSubject: false,
            minAnonymousResponses: minAnon,
            cycleStatus: activeCycles[0]?.status || "ACTIVE",
            reviewReleased: latestReleased
        });

        const safeCheckins = upcomingCheckins.map((c) => {
            const copy = {
                ...c,
                employee_talking_points_json: safeJsonParse(c.employee_talking_points_json, []),
                action_items_json: safeJsonParse(c.action_items_json, [])
            };
            if (Number(c.employee_id) === ctx.userId && Number(c.manager_id) !== ctx.userId && !perms.isAdmin) {
                delete copy.private_manager_notes;
            }
            return copy;
        });

        res.json({
            success: true,
            data: {
                overallGoalProgress,
                goalsSummary: {
                    total: myGoals.length,
                    onTrack: myGoals.filter((g) => g.status === "ON_TRACK" || g.status === "COMPLETED").length,
                    atRisk: myGoals.filter((g) => g.status === "AT_RISK" || g.status === "BEHIND").length
                },
                activeCycles,
                myGoals: myGoals.slice(0, 6),
                myReviews: myReviews.map((r) =>
                    redactReviewForViewer(r, {
                        userId: ctx.userId,
                        isHrAdmin: perms.isAdmin || perms.performance_admin.read,
                        isAssignedManager: Number(r.manager_id) === ctx.userId
                    })
                ),
                pendingPeerRequests,
                teamReviewQueue: teamReviews,
                checkins: safeCheckins,
                recentFeedback: feedbackSummary.entries.slice(0, 5),
                withheldFeedbackCount: feedbackSummary.withheldForPrivacyCount
            }
        });
    } catch (err) {
        console.error("[Performance] getDashboard error:", err);
        res.status(500).json({ success: false, message: "Failed to load performance dashboard." });
    }
};

// ─── 1:1 CHECK-INS ────────────────────────────────────────────────────────────

exports.listCheckins = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const managedIds = await getManagedUserIds(ctx.userId, ctx.organizationId, ctx.companyId);
        const scope = req.query.scope || "all";

        let where = "ci.organization_id = ? AND ci.company_id = ?";
        const params = [ctx.organizationId, ctx.companyId];

        if (!perms.isAdmin && !perms.performance_admin.read) {
            const allowedIds = Array.from(new Set([ctx.userId, ...managedIds]));
            where += ` AND (ci.employee_id IN (${allowedIds.map(() => "?").join(",")}) OR ci.manager_id = ?)`;
            params.push(...allowedIds, ctx.userId);
        }
        if (scope === "mine") {
            where += " AND (ci.employee_id = ? OR ci.manager_id = ?)";
            params.push(ctx.userId, ctx.userId);
        }

        const [rows] = await db.execute(
            `SELECT ci.*, emp.name AS employee_name, mgr.name AS manager_name
             FROM perf_one_on_one_checkins ci
             JOIN users emp ON emp.id = ci.employee_id
             JOIN users mgr ON mgr.id = ci.manager_id
             WHERE ${where}
             ORDER BY ci.scheduled_at DESC`,
            params
        );

        const data = rows.map((c) => {
            const copy = {
                ...c,
                employee_talking_points_json: safeJsonParse(c.employee_talking_points_json, []),
                action_items_json: safeJsonParse(c.action_items_json, [])
            };
            if (Number(c.manager_id) !== ctx.userId && !perms.isAdmin && !perms.performance_admin.read) {
                delete copy.private_manager_notes;
            }
            return copy;
        });

        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] listCheckins error:", err);
        res.status(500).json({ success: false, message: "Failed to load 1:1 check-ins." });
    }
};

exports.createCheckin = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            employee_id,
            manager_id,
            scheduled_at,
            employee_talking_points_json,
            manager_notes,
            private_manager_notes,
            action_items_json,
            mood_score,
            status = "SCHEDULED"
        } = req.body;

        const targetEmployeeId = Number(employee_id || ctx.userId);
        let resolvedManagerId = manager_id ? Number(manager_id) : null;
        if (!resolvedManagerId) {
            const [uRows] = await db.execute("SELECT manager_id FROM users WHERE id = ?", [targetEmployeeId]);
            resolvedManagerId = uRows[0]?.manager_id || ctx.userId;
        }
        if (!scheduled_at) {
            return res.status(400).json({ success: false, message: "scheduled_at is required." });
        }

        const isMgr = Number(resolvedManagerId) === ctx.userId;
        const [result] = await db.execute(
            `INSERT INTO perf_one_on_one_checkins (
                organization_id, company_id, employee_id, manager_id, scheduled_at, status,
                employee_talking_points_json, manager_notes, private_manager_notes, action_items_json, mood_score
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                targetEmployeeId,
                resolvedManagerId,
                scheduled_at,
                status,
                JSON.stringify(employee_talking_points_json || []),
                manager_notes || null,
                isMgr ? private_manager_notes || null : null,
                JSON.stringify(action_items_json || []),
                mood_score ? Number(mood_score) : null
            ]
        );

        const notifyTarget = targetEmployeeId === ctx.userId ? resolvedManagerId : targetEmployeeId;
        if (notifyTarget && notifyTarget !== ctx.userId) {
            await sendPerfNotification({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                userId: notifyTarget,
                type: "performance_checkin",
                title: "1:1 Performance Check-in Scheduled",
                message: `A 1:1 check-in was scheduled for ${String(scheduled_at).slice(0, 16).replace("T", " ")}.`,
                sourceId: result.insertId,
                deepLink: "/performance"
            });
        }

        res.status(201).json({ success: true, id: result.insertId, message: "1:1 check-in created." });
    } catch (err) {
        console.error("[Performance] createCheckin error:", err);
        res.status(500).json({ success: false, message: "Failed to create check-in." });
    }
};

exports.updateCheckin = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_one_on_one_checkins WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Check-in not found." });
        const ci = rows[0];

        const isEmp = Number(ci.employee_id) === ctx.userId;
        const isMgr = Number(ci.manager_id) === ctx.userId || perms.isAdmin;
        if (!isEmp && !isMgr) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const {
            scheduled_at,
            status,
            employee_talking_points_json,
            manager_notes,
            private_manager_notes,
            action_items_json,
            mood_score
        } = req.body;

        await db.execute(
            `UPDATE perf_one_on_one_checkins
             SET scheduled_at = ?, status = ?, employee_talking_points_json = ?,
                 manager_notes = ?, private_manager_notes = ?, action_items_json = ?, mood_score = ?
             WHERE id = ?`,
            [
                scheduled_at || ci.scheduled_at,
                status || ci.status,
                JSON.stringify(employee_talking_points_json ?? safeJsonParse(ci.employee_talking_points_json, [])),
                isMgr ? (manager_notes !== undefined ? manager_notes : ci.manager_notes) : ci.manager_notes,
                isMgr ? (private_manager_notes !== undefined ? private_manager_notes : ci.private_manager_notes) : ci.private_manager_notes,
                JSON.stringify(action_items_json ?? safeJsonParse(ci.action_items_json, [])),
                mood_score !== undefined ? (mood_score ? Number(mood_score) : null) : ci.mood_score,
                ci.id
            ]
        );

        res.json({ success: true, message: "Check-in updated." });
    } catch (err) {
        console.error("[Performance] updateCheckin error:", err);
        res.status(500).json({ success: false, message: "Failed to update check-in." });
    }
};

// ─── KPI LIBRARY ──────────────────────────────────────────────────────────────

exports.listKpis = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const includeInactive = req.query.includeInactive === "true";

        const [rows] = await db.execute(
            `SELECT k.*, d.department_name
             FROM perf_kpi_library k
             LEFT JOIN departments d ON d.id = k.department_id
             WHERE k.organization_id = ? AND k.company_id = ?
               ${includeInactive ? "" : "AND k.is_active = 1"}
             ORDER BY k.category ASC, k.name ASC`,
            [ctx.organizationId, ctx.companyId]
        );
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error("[Performance] listKpis error:", err);
        res.status(500).json({ success: false, message: "Failed to fetch KPI library." });
    }
};

exports.createKpi = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            code, name, description, category = "Delivery", department_id = null,
            unit_type = "PERCENT", direction = "HIGHER_IS_BETTER",
            default_target = 100, calculation_formula = null, data_source = "MANUAL"
        } = req.body;

        if (!code || !name) {
            return res.status(400).json({ success: false, message: "KPI code and name are required." });
        }

        const [result] = await db.execute(
            `INSERT INTO perf_kpi_library (
                organization_id, company_id, code, name, description, category, department_id,
                unit_type, direction, default_target, calculation_formula, data_source, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId, ctx.companyId, code.trim(), name.trim(), description || null,
                category, department_id ? Number(department_id) : null, unit_type, direction,
                Number(default_target), calculation_formula || null, data_source, ctx.userId
            ]
        );
        res.status(201).json({ success: true, id: result.insertId, message: "KPI created." });
    } catch (err) {
        console.error("[Performance] createKpi error:", err);
        res.status(500).json({ success: false, message: "Failed to create KPI." });
    }
};

exports.updateKpi = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [existing] = await db.execute(
            "SELECT * FROM perf_kpi_library WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!existing.length) return res.status(404).json({ success: false, message: "KPI not found." });
        const k = existing[0];
        const b = req.body;

        await db.execute(
            `UPDATE perf_kpi_library
             SET code = ?, name = ?, description = ?, category = ?, department_id = ?,
                 unit_type = ?, direction = ?, default_target = ?, calculation_formula = ?,
                 data_source = ?, is_active = ?
             WHERE id = ?`,
            [
                b.code ?? k.code,
                b.name ?? k.name,
                b.description !== undefined ? b.description : k.description,
                b.category ?? k.category,
                b.department_id !== undefined ? (b.department_id ? Number(b.department_id) : null) : k.department_id,
                b.unit_type ?? k.unit_type,
                b.direction ?? k.direction,
                b.default_target !== undefined ? Number(b.default_target) : k.default_target,
                b.calculation_formula !== undefined ? b.calculation_formula : k.calculation_formula,
                b.data_source ?? k.data_source,
                b.is_active !== undefined ? (b.is_active ? 1 : 0) : k.is_active,
                k.id
            ]
        );
        res.json({ success: true, message: "KPI updated." });
    } catch (err) {
        console.error("[Performance] updateKpi error:", err);
        res.status(500).json({ success: false, message: "Failed to update KPI." });
    }
};

exports.deleteKpi = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await db.execute(
            "UPDATE perf_kpi_library SET is_active = 0 WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        res.json({ success: true, message: "KPI archived." });
    } catch (err) {
        console.error("[Performance] deleteKpi error:", err);
        res.status(500).json({ success: false, message: "Failed to archive KPI." });
    }
};

exports.syncKpiGoals = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const count = await syncOperationalKpiGoals({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId
        });
        res.json({ success: true, updatedCount: count, message: `Synchronized ${count} KPI-backed goal(s) from Tasks, Timesheets & Tickets.` });
    } catch (err) {
        console.error("[Performance] syncKpiGoals error:", err);
        res.status(500).json({ success: false, message: "Failed to sync operational KPIs." });
    }
};

// ─── GOALS & OKRs ─────────────────────────────────────────────────────────────

exports.listGoals = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const managedIds = await getManagedUserIds(ctx.userId, ctx.organizationId, ctx.companyId);
        const { period, departmentId, ownerId, status } = req.query;

        const where = ["g.organization_id = ?", "g.company_id = ?"];
        const params = [ctx.organizationId, ctx.companyId];

        if (period) {
            where.push("g.period_label = ?");
            params.push(period);
        }
        if (departmentId) {
            where.push("g.department_id = ?");
            params.push(Number(departmentId));
        }
        if (ownerId) {
            where.push("g.owner_user_id = ?");
            params.push(Number(ownerId));
        }
        if (status) {
            where.push("g.status = ?");
            params.push(status);
        }

        const [rows] = await db.execute(
            `SELECT g.*, u.name AS owner_name, u.designation AS owner_designation, u.department_id AS owner_dept_id,
                    d.department_name, k.name AS kpi_name, k.code AS kpi_code, k.direction AS kpi_direction,
                    k.data_source AS kpi_data_source
             FROM perf_goals g
             JOIN users u ON u.id = g.owner_user_id
             LEFT JOIN departments d ON d.id = g.department_id
             LEFT JOIN perf_kpi_library k ON k.id = g.kpi_id
             WHERE ${where.join(" AND ")}
             ORDER BY COALESCE(g.parent_goal_id, 0) ASC, g.created_at DESC`,
            params
        );

        const [meRows] = await db.execute("SELECT department_id FROM users WHERE id = ?", [ctx.userId]);
        const myDeptId = meRows[0]?.department_id;

        // Enforce visibility rules on PRIVATE / DEPARTMENT goals
        const visible = rows.filter((g) => {
            if (perms.isAdmin || perms.performance_admin.read) return true;
            if (Number(g.owner_user_id) === ctx.userId) return true;
            if (managedIds.includes(Number(g.owner_user_id))) return true;
            if (g.visibility === "PUBLIC") return true;
            if (g.visibility === "DEPARTMENT" && myDeptId && Number(g.department_id) === Number(myDeptId)) return true;
            return false;
        });

        res.json({ success: true, data: visible });
    } catch (err) {
        console.error("[Performance] listGoals error:", err);
        res.status(500).json({ success: false, message: "Failed to fetch goals." });
    }
};

exports.createGoal = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const {
            parent_goal_id = null,
            goal_type = "OBJECTIVE",
            title,
            description = null,
            owner_user_id,
            department_id = null,
            kpi_id = null,
            period_label = "2026-Q4",
            start_date = null,
            end_date = null,
            metric_unit = "%",
            baseline_value = 0,
            target_value = 100,
            current_value = 0,
            weight_pct = 100,
            status = "ON_TRACK",
            visibility = "PUBLIC"
        } = req.body;

        if (!title) return res.status(400).json({ success: false, message: "Goal title is required." });
        const ownerId = Number(owner_user_id || ctx.userId);
        if (ownerId !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, ownerId))) {
            return res.status(403).json({ success: false, message: "You can only assign goals to yourself or direct reports." });
        }

        let direction = "HIGHER_IS_BETTER";
        if (kpi_id) {
            const [kRows] = await db.execute("SELECT direction FROM perf_kpi_library WHERE id = ?", [kpi_id]);
            if (kRows[0]?.direction) direction = kRows[0].direction;
        }

        const progressPct = computeMetricProgress({
            baselineValue: baseline_value,
            targetValue: target_value,
            currentValue: current_value,
            direction
        });

        const [result] = await db.execute(
            `INSERT INTO perf_goals (
                organization_id, company_id, parent_goal_id, goal_type, title, description,
                owner_user_id, department_id, kpi_id, period_label, start_date, end_date,
                metric_unit, baseline_value, target_value, current_value, progress_pct,
                weight_pct, status, visibility, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                parent_goal_id ? Number(parent_goal_id) : null,
                goal_type,
                title.trim(),
                description,
                ownerId,
                department_id ? Number(department_id) : null,
                kpi_id ? Number(kpi_id) : null,
                period_label,
                start_date || null,
                end_date || null,
                metric_unit,
                Number(baseline_value),
                Number(target_value),
                Number(current_value),
                progressPct,
                Number(weight_pct),
                status,
                visibility,
                ctx.userId
            ]
        );

        await rollupParentGoalProgress(result.insertId);
        res.status(201).json({ success: true, id: result.insertId, message: "Goal created." });
    } catch (err) {
        console.error("[Performance] createGoal error:", err);
        res.status(500).json({ success: false, message: "Failed to create goal." });
    }
};

exports.updateGoal = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_goals WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Goal not found." });
        const g = rows[0];

        if (Number(g.owner_user_id) !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, g.owner_user_id))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const b = req.body;
        const nextBase = b.baseline_value !== undefined ? Number(b.baseline_value) : Number(g.baseline_value);
        const nextTarget = b.target_value !== undefined ? Number(b.target_value) : Number(g.target_value);
        const nextCurr = b.current_value !== undefined ? Number(b.current_value) : Number(g.current_value);
        const nextKpiId = b.kpi_id !== undefined ? (b.kpi_id ? Number(b.kpi_id) : null) : g.kpi_id;

        let direction = "HIGHER_IS_BETTER";
        if (nextKpiId) {
            const [kRows] = await db.execute("SELECT direction FROM perf_kpi_library WHERE id = ?", [nextKpiId]);
            if (kRows[0]?.direction) direction = kRows[0].direction;
        }
        const nextProgress =
            b.progress_pct !== undefined
                ? Math.max(0, Math.min(100, Number(b.progress_pct)))
                : computeMetricProgress({ baselineValue: nextBase, targetValue: nextTarget, currentValue: nextCurr, direction });

        await db.execute(
            `UPDATE perf_goals
             SET parent_goal_id = ?, goal_type = ?, title = ?, description = ?, department_id = ?,
                 kpi_id = ?, period_label = ?, start_date = ?, end_date = ?, metric_unit = ?,
                 baseline_value = ?, target_value = ?, current_value = ?, progress_pct = ?,
                 weight_pct = ?, status = ?, visibility = ?
             WHERE id = ?`,
            [
                b.parent_goal_id !== undefined ? (b.parent_goal_id ? Number(b.parent_goal_id) : null) : g.parent_goal_id,
                b.goal_type ?? g.goal_type,
                b.title ? b.title.trim() : g.title,
                b.description !== undefined ? b.description : g.description,
                b.department_id !== undefined ? (b.department_id ? Number(b.department_id) : null) : g.department_id,
                nextKpiId,
                b.period_label ?? g.period_label,
                b.start_date !== undefined ? b.start_date || null : g.start_date,
                b.end_date !== undefined ? b.end_date || null : g.end_date,
                b.metric_unit ?? g.metric_unit,
                nextBase,
                nextTarget,
                nextCurr,
                nextProgress,
                b.weight_pct !== undefined ? Number(b.weight_pct) : g.weight_pct,
                b.status ?? g.status,
                b.visibility ?? g.visibility,
                g.id
            ]
        );

        await rollupParentGoalProgress(g.id);
        res.json({ success: true, message: "Goal updated." });
    } catch (err) {
        console.error("[Performance] updateGoal error:", err);
        res.status(500).json({ success: false, message: "Failed to update goal." });
    }
};

exports.addGoalCheckin = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            `SELECT g.*, k.direction AS kpi_direction
             FROM perf_goals g
             LEFT JOIN perf_kpi_library k ON k.id = g.kpi_id
             WHERE g.id = ? AND g.organization_id = ? AND g.company_id = ?`,
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Goal not found." });
        const g = rows[0];

        if (Number(g.owner_user_id) !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, g.owner_user_id))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const { new_value, progress_pct, confidence_level = "HIGH", status, note = "" } = req.body;
        const nextVal = new_value !== undefined ? Number(new_value) : Number(g.current_value);
        const computedPct =
            progress_pct !== undefined
                ? Math.max(0, Math.min(100, Number(progress_pct)))
                : computeMetricProgress({
                      baselineValue: g.baseline_value,
                      targetValue: g.target_value,
                      currentValue: nextVal,
                      direction: g.kpi_direction || "HIGHER_IS_BETTER"
                  });

        const nextStatus = status || (computedPct >= 100 ? "COMPLETED" : g.status);

        await db.execute(
            `INSERT INTO perf_goal_checkins (goal_id, user_id, previous_value, new_value, progress_pct, confidence_level, note)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [g.id, ctx.userId, g.current_value, nextVal, computedPct, confidence_level, note]
        );

        await db.execute(
            "UPDATE perf_goals SET current_value = ?, progress_pct = ?, status = ? WHERE id = ?",
            [nextVal, computedPct, nextStatus, g.id]
        );

        await rollupParentGoalProgress(g.id);
        res.json({ success: true, progress_pct: computedPct, message: "Goal check-in recorded." });
    } catch (err) {
        console.error("[Performance] addGoalCheckin error:", err);
        res.status(500).json({ success: false, message: "Failed to record check-in." });
    }
};

exports.getGoalCheckins = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT gc.*, u.name AS author_name
             FROM perf_goal_checkins gc
             JOIN perf_goals g ON g.id = gc.goal_id
             JOIN users u ON u.id = gc.user_id
             WHERE gc.goal_id = ? AND g.organization_id = ? AND g.company_id = ?
             ORDER BY gc.created_at DESC`,
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error("[Performance] getGoalCheckins error:", err);
        res.status(500).json({ success: false, message: "Failed to fetch goal check-ins." });
    }
};

exports.deleteGoal = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_goals WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Goal not found." });
        if (Number(rows[0].owner_user_id) !== ctx.userId && !perms.isAdmin && !perms.performance_admin.delete) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        const parentId = rows[0].parent_goal_id;
        await db.execute("DELETE FROM perf_goals WHERE id = ?", [rows[0].id]);
        if (parentId) {
            await rollupParentGoalProgress(parentId);
        }
        res.json({ success: true, message: "Goal deleted." });
    } catch (err) {
        console.error("[Performance] deleteGoal error:", err);
        res.status(500).json({ success: false, message: "Failed to delete goal." });
    }
};

// ─── POLICIES, TEMPLATES & REVIEW CYCLES ──────────────────────────────────────

exports.getPolicy = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const [rows] = await db.execute(
            "SELECT * FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [ctx.organizationId, ctx.companyId]
        );
        res.json({ success: true, data: rows[0] || null });
    } catch (err) {
        console.error("[Performance] getPolicy error:", err);
        res.status(500).json({ success: false, message: "Failed to load retention & access policy." });
    }
};

exports.updatePolicy = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const [beforeRows] = await db.execute(
            "SELECT * FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [ctx.organizationId, ctx.companyId]
        );
        const b = req.body;
        const p = beforeRows[0];

        await db.execute(
            `UPDATE perf_policies
             SET default_anonymity_mode = ?, min_anonymous_responses = ?, default_disclosure_timing = ?,
                 retention_months = ?, post_retention_action = ?, allow_employee_export = ?,
                 require_employee_acknowledgement = ?, former_employee_access_days = ?,
                 hide_calibration_notes_from_employee = ?, updated_by = ?
             WHERE id = ?`,
            [
                b.default_anonymity_mode ?? p.default_anonymity_mode,
                Math.max(1, Number(b.min_anonymous_responses ?? p.min_anonymous_responses)),
                b.default_disclosure_timing ?? p.default_disclosure_timing,
                Math.max(1, Number(b.retention_months ?? p.retention_months)),
                b.post_retention_action ?? p.post_retention_action,
                b.allow_employee_export !== undefined ? (b.allow_employee_export ? 1 : 0) : p.allow_employee_export,
                b.require_employee_acknowledgement !== undefined
                    ? b.require_employee_acknowledgement ? 1 : 0
                    : p.require_employee_acknowledgement,
                Math.max(0, Number(b.former_employee_access_days ?? p.former_employee_access_days)),
                1, // Always enforce hiding HR calibration notes from employees
                ctx.userId,
                p.id
            ]
        );

        await createAuditLog(
            ctx.userId,
            ctx.username,
            ctx.deviceId,
            "performance_policy",
            "UPDATE",
            p,
            b,
            null,
            ctx.companyId
        );

        res.json({ success: true, message: "Retention & employee access policy updated." });
    } catch (err) {
        console.error("[Performance] updatePolicy error:", err);
        res.status(500).json({ success: false, message: "Failed to update policy." });
    }
};

exports.runRetentionNow = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const result = await runRetentionSweep({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            actorUsername: ctx.username,
            deviceId: ctx.deviceId
        });
        res.json({ success: true, data: result, message: `Retention sweep completed (${result.processed} record(s) processed).` });
    } catch (err) {
        console.error("[Performance] runRetentionNow error:", err);
        res.status(500).json({ success: false, message: "Failed to execute retention sweep." });
    }
};

exports.listTemplates = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const [rows] = await db.execute(
            "SELECT * FROM perf_review_templates WHERE organization_id = ? AND company_id = ? ORDER BY created_at DESC",
            [ctx.organizationId, ctx.companyId]
        );
        const data = rows.map((r) => ({
            ...r,
            rating_scale_json: safeJsonParse(r.rating_scale_json, []),
            sections_json: safeJsonParse(r.sections_json, [])
        }));
        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] listTemplates error:", err);
        res.status(500).json({ success: false, message: "Failed to list review templates." });
    }
};

exports.createTemplate = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            name, description = "", rating_scale_json, sections_json,
            allow_self_assessment = true, allow_peer_feedback = true
        } = req.body;
        if (!name || !Array.isArray(sections_json) || sections_json.length === 0) {
            return res.status(400).json({ success: false, message: "Template name and sections are required." });
        }
        const totalWeight = sections_json.reduce((s, sec) => s + Number(sec.weight || 0), 0);
        if (Math.round(totalWeight) !== 100) {
            return res.status(400).json({ success: false, message: "Section weights must sum to 100%." });
        }

        const [result] = await db.execute(
            `INSERT INTO perf_review_templates (
                organization_id, company_id, name, description, rating_scale_json, sections_json,
                allow_self_assessment, allow_peer_feedback, is_active, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
            [
                ctx.organizationId, ctx.companyId, name.trim(), description,
                JSON.stringify(rating_scale_json || []), JSON.stringify(sections_json),
                allow_self_assessment ? 1 : 0, allow_peer_feedback ? 1 : 0, ctx.userId
            ]
        );
        res.status(201).json({ success: true, id: result.insertId, message: "Review template created." });
    } catch (err) {
        console.error("[Performance] createTemplate error:", err);
        res.status(500).json({ success: false, message: "Failed to create template." });
    }
};

exports.updateTemplate = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_review_templates WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Template not found." });
        const t = rows[0];
        const b = req.body;

        const nextSections = b.sections_json || safeJsonParse(t.sections_json, []);
        const totalWeight = nextSections.reduce((s, sec) => s + Number(sec.weight || 0), 0);
        if (Math.round(totalWeight) !== 100) {
            return res.status(400).json({ success: false, message: "Section weights must sum to 100%." });
        }

        await db.execute(
            `UPDATE perf_review_templates
             SET name = ?, description = ?, rating_scale_json = ?, sections_json = ?,
                 allow_self_assessment = ?, allow_peer_feedback = ?, is_active = ?
             WHERE id = ?`,
            [
                b.name ?? t.name,
                b.description !== undefined ? b.description : t.description,
                JSON.stringify(b.rating_scale_json ?? safeJsonParse(t.rating_scale_json, [])),
                JSON.stringify(nextSections),
                b.allow_self_assessment !== undefined ? (b.allow_self_assessment ? 1 : 0) : t.allow_self_assessment,
                b.allow_peer_feedback !== undefined ? (b.allow_peer_feedback ? 1 : 0) : t.allow_peer_feedback,
                b.is_active !== undefined ? (b.is_active ? 1 : 0) : t.is_active,
                t.id
            ]
        );
        res.json({ success: true, message: "Review template updated." });
    } catch (err) {
        console.error("[Performance] updateTemplate error:", err);
        res.status(500).json({ success: false, message: "Failed to update template." });
    }
};

exports.listCycles = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT c.*, t.name AS template_name,
                    (SELECT COUNT(*) FROM perf_reviews r WHERE r.cycle_id = c.id) AS total_participants,
                    (SELECT COUNT(*) FROM perf_reviews r WHERE r.cycle_id = c.id AND r.released_to_employee = 1) AS released_count
             FROM perf_review_cycles c
             LEFT JOIN perf_review_templates t ON t.id = c.template_id
             WHERE c.organization_id = ? AND c.company_id = ?
             ORDER BY c.start_date DESC`,
            [ctx.organizationId, ctx.companyId]
        );
        const data = rows.map((c) => ({
            ...c,
            scope_department_ids_json: safeJsonParse(c.scope_department_ids_json, [])
        }));
        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] listCycles error:", err);
        res.status(500).json({ success: false, message: "Failed to load review cycles." });
    }
};

exports.createCycle = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const [policyRows] = await db.execute(
            "SELECT * FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [ctx.organizationId, ctx.companyId]
        );
        const policy = policyRows[0] || {};
        const b = req.body;

        if (!b.name || !b.start_date || !b.end_date) {
            return res.status(400).json({ success: false, message: "Cycle name, start_date, and end_date are required." });
        }

        const [result] = await db.execute(
            `INSERT INTO perf_review_cycles (
                organization_id, company_id, name, cycle_type, template_id, scope_type, scope_department_ids_json,
                start_date, end_date, self_review_deadline, peer_feedback_deadline, manager_review_deadline,
                calibration_deadline, anonymity_mode, min_anonymous_responses, disclosure_timing, status, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                b.name.trim(),
                b.cycle_type || "QUARTERLY",
                b.template_id ? Number(b.template_id) : null,
                b.scope_type || "COMPANY",
                JSON.stringify(b.scope_department_ids_json || []),
                b.start_date,
                b.end_date,
                b.self_review_deadline || null,
                b.peer_feedback_deadline || null,
                b.manager_review_deadline || null,
                b.calibration_deadline || null,
                b.anonymity_mode || policy.default_anonymity_mode || "ANONYMOUS_TO_SUBJECT",
                Number(b.min_anonymous_responses || policy.min_anonymous_responses || 3),
                b.disclosure_timing || policy.default_disclosure_timing || "ON_MANAGER_RELEASE",
                ctx.userId
            ]
        );

        res.status(201).json({ success: true, id: result.insertId, message: "Review cycle created in DRAFT." });
    } catch (err) {
        console.error("[Performance] createCycle error:", err);
        res.status(500).json({ success: false, message: "Failed to create review cycle." });
    }
};

exports.updateCycle = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_review_cycles WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review cycle not found." });
        const c = rows[0];
        const b = req.body;

        await db.execute(
            `UPDATE perf_review_cycles
             SET name = ?, cycle_type = ?, template_id = ?, scope_type = ?, scope_department_ids_json = ?,
                 start_date = ?, end_date = ?, self_review_deadline = ?, peer_feedback_deadline = ?,
                 manager_review_deadline = ?, calibration_deadline = ?, anonymity_mode = ?,
                 min_anonymous_responses = ?, disclosure_timing = ?, status = ?
             WHERE id = ?`,
            [
                b.name ?? c.name,
                b.cycle_type ?? c.cycle_type,
                b.template_id !== undefined ? (b.template_id ? Number(b.template_id) : null) : c.template_id,
                b.scope_type ?? c.scope_type,
                JSON.stringify(b.scope_department_ids_json ?? safeJsonParse(c.scope_department_ids_json, [])),
                b.start_date ?? c.start_date,
                b.end_date ?? c.end_date,
                b.self_review_deadline !== undefined ? b.self_review_deadline || null : c.self_review_deadline,
                b.peer_feedback_deadline !== undefined ? b.peer_feedback_deadline || null : c.peer_feedback_deadline,
                b.manager_review_deadline !== undefined ? b.manager_review_deadline || null : c.manager_review_deadline,
                b.calibration_deadline !== undefined ? b.calibration_deadline || null : c.calibration_deadline,
                b.anonymity_mode ?? c.anonymity_mode,
                b.min_anonymous_responses !== undefined ? Number(b.min_anonymous_responses) : c.min_anonymous_responses,
                b.disclosure_timing ?? c.disclosure_timing,
                b.status ?? c.status,
                c.id
            ]
        );
        res.json({ success: true, message: "Review cycle updated." });
    } catch (err) {
        console.error("[Performance] updateCycle error:", err);
        res.status(500).json({ success: false, message: "Failed to update cycle." });
    }
};

exports.launchCycle = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_review_cycles WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review cycle not found." });
        const cycle = rows[0];

        const [policyRows] = await db.execute(
            "SELECT retention_months FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [ctx.organizationId, ctx.companyId]
        );
        const retentionMonths = Number(policyRows[0]?.retention_months || 60);
        const retainedDate = new Date(cycle.end_date || Date.now());
        retainedDate.setMonth(retainedDate.getMonth() + retentionMonths);
        const retainedUntil = retainedDate.toISOString().slice(0, 10);

        const deptIds = safeJsonParse(cycle.scope_department_ids_json, []);
        let empQuery = `
            SELECT id, manager_id, department_id
            FROM users
            WHERE organization_id = ? AND (company_id = ? OR company_id IS NULL) AND active = 1
        `;
        const empParams = [ctx.organizationId, ctx.companyId];
        if (cycle.scope_type === "DEPARTMENTS" && Array.isArray(deptIds) && deptIds.length > 0) {
            empQuery += ` AND department_id IN (${deptIds.map(() => "?").join(",")})`;
            empParams.push(...deptIds.map(Number));
        }

        const [employees] = await db.execute(empQuery, empParams);
        let createdCount = 0;

        for (const emp of employees) {
            const [ins] = await db.execute(
                `INSERT IGNORE INTO perf_reviews (
                    organization_id, company_id, cycle_id, employee_id, manager_id, department_id, status, retained_until
                ) VALUES (?, ?, ?, ?, ?, ?, 'NOT_STARTED', ?)`,
                [ctx.organizationId, ctx.companyId, cycle.id, emp.id, emp.manager_id || null, emp.department_id || null, retainedUntil]
            );
            if (ins.affectedRows > 0) {
                createdCount++;
                await sendPerfNotification({
                    organizationId: ctx.organizationId,
                    companyId: ctx.companyId,
                    userId: emp.id,
                    type: "performance_cycle",
                    title: `Performance Review Cycle Started: ${cycle.name}`,
                    message: "Please complete your self-assessment before the cycle deadline.",
                    sourceId: cycle.id,
                    deepLink: "/performance/self-assessment"
                });
            }
        }

        await db.execute("UPDATE perf_review_cycles SET status = 'ACTIVE' WHERE id = ?", [cycle.id]);
        await createAuditLog(
            ctx.userId,
            ctx.username,
            ctx.deviceId,
            "performance_cycle",
            "LAUNCH",
            { status: cycle.status },
            { status: "ACTIVE", participantsCreated: createdCount },
            null,
            ctx.companyId
        );

        res.json({ success: true, participantsCreated: createdCount, message: `Cycle launched for ${createdCount} employee(s).` });
    } catch (err) {
        console.error("[Performance] launchCycle error:", err);
        res.status(500).json({ success: false, message: "Failed to launch cycle." });
    }
};

exports.releaseCycle = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_review_cycles WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review cycle not found." });
        const cycle = rows[0];

        const [reviews] = await db.execute(
            "SELECT id, employee_id FROM perf_reviews WHERE cycle_id = ?",
            [cycle.id]
        );

        await db.execute(
            `UPDATE perf_reviews
             SET released_to_employee = 1,
                 released_at = COALESCE(released_at, NOW()),
                 status = CASE WHEN status = 'ACKNOWLEDGED' THEN 'ACKNOWLEDGED' ELSE 'RELEASED' END
             WHERE cycle_id = ?`,
            [cycle.id]
        );

        if (cycle.disclosure_timing === "ON_MANAGER_RELEASE" || cycle.disclosure_timing === "AFTER_CYCLE_LOCK") {
            await db.execute(
                "UPDATE perf_feedback_entries SET is_disclosed_to_subject = 1 WHERE cycle_id = ? AND visibility_scope = 'SUBJECT_AND_MANAGER'",
                [cycle.id]
            );
        }

        await db.execute("UPDATE perf_review_cycles SET status = 'RELEASED' WHERE id = ?", [cycle.id]);

        for (const rev of reviews) {
            await sendPerfNotification({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                userId: rev.employee_id,
                type: "performance_released",
                title: `Review Released: ${cycle.name}`,
                message: "Your performance review results are ready to view and acknowledge.",
                sourceId: rev.id,
                deepLink: `/performance/self-assessment/${rev.id}`
            });
        }

        await createAuditLog(
            ctx.userId,
            ctx.username,
            ctx.deviceId,
            "performance_cycle",
            "RELEASE",
            { status: cycle.status },
            { status: "RELEASED", reviewCount: reviews.length },
            null,
            ctx.companyId
        );

        res.json({ success: true, releasedCount: reviews.length, message: `Released ${reviews.length} review(s) to employees.` });
    } catch (err) {
        console.error("[Performance] releaseCycle error:", err);
        res.status(500).json({ success: false, message: "Failed to release cycle." });
    }
};

// ─── REVIEWS: SELF, MANAGER, CALIBRATION, ACKNOWLEDGEMENT ─────────────────────

exports.listMyReviews = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT r.*, c.name AS cycle_name, c.cycle_type, c.status AS cycle_status,
                    c.self_review_deadline, c.manager_review_deadline, c.template_id,
                    emp.name AS employee_name, emp.designation AS employee_designation, emp.employee_code,
                    mgr.name AS manager_name, d.department_name
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             JOIN users emp ON emp.id = r.employee_id
             LEFT JOIN users mgr ON mgr.id = r.manager_id
             LEFT JOIN departments d ON d.id = r.department_id
             WHERE r.organization_id = ? AND r.company_id = ? AND r.employee_id = ?
             ORDER BY c.end_date DESC`,
            [ctx.organizationId, ctx.companyId, ctx.userId]
        );
        const data = rows.map((r) =>
            redactReviewForViewer(r, { userId: ctx.userId, isHrAdmin: false, isAssignedManager: false })
        );
        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] listMyReviews error:", err);
        res.status(500).json({ success: false, message: "Failed to fetch your reviews." });
    }
};

exports.listTeamReviews = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const managedIds = await getManagedUserIds(ctx.userId, ctx.organizationId, ctx.companyId);
        const { cycleId, status } = req.query;

        const where = ["r.organization_id = ?", "r.company_id = ?"];
        const params = [ctx.organizationId, ctx.companyId];

        if (!perms.isAdmin && !perms.performance_admin.read) {
            if (managedIds.length === 0) {
                return res.json({ success: true, data: [] });
            }
            where.push(`(r.manager_id = ? OR r.employee_id IN (${managedIds.map(() => "?").join(",")}))`);
            params.push(ctx.userId, ...managedIds);
        }
        if (cycleId) {
            where.push("r.cycle_id = ?");
            params.push(Number(cycleId));
        }
        if (status) {
            where.push("r.status = ?");
            params.push(status);
        }

        const [rows] = await db.execute(
            `SELECT r.*, c.name AS cycle_name, c.cycle_type, c.status AS cycle_status,
                    c.self_review_deadline, c.manager_review_deadline,
                    emp.name AS employee_name, emp.designation AS employee_designation, emp.employee_code,
                    mgr.name AS manager_name, d.department_name
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             JOIN users emp ON emp.id = r.employee_id
             LEFT JOIN users mgr ON mgr.id = r.manager_id
             LEFT JOIN departments d ON d.id = r.department_id
             WHERE ${where.join(" AND ")}
             ORDER BY c.end_date DESC, emp.name ASC`,
            params
        );

        const isHrAdmin = perms.isAdmin || perms.performance_admin.read;
        const data = rows.map((r) =>
            redactReviewForViewer(r, {
                userId: ctx.userId,
                isHrAdmin,
                isAssignedManager: Number(r.manager_id) === ctx.userId || managedIds.includes(Number(r.employee_id))
            })
        );
        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] listTeamReviews error:", err);
        res.status(500).json({ success: false, message: "Failed to fetch team reviews." });
    }
};

exports.getReviewDetail = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);

        const [rows] = await db.execute(
            `SELECT r.*, c.name AS cycle_name, c.cycle_type, c.status AS cycle_status, c.template_id,
                    c.self_review_deadline, c.manager_review_deadline, c.anonymity_mode,
                    c.min_anonymous_responses, c.disclosure_timing, c.start_date, c.end_date,
                    emp.name AS employee_name, emp.designation AS employee_designation, emp.employee_code,
                    mgr.name AS manager_name, d.department_name
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             JOIN users emp ON emp.id = r.employee_id
             LEFT JOIN users mgr ON mgr.id = r.manager_id
             LEFT JOIN departments d ON d.id = r.department_id
             WHERE r.id = ? AND r.organization_id = ? AND r.company_id = ?`,
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review not found." });
        const rev = rows[0];

        const isHrAdmin = perms.isAdmin || perms.performance_admin.read;
        const isDirectMgr =
            Number(rev.manager_id) === ctx.userId ||
            (await isDirectOrDeptManager(ctx.userId, rev.employee_id, ctx.organizationId, ctx.companyId));
        const isSubject = Number(rev.employee_id) === ctx.userId;

        if (!isHrAdmin && !isDirectMgr && !isSubject) {
            return res.status(403).json({ success: false, message: "Access denied to sensitive performance review." });
        }

        const [[tplRows], [goalRows], [feedbackRows], [compRows], [policyRows]] = await Promise.all([
            rev.template_id
                ? db.execute("SELECT * FROM perf_review_templates WHERE id = ?", [rev.template_id])
                : db.execute(
                      "SELECT * FROM perf_review_templates WHERE organization_id = ? AND company_id = ? AND is_active = 1 LIMIT 1",
                      [ctx.organizationId, ctx.companyId]
                  ),
            db.execute(
                `SELECT id, title, goal_type, period_label, metric_unit, target_value, current_value, progress_pct, weight_pct, status
                 FROM perf_goals
                 WHERE organization_id = ? AND company_id = ? AND owner_user_id = ? AND status <> 'CANCELLED'
                 ORDER BY progress_pct DESC`,
                [ctx.organizationId, ctx.companyId, rev.employee_id]
            ),
            db.execute(
                `SELECT fe.*, auth.name AS author_name, fr.relationship_type, c.disclosure_timing
                 FROM perf_feedback_entries fe
                 LEFT JOIN users auth ON auth.id = fe.author_user_id
                 LEFT JOIN perf_feedback_requests fr ON fr.id = fe.request_id
                 LEFT JOIN perf_review_cycles c ON c.id = fe.cycle_id
                 WHERE fe.organization_id = ? AND fe.company_id = ?
                   AND fe.subject_user_id = ? AND (fe.cycle_id = ? OR fe.cycle_id IS NULL)
                 ORDER BY fe.created_at DESC`,
                [ctx.organizationId, ctx.companyId, rev.employee_id, rev.cycle_id]
            ),
            db.execute(
                "SELECT id, name, category, description FROM perf_competencies WHERE organization_id = ? AND company_id = ? AND is_active = 1",
                [ctx.organizationId, ctx.companyId]
            ),
            db.execute(
                "SELECT * FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
                [ctx.organizationId, ctx.companyId]
            )
        ]);

        const template = tplRows[0]
            ? {
                  ...tplRows[0],
                  rating_scale_json: safeJsonParse(tplRows[0].rating_scale_json, []),
                  sections_json: safeJsonParse(tplRows[0].sections_json, [])
              }
            : null;

        const feedbackSummary = redactPeerFeedbackList({
            entries: feedbackRows,
            viewerUserId: ctx.userId,
            isHrAdmin,
            isManagerOfSubject: isDirectMgr,
            minAnonymousResponses: rev.min_anonymous_responses || 3,
            cycleStatus: rev.cycle_status,
            reviewReleased: Boolean(rev.released_to_employee)
        });

        if (isHrAdmin || isDirectMgr) {
            await createAuditLog(
                ctx.userId,
                ctx.username,
                ctx.deviceId,
                "performance_review",
                "VIEW_SENSITIVE",
                null,
                { reviewId: rev.id, employeeId: rev.employee_id },
                null,
                ctx.companyId
            );
        }

        res.json({
            success: true,
            data: {
                review: redactReviewForViewer(rev, { userId: ctx.userId, isHrAdmin, isAssignedManager: isDirectMgr }),
                template,
                competencies: compRows,
                goals: goalRows,
                peerFeedback: feedbackSummary.entries,
                withheldFeedbackCount: feedbackSummary.withheldForPrivacyCount,
                policy: policyRows[0] || null
            }
        });
    } catch (err) {
        console.error("[Performance] getReviewDetail error:", err);
        res.status(500).json({ success: false, message: "Failed to load review details." });
    }
};

exports.saveSelfAssessment = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_reviews WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review not found." });
        const rev = rows[0];

        if (Number(rev.employee_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "You can only submit your own self-assessment." });
        }
        if (["RELEASED", "ACKNOWLEDGED"].includes(rev.status)) {
            return res.status(400).json({ success: false, message: "Cannot edit self-assessment after review release." });
        }

        const { self_ratings_json, self_summary = "", submit = false } = req.body;
        const nextStatus = submit
            ? "SELF_SUBMITTED"
            : rev.status === "NOT_STARTED"
                ? "SELF_IN_PROGRESS"
                : rev.status;

        await db.execute(
            `UPDATE perf_reviews
             SET self_ratings_json = ?, self_summary = ?, status = ?,
                 self_submitted_at = CASE WHEN ? = 1 THEN NOW() ELSE self_submitted_at END
             WHERE id = ?`,
            [JSON.stringify(self_ratings_json || {}), self_summary, nextStatus, submit ? 1 : 0, rev.id]
        );

        if (submit && rev.manager_id) {
            await sendPerfNotification({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                userId: rev.manager_id,
                type: "performance_self_submitted",
                title: "Self-Assessment Submitted",
                message: `${ctx.username} submitted their self-assessment for manager review.`,
                sourceId: rev.id,
                deepLink: `/performance/manager-review/${rev.id}`
            });
        }

        res.json({ success: true, status: nextStatus, message: submit ? "Self-assessment submitted." : "Draft saved." });
    } catch (err) {
        console.error("[Performance] saveSelfAssessment error:", err);
        res.status(500).json({ success: false, message: "Failed to save self-assessment." });
    }
};

exports.saveManagerReview = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            `SELECT r.*, c.template_id
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             WHERE r.id = ? AND r.organization_id = ? AND r.company_id = ?`,
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review not found." });
        const rev = rows[0];

        const isAssignedMgr =
            Number(rev.manager_id) === ctx.userId ||
            (await isDirectOrDeptManager(ctx.userId, rev.employee_id, ctx.organizationId, ctx.companyId));
        if (!perms.isAdmin && !perms.performance_admin.update && !isAssignedMgr) {
            return res.status(403).json({ success: false, message: "Access denied for manager evaluation." });
        }

        const {
            manager_ratings_json,
            manager_summary = "",
            private_manager_notes = "",
            submitToCalibration = false,
            releaseNow = false
        } = req.body;

        const [tplRows] = rev.template_id
            ? await db.execute("SELECT * FROM perf_review_templates WHERE id = ?", [rev.template_id])
            : await db.execute(
                  "SELECT * FROM perf_review_templates WHERE organization_id = ? AND company_id = ? AND is_active = 1 LIMIT 1",
                  [ctx.organizationId, ctx.companyId]
              );
        const { calculatedScore, ratingLabel } = computeReviewScore(tplRows[0], manager_ratings_json || {});

        let nextStatus = "MANAGER_IN_PROGRESS";
        let released = rev.released_to_employee ? 1 : 0;
        if (submitToCalibration) nextStatus = "CALIBRATION";
        if (releaseNow) {
            nextStatus = "RELEASED";
            released = 1;
        }

        await db.execute(
            `UPDATE perf_reviews
             SET manager_ratings_json = ?, manager_summary = ?, private_manager_notes = ?,
                 calculated_score = ?, final_rating_label = ?, status = ?,
                 released_to_employee = ?, released_at = CASE WHEN ? = 1 THEN COALESCE(released_at, NOW()) ELSE released_at END
             WHERE id = ?`,
            [
                JSON.stringify(manager_ratings_json || {}),
                manager_summary,
                private_manager_notes,
                calculatedScore,
                ratingLabel,
                nextStatus,
                released,
                released,
                rev.id
            ]
        );

        if (releaseNow) {
            await sendPerfNotification({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                userId: rev.employee_id,
                type: "performance_released",
                title: "Performance Review Released",
                message: "Your manager has released your performance review.",
                sourceId: rev.id,
                deepLink: `/performance/self-assessment/${rev.id}`
            });
        }

        res.json({
            success: true,
            calculated_score: calculatedScore,
            final_rating_label: ratingLabel,
            status: nextStatus,
            message: releaseNow ? "Review released to employee." : submitToCalibration ? "Submitted to calibration." : "Manager review saved."
        });
    } catch (err) {
        console.error("[Performance] saveManagerReview error:", err);
        res.status(500).json({ success: false, message: "Failed to save manager review." });
    }
};

exports.calibrateReview = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT r.*, c.template_id
             FROM perf_reviews r
             JOIN perf_review_cycles c ON c.id = r.cycle_id
             WHERE r.id = ? AND r.organization_id = ? AND r.company_id = ?`,
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review not found." });
        const rev = rows[0];

        const { calibrated_score, final_rating_label, hr_confidential_notes, legal_hold } = req.body;
        const [tplRows] = rev.template_id
            ? await db.execute("SELECT rating_scale_json FROM perf_review_templates WHERE id = ?", [rev.template_id])
            : [[]];
        const scale = safeJsonParse(tplRows[0]?.rating_scale_json, []);
        const resolvedScore = calibrated_score !== undefined && calibrated_score !== "" ? Number(calibrated_score) : rev.calibrated_score;
        const resolvedLabel = final_rating_label || mapScoreToLabel(resolvedScore, scale) || rev.final_rating_label;

        await db.execute(
            `UPDATE perf_reviews
             SET calibrated_score = ?, final_rating_label = ?, hr_confidential_notes = ?, legal_hold = ?
             WHERE id = ?`,
            [
                resolvedScore,
                resolvedLabel,
                hr_confidential_notes !== undefined ? hr_confidential_notes : rev.hr_confidential_notes,
                legal_hold !== undefined ? (legal_hold ? 1 : 0) : rev.legal_hold,
                rev.id
            ]
        );

        await createAuditLog(
            ctx.userId,
            ctx.username,
            ctx.deviceId,
            "performance_review",
            "CALIBRATION_OVERRIDE",
            { calculated_score: rev.calculated_score, calibrated_score: rev.calibrated_score, legal_hold: rev.legal_hold },
            { calibrated_score: resolvedScore, final_rating_label: resolvedLabel, legal_hold },
            null,
            ctx.companyId
        );

        res.json({ success: true, message: "Calibration & governance updated." });
    } catch (err) {
        console.error("[Performance] calibrateReview error:", err);
        res.status(500).json({ success: false, message: "Failed to calibrate review." });
    }
};

exports.acknowledgeReview = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_reviews WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Review not found." });
        const rev = rows[0];
        if (Number(rev.employee_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Only the reviewed employee can acknowledge." });
        }
        if (!rev.released_to_employee) {
            return res.status(400).json({ success: false, message: "Review has not been released yet." });
        }

        await db.execute(
            `UPDATE perf_reviews
             SET status = 'ACKNOWLEDGED', acknowledged_at = NOW(), employee_acknowledgement_comment = ?
             WHERE id = ?`,
            [req.body.comment || "", rev.id]
        );
        res.json({ success: true, message: "Review acknowledged." });
    } catch (err) {
        console.error("[Performance] acknowledgeReview error:", err);
        res.status(500).json({ success: false, message: "Failed to acknowledge review." });
    }
};

// ─── PEER & CONTINUOUS FEEDBACK ───────────────────────────────────────────────

exports.listFeedbackRequests = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT fr.*, subj.name AS subject_name, subj.designation AS subject_designation,
                    req_u.name AS requester_name, rev_u.name AS reviewer_name,
                    c.name AS cycle_name, c.min_anonymous_responses, c.disclosure_timing
             FROM perf_feedback_requests fr
             JOIN users subj ON subj.id = fr.subject_user_id
             JOIN users req_u ON req_u.id = fr.requester_user_id
             JOIN users rev_u ON rev_u.id = fr.reviewer_user_id
             LEFT JOIN perf_review_cycles c ON c.id = fr.cycle_id
             WHERE fr.organization_id = ? AND fr.company_id = ?
               AND (fr.reviewer_user_id = ? OR fr.requester_user_id = ? OR fr.subject_user_id = ?)
             ORDER BY fr.created_at DESC`,
            [ctx.organizationId, ctx.companyId, ctx.userId, ctx.userId, ctx.userId]
        );

        const incoming = rows.filter((r) => Number(r.reviewer_user_id) === ctx.userId);
        const outgoing = rows.filter((r) => Number(r.subject_user_id) === ctx.userId || Number(r.requester_user_id) === ctx.userId);

        res.json({ success: true, data: { incoming, outgoing } });
    } catch (err) {
        console.error("[Performance] listFeedbackRequests error:", err);
        res.status(500).json({ success: false, message: "Failed to fetch feedback requests." });
    }
};

exports.createFeedbackRequest = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            cycle_id = null,
            subject_user_id,
            reviewer_user_id,
            relationship_type = "PEER",
            anonymity_mode,
            due_date = null
        } = req.body;

        const subjectId = Number(subject_user_id || ctx.userId);
        const reviewerId = Number(reviewer_user_id);
        if (!reviewerId || reviewerId === subjectId) {
            return res.status(400).json({ success: false, message: "Select a valid peer reviewer distinct from the subject." });
        }

        let resolvedMode = anonymity_mode;
        if (!resolvedMode && cycle_id) {
            const [cRows] = await db.execute("SELECT anonymity_mode FROM perf_review_cycles WHERE id = ?", [cycle_id]);
            resolvedMode = cRows[0]?.anonymity_mode;
        }
        if (!resolvedMode) {
            const [pRows] = await db.execute(
                "SELECT default_anonymity_mode FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
                [ctx.organizationId, ctx.companyId]
            );
            resolvedMode = pRows[0]?.default_anonymity_mode || "ANONYMOUS_TO_SUBJECT";
        }

        const [result] = await db.execute(
            `INSERT INTO perf_feedback_requests (
                organization_id, company_id, cycle_id, subject_user_id, requester_user_id,
                reviewer_user_id, relationship_type, anonymity_mode, status, due_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
            [ctx.organizationId, ctx.companyId, cycle_id ? Number(cycle_id) : null, subjectId, ctx.userId, reviewerId, relationship_type, resolvedMode, due_date || null]
        );

        await sendPerfNotification({
            organizationId: ctx.organizationId,
            companyId: ctx.companyId,
            userId: reviewerId,
            type: "performance_feedback_request",
            title: "360° Peer Feedback Requested",
            message: "You have been asked to provide peer feedback.",
            sourceId: result.insertId,
            deepLink: "/performance/feedback"
        });

        res.status(201).json({ success: true, id: result.insertId, message: "Peer feedback request sent." });
    } catch (err) {
        console.error("[Performance] createFeedbackRequest error:", err);
        res.status(500).json({ success: false, message: "Failed to create feedback request." });
    }
};

exports.submitFeedbackRequest = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            `SELECT fr.*, c.disclosure_timing
             FROM perf_feedback_requests fr
             LEFT JOIN perf_review_cycles c ON c.id = fr.cycle_id
             WHERE fr.id = ? AND fr.organization_id = ? AND fr.company_id = ?`,
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Feedback request not found." });
        const fr = rows[0];

        if (Number(fr.reviewer_user_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Only the assigned reviewer can submit." });
        }
        if (fr.status !== "PENDING") {
            return res.status(400).json({ success: false, message: "This request has already been processed." });
        }

        const { ratings_json = {}, strengths = "", growth_areas = "" } = req.body;
        if (!strengths.trim() && !growth_areas.trim()) {
            return res.status(400).json({ success: false, message: "Please provide feedback comments." });
        }

        const immediateDisclose = fr.disclosure_timing === "IMMEDIATE_ON_SUBMIT" || !fr.cycle_id;

        await db.execute(
            `INSERT INTO perf_feedback_entries (
                organization_id, company_id, request_id, cycle_id, subject_user_id, author_user_id,
                feedback_type, anonymity_mode, visibility_scope, ratings_json, strengths, growth_areas, is_disclosed_to_subject
            ) VALUES (?, ?, ?, ?, ?, ?, 'PEER_360', ?, 'SUBJECT_AND_MANAGER', ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                fr.id,
                fr.cycle_id,
                fr.subject_user_id,
                ctx.userId,
                fr.anonymity_mode,
                JSON.stringify(ratings_json),
                strengths.trim(),
                growth_areas.trim(),
                immediateDisclose ? 1 : 0
            ]
        );

        await db.execute("UPDATE perf_feedback_requests SET status = 'SUBMITTED' WHERE id = ?", [fr.id]);
        res.json({ success: true, message: "Peer feedback submitted." });
    } catch (err) {
        console.error("[Performance] submitFeedbackRequest error:", err);
        res.status(500).json({ success: false, message: "Failed to submit feedback." });
    }
};

exports.declineFeedbackRequest = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_feedback_requests WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Request not found." });
        if (Number(rows[0].reviewer_user_id) !== ctx.userId) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        await db.execute("UPDATE perf_feedback_requests SET status = 'DECLINED' WHERE id = ?", [rows[0].id]);
        res.json({ success: true, message: "Feedback request declined." });
    } catch (err) {
        console.error("[Performance] declineFeedbackRequest error:", err);
        res.status(500).json({ success: false, message: "Failed to decline request." });
    }
};

exports.createContinuousFeedback = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const {
            subject_user_id,
            feedback_type = "CONTINUOUS_PRAISE",
            anonymity_mode = "NAMED",
            visibility_scope = "SUBJECT_AND_MANAGER",
            strengths = "",
            growth_areas = ""
        } = req.body;

        if (!subject_user_id || (!strengths.trim() && !growth_areas.trim())) {
            return res.status(400).json({ success: false, message: "Recipient and feedback content are required." });
        }

        const [result] = await db.execute(
            `INSERT INTO perf_feedback_entries (
                organization_id, company_id, subject_user_id, author_user_id,
                feedback_type, anonymity_mode, visibility_scope, strengths, growth_areas, is_disclosed_to_subject
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ctx.organizationId,
                ctx.companyId,
                Number(subject_user_id),
                ctx.userId,
                feedback_type,
                anonymity_mode,
                visibility_scope,
                strengths.trim(),
                growth_areas.trim(),
                visibility_scope === "SUBJECT_AND_MANAGER" ? 1 : 0
            ]
        );

        if (visibility_scope === "SUBJECT_AND_MANAGER") {
            await sendPerfNotification({
                organizationId: ctx.organizationId,
                companyId: ctx.companyId,
                userId: Number(subject_user_id),
                type: "performance_feedback",
                title: "New Continuous Feedback Received",
                message: anonymity_mode === "NAMED" ? `${ctx.username} shared feedback with you.` : "You received new feedback.",
                sourceId: result.insertId,
                deepLink: "/performance/feedback"
            });
        }

        res.status(201).json({ success: true, id: result.insertId, message: "Feedback shared." });
    } catch (err) {
        console.error("[Performance] createContinuousFeedback error:", err);
        res.status(500).json({ success: false, message: "Failed to submit feedback." });
    }
};

exports.getFeedbackHistory = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const targetUserId = Number(req.query.userId || ctx.userId);
        const isHrAdmin = perms.isAdmin || perms.performance_admin.read;
        const isMgr = await isDirectOrDeptManager(ctx.userId, targetUserId, ctx.organizationId, ctx.companyId);

        if (targetUserId !== ctx.userId && !isHrAdmin && !isMgr) {
            // Allow viewing feedback authored by oneself when querying ?authored=true
            if (req.query.authored !== "true") {
                return res.status(403).json({ success: false, message: "Permission denied." });
            }
        }

        const [policyRows] = await db.execute(
            "SELECT min_anonymous_responses FROM perf_policies WHERE organization_id = ? AND company_id = ? LIMIT 1",
            [ctx.organizationId, ctx.companyId]
        );
        const minAnon = Number(policyRows[0]?.min_anonymous_responses || 3);

        const [receivedRows] = await db.execute(
            `SELECT fe.*, subj.name AS subject_name, auth.name AS author_name, fr.relationship_type,
                    c.name AS cycle_name, c.status AS cycle_status, c.disclosure_timing,
                    r.released_to_employee
             FROM perf_feedback_entries fe
             JOIN users subj ON subj.id = fe.subject_user_id
             LEFT JOIN users auth ON auth.id = fe.author_user_id
             LEFT JOIN perf_feedback_requests fr ON fr.id = fe.request_id
             LEFT JOIN perf_review_cycles c ON c.id = fe.cycle_id
             LEFT JOIN perf_reviews r ON r.cycle_id = fe.cycle_id AND r.employee_id = fe.subject_user_id
             WHERE fe.organization_id = ? AND fe.company_id = ? AND fe.subject_user_id = ?
             ORDER BY fe.created_at DESC`,
            [ctx.organizationId, ctx.companyId, targetUserId]
        );

        const redactedReceived = redactPeerFeedbackList({
            entries: receivedRows,
            viewerUserId: ctx.userId,
            isHrAdmin,
            isManagerOfSubject: isMgr,
            minAnonymousResponses: minAnon,
            cycleStatus: receivedRows[0]?.cycle_status || "ACTIVE",
            reviewReleased: Boolean(receivedRows.some((r) => r.released_to_employee))
        });

        const [givenRows] = await db.execute(
            `SELECT fe.*, subj.name AS subject_name, c.name AS cycle_name
             FROM perf_feedback_entries fe
             JOIN users subj ON subj.id = fe.subject_user_id
             LEFT JOIN perf_review_cycles c ON c.id = fe.cycle_id
             WHERE fe.organization_id = ? AND fe.company_id = ? AND fe.author_user_id = ?
             ORDER BY fe.created_at DESC`,
            [ctx.organizationId, ctx.companyId, ctx.userId]
        );

        res.json({
            success: true,
            data: {
                received: redactedReceived.entries,
                withheldForPrivacyCount: redactedReceived.withheldForPrivacyCount,
                minAnonymousThreshold: redactedReceived.minAnonymousThreshold,
                given: givenRows.map((g) => ({ ...g, ratings_json: safeJsonParse(g.ratings_json, {}) }))
            }
        });
    } catch (err) {
        console.error("[Performance] getFeedbackHistory error:", err);
        res.status(500).json({ success: false, message: "Failed to load feedback history." });
    }
};

// ─── COMPETENCIES & SKILLS PROFILE ────────────────────────────────────────────

exports.listCompetencies = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const [rows] = await db.execute(
            `SELECT c.*, d.department_name
             FROM perf_competencies c
             LEFT JOIN departments d ON d.id = c.department_id
             WHERE c.organization_id = ? AND c.company_id = ? AND c.is_active = 1
             ORDER BY c.category ASC, c.name ASC`,
            [ctx.organizationId, ctx.companyId]
        );
        res.json({
            success: true,
            data: rows.map((r) => ({ ...r, proficiency_scale_json: safeJsonParse(r.proficiency_scale_json, {}) }))
        });
    } catch (err) {
        console.error("[Performance] listCompetencies error:", err);
        res.status(500).json({ success: false, message: "Failed to load competencies." });
    }
};

exports.createCompetency = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const { name, category = "CORE", description = "", proficiency_scale_json = {}, department_id = null } = req.body;
        if (!name) return res.status(400).json({ success: false, message: "Competency name is required." });

        const [result] = await db.execute(
            `INSERT INTO perf_competencies (organization_id, company_id, name, category, description, proficiency_scale_json, department_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [ctx.organizationId, ctx.companyId, name.trim(), category, description, JSON.stringify(proficiency_scale_json), department_id ? Number(department_id) : null]
        );
        res.status(201).json({ success: true, id: result.insertId, message: "Competency added." });
    } catch (err) {
        console.error("[Performance] createCompetency error:", err);
        res.status(500).json({ success: false, message: "Failed to create competency." });
    }
};

exports.getUserSkills = async (req, res) => {
    try {
        const ctx = getCtx(req);
        await ensurePerformanceDefaults(ctx.organizationId, ctx.companyId, ctx.userId);
        const perms = await getPerformancePermissions(req);
        const targetUserId = Number(req.params.userId || ctx.userId);

        if (targetUserId !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, targetUserId))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const [rows] = await db.execute(
            `SELECT c.id AS competency_id, c.name, c.category, c.description, c.proficiency_scale_json,
                    s.id AS skill_id, COALESCE(s.self_level, 0) AS self_level, s.manager_level,
                    COALESCE(s.target_level, 3) AS target_level, s.evidence_notes,
                    s.verified_at, ver.name AS verified_by_name
             FROM perf_competencies c
             LEFT JOIN perf_user_skills s ON s.competency_id = c.id AND s.user_id = ?
             LEFT JOIN users ver ON ver.id = s.verified_by
             WHERE c.organization_id = ? AND c.company_id = ? AND c.is_active = 1
             ORDER BY c.category ASC, c.name ASC`,
            [targetUserId, ctx.organizationId, ctx.companyId]
        );

        res.json({
            success: true,
            data: rows.map((r) => ({ ...r, proficiency_scale_json: safeJsonParse(r.proficiency_scale_json, {}) }))
        });
    } catch (err) {
        console.error("[Performance] getUserSkills error:", err);
        res.status(500).json({ success: false, message: "Failed to load skills profile." });
    }
};

exports.upsertUserSkills = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const targetUserId = Number(req.params.userId || ctx.userId);
        const isMgr = await isManagerOrAdminForTarget(ctx, perms, targetUserId);

        if (targetUserId !== ctx.userId && !isMgr) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const items = Array.isArray(req.body.skills) ? req.body.skills : [req.body];
        for (const item of items) {
            if (!item.competency_id) continue;
            const [existing] = await db.execute(
                "SELECT * FROM perf_user_skills WHERE user_id = ? AND competency_id = ?",
                [targetUserId, Number(item.competency_id)]
            );
            const cur = existing[0];
            const selfLevel = targetUserId === ctx.userId && item.self_level !== undefined
                ? Number(item.self_level)
                : Number(cur?.self_level || item.self_level || 1);
            const targetLevel = item.target_level !== undefined ? Number(item.target_level) : Number(cur?.target_level || 3);
            const mgrLevel = isMgr && item.manager_level !== undefined
                ? (item.manager_level ? Number(item.manager_level) : null)
                : cur?.manager_level ?? null;
            const verifiedBy = isMgr && item.manager_level !== undefined ? ctx.userId : cur?.verified_by ?? null;
            const verifiedAt = isMgr && item.manager_level !== undefined ? new Date() : cur?.verified_at ?? null;

            await db.execute(
                `INSERT INTO perf_user_skills (
                    organization_id, company_id, user_id, competency_id, self_level, manager_level,
                    target_level, evidence_notes, verified_by, verified_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    self_level = VALUES(self_level),
                    manager_level = VALUES(manager_level),
                    target_level = VALUES(target_level),
                    evidence_notes = VALUES(evidence_notes),
                    verified_by = VALUES(verified_by),
                    verified_at = VALUES(verified_at)`,
                [
                    ctx.organizationId,
                    ctx.companyId,
                    targetUserId,
                    Number(item.competency_id),
                    selfLevel,
                    mgrLevel,
                    targetLevel,
                    item.evidence_notes !== undefined ? item.evidence_notes : cur?.evidence_notes || "",
                    verifiedBy,
                    verifiedAt
                ]
            );
        }

        res.json({ success: true, message: "Skills profile updated." });
    } catch (err) {
        console.error("[Performance] upsertUserSkills error:", err);
        res.status(500).json({ success: false, message: "Failed to update skills profile." });
    }
};

// ─── DEVELOPMENT PLANS & LEARNING GOALS ───────────────────────────────────────

exports.listDevelopmentPlans = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const targetUserId = Number(req.params.userId || ctx.userId);

        if (targetUserId !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, targetUserId))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const [plans] = await db.execute(
            `SELECT p.*, u.name AS employee_name, m.name AS manager_name
             FROM perf_development_plans p
             JOIN users u ON u.id = p.user_id
             LEFT JOIN users m ON m.id = p.manager_id
             WHERE p.organization_id = ? AND p.company_id = ? AND p.user_id = ?
             ORDER BY p.created_at DESC`,
            [ctx.organizationId, ctx.companyId, targetUserId]
        );

        const [goals] = plans.length
            ? await db.execute(
                  `SELECT lg.*, c.name AS competency_name
                   FROM perf_learning_goals lg
                   LEFT JOIN perf_competencies c ON c.id = lg.competency_id
                   WHERE lg.plan_id IN (${plans.map(() => "?").join(",")})
                   ORDER BY lg.target_date ASC, lg.id ASC`,
                  plans.map((p) => p.id)
              )
            : [[]];

        const data = plans.map((p) => {
            const pGoals = goals.filter((g) => Number(g.plan_id) === Number(p.id));
            const avgProgress = pGoals.length
                ? Math.round(pGoals.reduce((s, g) => s + Number(g.progress_pct || 0), 0) / pGoals.length)
                : 0;
            return { ...p, overall_progress_pct: avgProgress, learning_goals: pGoals };
        });

        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] listDevelopmentPlans error:", err);
        res.status(500).json({ success: false, message: "Failed to load development plans." });
    }
};

exports.createDevelopmentPlan = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const targetUserId = Number(req.body.user_id || ctx.userId);

        if (targetUserId !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, targetUserId))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const { title, period_label = "2026", career_aspiration = "", review_id = null } = req.body;
        if (!title) return res.status(400).json({ success: false, message: "Plan title is required." });

        const [uRows] = await db.execute("SELECT manager_id FROM users WHERE id = ?", [targetUserId]);
        const [result] = await db.execute(
            `INSERT INTO perf_development_plans (
                organization_id, company_id, user_id, manager_id, review_id, title, period_label, career_aspiration, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
            [ctx.organizationId, ctx.companyId, targetUserId, uRows[0]?.manager_id || null, review_id ? Number(review_id) : null, title.trim(), period_label, career_aspiration]
        );

        res.status(201).json({ success: true, id: result.insertId, message: "Development plan created." });
    } catch (err) {
        console.error("[Performance] createDevelopmentPlan error:", err);
        res.status(500).json({ success: false, message: "Failed to create development plan." });
    }
};

exports.updateDevelopmentPlan = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            "SELECT * FROM perf_development_plans WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Development plan not found." });
        const p = rows[0];

        if (Number(p.user_id) !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, p.user_id))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const b = req.body;
        await db.execute(
            "UPDATE perf_development_plans SET title = ?, period_label = ?, career_aspiration = ?, status = ? WHERE id = ?",
            [b.title ?? p.title, b.period_label ?? p.period_label, b.career_aspiration ?? p.career_aspiration, b.status ?? p.status, p.id]
        );
        res.json({ success: true, message: "Development plan updated." });
    } catch (err) {
        console.error("[Performance] updateDevelopmentPlan error:", err);
        res.status(500).json({ success: false, message: "Failed to update plan." });
    }
};

exports.addLearningGoal = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [plans] = await db.execute(
            "SELECT * FROM perf_development_plans WHERE id = ? AND organization_id = ? AND company_id = ?",
            [req.params.id, ctx.organizationId, ctx.companyId]
        );
        if (!plans.length) return res.status(404).json({ success: false, message: "Development plan not found." });
        const plan = plans[0];

        if (Number(plan.user_id) !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, plan.user_id))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const {
            title,
            description = "",
            competency_id = null,
            activity_type = "COURSE",
            resource_url = null,
            target_date = null
        } = req.body;
        if (!title) return res.status(400).json({ success: false, message: "Learning goal title is required." });

        const [result] = await db.execute(
            `INSERT INTO perf_learning_goals (
                plan_id, user_id, competency_id, title, description, activity_type, resource_url, target_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [plan.id, plan.user_id, competency_id ? Number(competency_id) : null, title.trim(), description, activity_type, resource_url || null, target_date || null]
        );
        res.status(201).json({ success: true, id: result.insertId, message: "Learning goal added." });
    } catch (err) {
        console.error("[Performance] addLearningGoal error:", err);
        res.status(500).json({ success: false, message: "Failed to add learning goal." });
    }
};

exports.updateLearningGoal = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            `SELECT lg.* FROM perf_learning_goals lg
             JOIN perf_development_plans p ON p.id = lg.plan_id
             WHERE lg.id = ? AND p.organization_id = ? AND p.company_id = ?`,
            [req.params.goalId, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Learning goal not found." });
        const lg = rows[0];

        if (Number(lg.user_id) !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, lg.user_id))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const b = req.body;
        const pct = b.progress_pct !== undefined ? Math.max(0, Math.min(100, Number(b.progress_pct))) : lg.progress_pct;
        const nextStatus = b.status || (pct >= 100 ? "COMPLETED" : pct > 0 ? "IN_PROGRESS" : "NOT_STARTED");

        await db.execute(
            `UPDATE perf_learning_goals
             SET title = ?, description = ?, competency_id = ?, activity_type = ?,
                 resource_url = ?, target_date = ?, progress_pct = ?, status = ?, completion_evidence = ?
             WHERE id = ?`,
            [
                b.title ?? lg.title,
                b.description !== undefined ? b.description : lg.description,
                b.competency_id !== undefined ? (b.competency_id ? Number(b.competency_id) : null) : lg.competency_id,
                b.activity_type ?? lg.activity_type,
                b.resource_url !== undefined ? b.resource_url : lg.resource_url,
                b.target_date !== undefined ? b.target_date || null : lg.target_date,
                pct,
                nextStatus,
                b.completion_evidence !== undefined ? b.completion_evidence : lg.completion_evidence,
                lg.id
            ]
        );
        res.json({ success: true, message: "Learning goal updated." });
    } catch (err) {
        console.error("[Performance] updateLearningGoal error:", err);
        res.status(500).json({ success: false, message: "Failed to update learning goal." });
    }
};

exports.deleteLearningGoal = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const [rows] = await db.execute(
            `SELECT lg.* FROM perf_learning_goals lg
             JOIN perf_development_plans p ON p.id = lg.plan_id
             WHERE lg.id = ? AND p.organization_id = ? AND p.company_id = ?`,
            [req.params.goalId, ctx.organizationId, ctx.companyId]
        );
        if (!rows.length) return res.status(404).json({ success: false, message: "Learning goal not found." });
        if (Number(rows[0].user_id) !== ctx.userId && !(await isManagerOrAdminForTarget(ctx, perms, rows[0].user_id))) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }
        await db.execute("DELETE FROM perf_learning_goals WHERE id = ?", [rows[0].id]);
        res.json({ success: true, message: "Learning goal removed." });
    } catch (err) {
        console.error("[Performance] deleteLearningGoal error:", err);
        res.status(500).json({ success: false, message: "Failed to delete learning goal." });
    }
};

// ─── REPORTS & EXPORTS ────────────────────────────────────────────────────────

const computeReportDataset = async (ctx, perms, filters) => {
    const { employeeId, managerId, departmentId, cycleId } = filters;
    const isOrgWide = perms.isAdmin || perms.performance_admin.read;
    const managedIds = isOrgWide ? [] : await getManagedUserIds(ctx.userId, ctx.organizationId, ctx.companyId);

    const revWhere = ["r.organization_id = ?", "r.company_id = ?"];
    const revParams = [ctx.organizationId, ctx.companyId];

    if (!isOrgWide) {
        const scopedIds = Array.from(new Set([ctx.userId, ...managedIds]));
        revWhere.push(`r.employee_id IN (${scopedIds.map(() => "?").join(",")})`);
        revParams.push(...scopedIds);
    }
    if (employeeId) {
        revWhere.push("r.employee_id = ?");
        revParams.push(Number(employeeId));
    }
    if (managerId) {
        revWhere.push("r.manager_id = ?");
        revParams.push(Number(managerId));
    }
    if (departmentId) {
        revWhere.push("r.department_id = ?");
        revParams.push(Number(departmentId));
    }
    if (cycleId) {
        revWhere.push("r.cycle_id = ?");
        revParams.push(Number(cycleId));
    }

    const [reviews] = await db.execute(
        `SELECT r.id, r.cycle_id, c.name AS cycle_name, r.employee_id, emp.name AS employee_name, emp.employee_code,
                r.manager_id, mgr.name AS manager_name, r.department_id, d.department_name,
                r.status, r.calculated_score, r.calibrated_score, r.final_rating_label,
                r.released_to_employee, r.acknowledged_at
         FROM perf_reviews r
         JOIN perf_review_cycles c ON c.id = r.cycle_id
         JOIN users emp ON emp.id = r.employee_id
         LEFT JOIN users mgr ON mgr.id = r.manager_id
         LEFT JOIN departments d ON d.id = r.department_id
         WHERE ${revWhere.join(" AND ")}
         ORDER BY c.end_date DESC, emp.name ASC`,
        revParams
    );

    const goalWhere = ["g.organization_id = ?", "g.company_id = ?", "g.status <> 'CANCELLED'"];
    const goalParams = [ctx.organizationId, ctx.companyId];
    if (!isOrgWide) {
        const scopedIds = Array.from(new Set([ctx.userId, ...managedIds]));
        goalWhere.push(`g.owner_user_id IN (${scopedIds.map(() => "?").join(",")})`);
        goalParams.push(...scopedIds);
    }
    if (employeeId) {
        goalWhere.push("g.owner_user_id = ?");
        goalParams.push(Number(employeeId));
    }
    if (departmentId) {
        goalWhere.push("g.department_id = ?");
        goalParams.push(Number(departmentId));
    }

    const [goals] = await db.execute(
        `SELECT g.id, g.owner_user_id, g.department_id, g.progress_pct, g.status
         FROM perf_goals g
         WHERE ${goalWhere.join(" AND ")}`,
        goalParams
    );

    const goalMapByUser = new Map();
    for (const g of goals) {
        const uid = Number(g.owner_user_id);
        if (!goalMapByUser.has(uid)) goalMapByUser.set(uid, []);
        goalMapByUser.get(uid).push(Number(g.progress_pct || 0));
    }

    const employeeRows = reviews.map((r) => {
        const gList = goalMapByUser.get(Number(r.employee_id)) || [];
        const avgGoal = gList.length ? Number((gList.reduce((a, b) => a + b, 0) / gList.length).toFixed(1)) : 0;
        const canSeeScores = isOrgWide || Number(r.manager_id) === ctx.userId || managedIds.includes(Number(r.employee_id)) || Boolean(r.released_to_employee);
        return {
            ...r,
            calculated_score: canSeeScores ? (r.calculated_score !== null ? Number(r.calculated_score) : null) : null,
            calibrated_score: canSeeScores ? (r.calibrated_score !== null ? Number(r.calibrated_score) : null) : null,
            final_rating_label: canSeeScores ? r.final_rating_label : null,
            avg_goal_progress: avgGoal
        };
    });

    const scored = employeeRows
        .map((r) => r.calibrated_score ?? r.calculated_score)
        .filter((n) => n !== null && !isNaN(Number(n)));
    const avgReviewScore = scored.length ? Number((scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(2)) : null;
    const avgGoalProgress = goals.length
        ? Number((goals.reduce((a, b) => a + Number(b.progress_pct || 0), 0) / goals.length).toFixed(1))
        : 0;

    // Status funnel counts
    const funnel = {};
    for (const r of employeeRows) {
        funnel[r.status] = (funnel[r.status] || 0) + 1;
    }

    // Department rollup
    const deptMap = new Map();
    for (const r of employeeRows) {
        const key = r.department_name || "Unassigned";
        if (!deptMap.has(key)) {
            deptMap.set(key, { department_name: key, review_count: 0, released_count: 0, scores: [], goalPcts: [] });
        }
        const entry = deptMap.get(key);
        entry.review_count++;
        if (r.released_to_employee) entry.released_count++;
        const sc = r.calibrated_score ?? r.calculated_score;
        if (sc !== null) entry.scores.push(Number(sc));
        entry.goalPcts.push(Number(r.avg_goal_progress || 0));
    }

    const departments = Array.from(deptMap.values()).map((d) => ({
        department_name: d.department_name,
        review_count: d.review_count,
        released_count: d.released_count,
        avg_score: d.scores.length ? Number((d.scores.reduce((a, b) => a + b, 0) / d.scores.length).toFixed(2)) : null,
        avg_goal_progress: d.goalPcts.length ? Number((d.goalPcts.reduce((a, b) => a + b, 0) / d.goalPcts.length).toFixed(1)) : 0
    }));

    // Competency gaps summary
    const [skillRows] = await db.execute(
        `SELECT c.name AS competency_name, c.category,
                AVG(COALESCE(s.manager_level, s.self_level)) AS avg_current,
                AVG(s.target_level) AS avg_target,
                COUNT(*) AS sample_count
         FROM perf_user_skills s
         JOIN perf_competencies c ON c.id = s.competency_id
         WHERE s.organization_id = ? AND s.company_id = ?
         GROUP BY c.id, c.name, c.category`,
        [ctx.organizationId, ctx.companyId]
    );

    const competencyGaps = skillRows.map((s) => ({
        competency_name: s.competency_name,
        category: s.category,
        avg_current: Number(Number(s.avg_current || 0).toFixed(2)),
        avg_target: Number(Number(s.avg_target || 0).toFixed(2)),
        gap: Number((Number(s.avg_target || 0) - Number(s.avg_current || 0)).toFixed(2)),
        sample_count: Number(s.sample_count || 0)
    }));

    return {
        summary: {
            total_reviews: employeeRows.length,
            released_reviews: employeeRows.filter((r) => r.released_to_employee).length,
            acknowledged_reviews: employeeRows.filter((r) => r.acknowledged_at).length,
            avg_review_score: avgReviewScore,
            total_goals: goals.length,
            avg_goal_progress: avgGoalProgress,
            at_risk_goals: goals.filter((g) => g.status === "AT_RISK" || g.status === "BEHIND").length
        },
        funnel,
        departments,
        competencyGaps,
        employees: employeeRows
    };
};

exports.getReportsSummary = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const data = await computeReportDataset(ctx, perms, req.query);
        res.json({ success: true, data });
    } catch (err) {
        console.error("[Performance] getReportsSummary error:", err);
        res.status(500).json({ success: false, message: "Failed to build performance reports." });
    }
};

exports.exportReport = async (req, res) => {
    try {
        const ctx = getCtx(req);
        const perms = await getPerformancePermissions(req);
        const format = String(req.query.format || "xlsx").toLowerCase();
        const reportData = await computeReportDataset(ctx, perms, req.query);

        await createAuditLog(
            ctx.userId,
            ctx.username,
            ctx.deviceId,
            "performance_reports",
            `EXPORT_${format.toUpperCase()}`,
            null,
            { filters: req.query, rowCount: reportData.employees.length },
            null,
            ctx.companyId
        );

        if (format === "pdf") {
            const pdfBuffer = await buildPerformancePdfBuffer(reportData, {
                scopeLabel: perms.isAdmin ? "Organization-Wide" : "Team Scoped"
            });
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `attachment; filename="performance-report-${Date.now()}.pdf"`);
            return res.send(pdfBuffer);
        }

        const xlsxBuffer = buildPerformanceExcelBuffer(reportData);
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="performance-report-${Date.now()}.xlsx"`);
        return res.send(xlsxBuffer);
    } catch (err) {
        console.error("[Performance] exportReport error:", err);
        res.status(500).json({ success: false, message: "Failed to export performance report." });
    }
};
