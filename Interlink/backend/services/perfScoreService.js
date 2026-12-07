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
        if (clamped >= 100) {
            await db.execute(
                "UPDATE perf_goals SET progress_pct = ?, status = 'COMPLETED' WHERE id = ?",
                [clamped, parentId]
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
 * Compute weighted overall review score from template sections and manager ratings.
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

module.exports = {
    computeMetricProgress,
    rollupParentGoalProgress,
    computeReviewScore,
    mapScoreToLabel
};
