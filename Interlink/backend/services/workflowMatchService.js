const db = require("../config/db.js");
const {
    WorkflowValidationError,
    safeJsonParse,
    assertAllowedProcessType
} = require("../models/workflowModel.js");

/**
 * Evaluate a single condition rule against a request payload.
 */
const evaluateConditionRule = (rule, payload = {}) => {
    if (!rule || !rule.field) return true;
    const actual = payload[rule.field];
    const op = String(rule.operator || "eq").toLowerCase();
    const expected = rule.value;

    const toNum = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
    const numActual = toNum(actual);
    const numExpected = toNum(expected);

    switch (op) {
        case "eq":
        case "equals":
            return actual !== undefined && String(actual).toLowerCase() === String(expected).toLowerCase();
        case "neq":
        case "not_equals":
            return actual === undefined || String(actual).toLowerCase() !== String(expected).toLowerCase();
        case "gt":
            return !Number.isNaN(numActual) && !Number.isNaN(numExpected) && numActual > numExpected;
        case "gte":
            return !Number.isNaN(numActual) && !Number.isNaN(numExpected) && numActual >= numExpected;
        case "lt":
            return !Number.isNaN(numActual) && !Number.isNaN(numExpected) && numActual < numExpected;
        case "lte":
            return !Number.isNaN(numActual) && !Number.isNaN(numExpected) && numActual <= numExpected;
        case "between": {
            const min = toNum(Array.isArray(expected) ? expected[0] : rule.min);
            const max = toNum(Array.isArray(expected) ? expected[1] : rule.max);
            return !Number.isNaN(numActual) && (Number.isNaN(min) || numActual >= min) && (Number.isNaN(max) || numActual <= max);
        }
        case "in": {
            const list = Array.isArray(expected) ? expected : String(expected || "").split(",").map((s) => s.trim());
            return list.some((item) => String(item).toLowerCase() === String(actual).toLowerCase());
        }
        case "not_in": {
            const list = Array.isArray(expected) ? expected : String(expected || "").split(",").map((s) => s.trim());
            return !list.some((item) => String(item).toLowerCase() === String(actual).toLowerCase());
        }
        case "contains":
            return actual !== undefined && actual !== null && String(actual).toLowerCase().includes(String(expected || "").toLowerCase());
        default:
            return false;
    }
};

/**
 * Evaluate full conditions_json object ({ match_mode: 'ALL'|'ANY', rules: [...] }).
 */
const evaluateConditions = (conditionsJson, payload = {}) => {
    const parsed = safeJsonParse(conditionsJson, null);
    if (!parsed) return true;

    // Support legacy flat range syntax { min_amount, max_amount } as well as structured rules
    if (!Array.isArray(parsed.rules)) {
        const amount = Number(payload.amount ?? 0);
        if (parsed.min_amount !== undefined && parsed.min_amount !== null && amount < Number(parsed.min_amount)) {
            return false;
        }
        if (parsed.max_amount !== undefined && parsed.max_amount !== null && amount > Number(parsed.max_amount)) {
            return false;
        }
        return true;
    }

    if (parsed.rules.length === 0) return true;

    const mode = String(parsed.match_mode || "ALL").toUpperCase();
    if (mode === "ANY") {
        return parsed.rules.some((rule) => evaluateConditionRule(rule, payload));
    }
    return parsed.rules.every((rule) => evaluateConditionRule(rule, payload));
};

/**
 * Normalize a workflow definition + version DB row for engine/UI consumption.
 */
const hydrateVersionRow = (row) => {
    if (!row) return null;
    return {
        ...row,
        conditions_json: safeJsonParse(row.conditions_json, { match_mode: "ALL", rules: [] }),
        steps_json: safeJsonParse(row.steps_json, []),
        outcomes_json: safeJsonParse(row.outcomes_json, {}),
        sod_policy_json: safeJsonParse(row.sod_policy_json, {
            block_self_approval: true,
            block_repeat_approver_across_steps: true,
            block_conflicted_delegation: true
        })
    };
};

/**
 * Find the highest-priority active PUBLISHED workflow version matching the process & payload.
 * Custom org definitions (is_template = 0) take precedence over system templates (is_template = 1).
 */
const findMatchingPublishedVersion = async ({
    organizationId = 1,
    companyId = 1,
    processType,
    triggerEvent = "ON_SUBMIT",
    payload = {},
    includeTemplatesFallback = true,
    conn = db
}) => {
    const normalizedProcess = assertAllowedProcessType(processType);

    const [rows] = await conn.execute(
        `SELECT wv.*, wd.organization_id, wd.company_id, wd.workflow_key, wd.name AS workflow_name,
                wd.description AS workflow_description, wd.process_type, wd.is_template
         FROM workflow_definitions wd
         JOIN workflow_versions wv ON wv.id = wd.active_version_id
         WHERE wd.organization_id = ?
           AND wd.company_id = ?
           AND wd.process_type = ?
           AND wd.is_active = 1
           AND wv.status = 'PUBLISHED'
           AND wv.trigger_event = ?
           ${includeTemplatesFallback ? "" : "AND wd.is_template = 0"}
         ORDER BY wd.is_template ASC, wv.priority_order ASC, wv.id DESC`,
        [organizationId, companyId, normalizedProcess, triggerEvent]
    );

    for (const row of rows) {
        const hydrated = hydrateVersionRow(row);
        if (evaluateConditions(hydrated.conditions_json, payload)) {
            return hydrated;
        }
    }

    return null;
};

/**
 * Fetch a specific version by ID (validated against tenant/company and process type).
 */
const getWorkflowVersionById = async ({
    versionId,
    organizationId,
    companyId,
    conn = db
}) => {
    const [rows] = await conn.execute(
        `SELECT wv.*, wd.organization_id, wd.company_id, wd.workflow_key, wd.name AS workflow_name,
                wd.description AS workflow_description, wd.process_type, wd.is_template, wd.active_version_id
         FROM workflow_versions wv
         JOIN workflow_definitions wd ON wd.id = wv.definition_id
         WHERE wv.id = ?
           AND wd.organization_id = ?
           AND wd.company_id = ?
         LIMIT 1`,
        [versionId, organizationId, companyId]
    );
    if (rows.length === 0) {
        throw new WorkflowValidationError("Workflow version not found.", 404, "WORKFLOW_VERSION_NOT_FOUND");
    }
    const hydrated = hydrateVersionRow(rows[0]);
    assertAllowedProcessType(hydrated.process_type);
    return hydrated;
};

module.exports = {
    evaluateConditionRule,
    evaluateConditions,
    hydrateVersionRow,
    findMatchingPublishedVersion,
    getWorkflowVersionById
};
