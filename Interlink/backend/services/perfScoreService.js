const db = require("../config/db.js");
const { safeJsonParse } = require("../models/performanceModel.js");

const clampPct = (val) => Math.max(0, Math.min(100, Number(Number(val || 0).toFixed(2))));

/**
 * Compute normalized 0-100 progress percentage from baseline, target, current, and direction.
 */
const computeMetricProgress = ({
    baselineValue = 0,
    targetValue = 100,
    currentValue = 0,
    direction = "HIGHER_IS_BETTER"
}) => {
    const base = Number(baselineValue || 0);
    const target = Number(targetValue || 0);
    const current = Number(currentValue || 0);

    if (direction === "LOWER_IS_BETTER") {
        if (base === target) return current <= target ? 100 : 0;
        const span = base - target;
        if (span === 0) return current <= target ? 100 : 0;
        return clampPct(((base - current) / span) * 100);
    }

    if (target === base) return current >= target ? 100 : 0;
    return clampPct(((current - base) / (target - base)) * 100);
};

/**
 * Recursively roll up child Key Results / Goals into parent Objective progress_pct.
 */
const rollupParentGoalProgress = async (goalId) => {
    if (!goalId) return;
    const [goalRows] = await db.execute(
        "SELECT id, parent_goal_id FROM perf_goals WHERE id = ?",
        [goalId]
    );
    if (!goalRows.length) return;

    const parentId = goalRows[0].parent_goal_id;
    if (!parentId) return;

    const [children] = await db.execute(
        `SELECT progress_pct, weight_pct
         FROM perf_goals
         WHERE parent_goal_id = ? AND status <> 'CANCELLED'`,
        [parentId]
    );

    if (children.length > 0) {
        const totalWeight = children.reduce((acc, c) => acc + Math.max(0, Number(c.weight_pct || 0)), 0);
        let rolledUp = 0;
        if (totalWeight > 0) {
            rolledUp =
                children.reduce((acc, c) => acc + Number(c.progress_pct || 0) * Math.max(0, Number(c.weight_pct || 0)), 0) /
                totalWeight;
        } else {
            rolledUp = children.reduce((acc, c) => acc + Number(c.progress_pct || 0), 0) / children.length;
        }

        const clamped = clampPct(rolledUp);
        const nextStatus = clamped >= 100 ? "COMPLETED" : undefined;

        if (nextStatus) {
            await db.execute(
                "UPDATE perf_goals SET progress_pct = ?, status = ? WHERE id = ?",
                [clamped, nextStatus, parentId]
            );
        } else {
            await db.execute(
                "UPDATE perf_goals SET progress_pct = ? WHERE id = ?",
                [clamped, parentId]
            );
        }
    }

    await rollupParentGoalProgress(parentId);
};

/**
 * Compute weighted overall review score (1.00 - 5.00 scale) from template sections and manager ratings.
 */
const computeReviewScore = (templateRow, managerRatings = {}) => {
    const sections = safeJsonParse(templateRow?.sections_json, []);
    const scale = safeJsonParse(templateRow?.rating_scale_json, []);
    const parsedRatings = typeof managerRatings === "string" ? safeJsonParse(managerRatings, {}) : managerRatings || {};

    if (!Array.isArray(sections) || sections.length === 0) {
        const vals = Object.values(parsedRatings?.sections || {})
            .map((s) => Number(s?.score || 0))
            .filter((n) => n > 0);
        if (vals.length === 0) return { calculatedScore: null, ratingLabel: null };
        const avg = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
        return { calculatedScore: avg, ratingLabel: mapScoreToLabel(avg, scale) };
    }

    let weightedSum = 0;
    let weightTotal = 0;

    for (const sec of sections) {
        const weight = Number(sec.weight || 0);
        if (weight <= 0) continue;

        let sectionScore = null;
        if (sec.type === "COMPETENCY_RATINGS" && Array.isArray(parsedRatings?.competencies) && parsedRatings.competencies.length > 0) {
            const cScores = parsedRatings.competencies.map((c) => Number(c.score || 0)).filter((n) => n > 0);
            if (cScores.length > 0) {
                sectionScore = cScores.reduce((a, b) => a + b, 0) / cScores.length;
            }
        } else if (parsedRatings?.sections?.[sec.key]?.score) {
            sectionScore = Number(parsedRatings.sections[sec.key].score);
        }

        if (sectionScore !== null && !isNaN(sectionScore) && sectionScore > 0) {
            weightedSum += sectionScore * weight;
            weightTotal += weight;
        }
    }

    if (weightTotal === 0) {
        return { calculatedScore: null, ratingLabel: null };
    }

    const finalScore = Number((weightedSum / weightTotal).toFixed(2));
    return {
        calculatedScore: finalScore,
        ratingLabel: mapScoreToLabel(finalScore, scale)
    };
};

const mapScoreToLabel = (score, ratingScale = []) => {
    if (score === null || score === undefined || isNaN(Number(score))) return null;
    const rounded = Math.round(Number(score));
    if (Array.isArray(ratingScale) && ratingScale.length > 0) {
        const exact = ratingScale.find((r) => Number(r.score) === rounded);
        if (exact?.label) return exact.label;
    }
    if (rounded >= 5) return "Outstanding / Role Model";
    if (rounded >= 4) return "Exceeds Expectations";
    if (rounded >= 3) return "Meets Expectations";
    if (rounded >= 2) return "Developing / Below Expectations";
    return "Needs Significant Improvement";
};

/**
 * Sync KPI-backed goals whose KPI data_source is TASKS, TIMESHEETS, or TICKETS.
 */
const syncOperationalKpiGoals = async ({ organizationId, companyId, ownerUserId = null }) => {
    const where = [
        "g.organization_id = ?",
        "g.company_id = ?",
        "g.status NOT IN ('CANCELLED', 'COMPLETED')",
        "k.data_source IN ('TASKS', 'TIMESHEETS', 'TICKETS')"
    ];
    const params = [organizationId, companyId];
    if (ownerUserId) {
        where.push("g.owner_user_id = ?");
        params.push(ownerUserId);
    }

    const [goals] = await db.execute(
        `SELECT g.id, g.owner_user_id, g.start_date, g.end_date, g.baseline_value, g.target_value,
                k.data_source, k.direction
         FROM perf_goals g
         JOIN perf_kpi_library k ON k.id = g.kpi_id
         WHERE ${where.join(" AND ")}`,
        params
    );

    let updatedCount = 0;

    for (const g of goals) {
        let measured = null;
        const start = g.start_date || "2000-01-01";
        const end = g.end_date || "2099-12-31";

        if (g.data_source === "TASKS") {
            const [rows] = await db.execute(
                `SELECT
                    COUNT(*) AS total_due,
                    SUM(CASE WHEN status = 'done' AND (due_date IS NULL OR updated_at <= due_date) THEN 1 ELSE 0 END) AS on_time
                 FROM tasks
                 WHERE tenant_id = ? AND company_id = ? AND owner_id = ?
                   AND (due_date IS NULL OR (DATE(due_date) BETWEEN ? AND ?))`,
                [organizationId, companyId, g.owner_user_id, start, end]
            );
            const total = Number(rows[0]?.total_due || 0);
            if (total > 0) {
                measured = Number(((Number(rows[0].on_time || 0) / total) * 100).toFixed(2));
            }
        } else if (g.data_source === "TICKETS") {
            const [rows] = await db.execute(
                `SELECT
                    COUNT(*) AS total_resolved,
                    SUM(CASE WHEN first_response_breached = 0 AND (resolution_due_at IS NULL OR resolved_at <= resolution_due_at) THEN 1 ELSE 0 END) AS sla_met
                 FROM tickets
                 WHERE tenant_id = ? AND company_id = ? AND assignee_id = ?
                   AND status IN ('resolved', 'closed')
                   AND DATE(COALESCE(resolved_at, updated_at)) BETWEEN ? AND ?`,
                [organizationId, companyId, g.owner_user_id, start, end]
            );
            const total = Number(rows[0]?.total_resolved || 0);
            if (total > 0) {
                measured = Number(((Number(rows[0].sla_met || 0) / total) * 100).toFixed(2));
            }
        } else if (g.data_source === "TIMESHEETS") {
            const [rows] = await db.execute(
                `SELECT
                    SUM(total_hours) AS total_hrs,
                    SUM(billable_hours) AS bill_hrs
                 FROM timesheets
                 WHERE organization_id = ? AND company_id = ? AND user_id = ?
                   AND status = 'APPROVED'
                   AND period_start_date >= ? AND period_end_date <= ?`,
                [organizationId, companyId, g.owner_user_id, start, end]
            );
            const total = Number(rows[0]?.total_hrs || 0);
            if (total > 0) {
                measured = Number(((Number(rows[0].bill_hrs || 0) / total) * 100).toFixed(2));
            }
        }

        if (measured !== null) {
            const progressPct = computeMetricProgress({
                baselineValue: g.baseline_value,
                targetValue: g.target_value,
                currentValue: measured,
                direction: g.direction
            });
            await db.execute(
                "UPDATE perf_goals SET current_value = ?, progress_pct = ? WHERE id = ?",
                [measured, progressPct, g.id]
            );
            await rollupParentGoalProgress(g.id);
            updatedCount++;
        }
    }

    return updatedCount;
};

module.exports = {
    computeMetricProgress,
    rollupParentGoalProgress,
    computeReviewScore,
    mapScoreToLabel,
    syncOperationalKpiGoals
};
