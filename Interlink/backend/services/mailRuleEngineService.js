const db = require("../config/db.js");
const { safeJsonParse, logMailActivity } = require("../models/mailModel.js");

function normalizeAddrList(list = []) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const email = String(typeof item === "string" ? item : item?.email || "")
            .trim()
            .toLowerCase();
        if (!email || !email.includes("@") || seen.has(email)) continue;
        seen.add(email);
        out.push({
            name: typeof item === "object" && item?.name ? String(item.name).trim() : "",
            email
        });
    }
    return out;
}

function getFieldValue(context, field) {
    switch (field) {
        case "from_email":
            return String(context.fromEmail || "").toLowerCase();
        case "to_email":
            return (context.to || []).map((a) => a.email.toLowerCase());
        case "to_domain":
            return (context.to || []).map((a) => a.email.split("@")[1]?.toLowerCase() || "");
        case "cc_email":
            return (context.cc || []).map((a) => a.email.toLowerCase());
        case "subject":
            return String(context.subject || "");
        case "has_attachments":
            return Boolean(context.hasAttachments);
        case "department_id":
            return context.departmentId ? String(context.departmentId) : "";
        case "mailbox_email":
            return String(context.mailboxEmail || "").toLowerCase();
        default:
            return "";
    }
}

function evaluateCondition(cond, context) {
    const val = getFieldValue(context, cond.field);
    const op = cond.operator || "contains";
    const expected = cond.value;

    const matchSingle = (actual) => {
        const a = String(actual ?? "").toLowerCase();
        const b = String(expected ?? "").toLowerCase();
        if (op === "eq") return a === b;
        if (op === "neq") return a !== b;
        if (op === "contains") return a.includes(b);
        if (op === "not_contains") return !a.includes(b);
        if (op === "starts_with") return a.startsWith(b);
        if (op === "ends_with") return a.endsWith(b);
        if (op === "in") {
            const arr = Array.isArray(expected)
                ? expected.map((x) => String(x).toLowerCase())
                : String(expected || "").split(",").map((x) => x.trim().toLowerCase());
            return arr.includes(a);
        }
        if (op === "regex") {
            try {
                return new RegExp(String(expected), "i").test(String(actual ?? ""));
            } catch {
                return false;
            }
        }
        return false;
    };

    if (Array.isArray(val)) {
        if (op === "not_contains") return val.every((v) => matchSingle(v));
        return val.some((v) => matchSingle(v));
    }
    return matchSingle(val);
}

function evaluateConditionsBlock(conditionsObj, context) {
    if (!conditionsObj) return false;
    const matchMode = conditionsObj.match === "ANY" ? "ANY" : "ALL";
    const rulesList = Array.isArray(conditionsObj.rules)
        ? conditionsObj.rules
        : Array.isArray(conditionsObj)
        ? conditionsObj
        : [];
    if (rulesList.length === 0) return false;
    return matchMode === "ANY"
        ? rulesList.some((c) => evaluateCondition(c, context))
        : rulesList.every((c) => evaluateCondition(c, context));
}

function isRuleInScope(rule, { departmentId, connectionId }) {
    if (rule.scope_type === "TENANT" || rule.scope_type === "COMPANY") return true;
    if (rule.scope_type === "DEPARTMENT") {
        return departmentId && Number(rule.scope_target_id) === Number(departmentId);
    }
    if (rule.scope_type === "MAILBOX") {
        return connectionId && Number(rule.scope_target_id) === Number(connectionId);
    }
    return false;
}

/**
 * Evaluate approved OUTBOUND_CC_BCC rules with conflict detection & optional dry-run preview.
 */
async function evaluateOutboundCcBccRules({
    organizationId = 1,
    companyId = 1,
    connection = null,
    userId = null,
    departmentId = null,
    draft = {},
    dryRun = true
}) {
    const [rules] = await db.execute(
        `SELECT * FROM mail_automation_rules
         WHERE organization_id = ? AND company_id = ?
           AND rule_category = 'OUTBOUND_CC_BCC'
           AND is_active = 1 AND is_approved = 1
         ORDER BY priority_order ASC, id ASC`,
        [organizationId, companyId]
    );

    const existingTo = normalizeAddrList(draft.to);
    const existingCc = normalizeAddrList(draft.cc);
    const existingBcc = normalizeAddrList(draft.bcc);

    const context = {
        fromEmail: draft.fromEmail || connection?.email_address || "",
        mailboxEmail: connection?.email_address || "",
        to: existingTo,
        cc: existingCc,
        bcc: existingBcc,
        subject: draft.subject || "",
        hasAttachments: Boolean(draft.hasAttachments || (draft.attachments && draft.attachments.length > 0)),
        departmentId
    };

    const ccMap = new Map(); // email -> { email, name, ruleId, ruleName }
    const bccMap = new Map();
    const matchedRules = [];
    const conflicts = [];

    const existingToSet = new Set(existingTo.map((a) => a.email));
    const existingCcSet = new Set(existingCc.map((a) => a.email));
    const existingBccSet = new Set(existingBcc.map((a) => a.email));

    let stoppedByRule = null;

    for (const r of rules) {
        if (stoppedByRule) break;
        if (!isRuleInScope(r, { departmentId, connectionId: connection?.id })) continue;

        const conditions = safeJsonParse(r.conditions_json, {});
        const actions = safeJsonParse(r.actions_json, {});
        if (!evaluateConditionsBlock(conditions, context)) continue;

        const addCc = normalizeAddrList(actions.add_cc || []);
        const addBcc = normalizeAddrList(actions.add_bcc || []);
        const appliedCc = [];
        const appliedBcc = [];

        for (const recip of addCc) {
            if (recip.email === context.fromEmail.toLowerCase()) continue;
            if (existingToSet.has(recip.email)) {
                conflicts.push({
                    type: "ALREADY_IN_TO",
                    email: recip.email,
                    ruleId: r.id,
                    ruleName: r.name,
                    resolution: "Skipped adding to CC because recipient is already in To."
                });
                continue;
            }
            if (bccMap.has(recip.email) || existingBccSet.has(recip.email)) {
                const prior = bccMap.get(recip.email);
                conflicts.push({
                    type: "CC_VS_BCC_CONFLICT",
                    email: recip.email,
                    ruleId: r.id,
                    ruleName: r.name,
                    conflictWithRuleId: prior?.ruleId || null,
                    resolution:
                        r.conflict_strategy === "HIGHER_PRIORITY_WINS"
                            ? "Kept existing higher-priority BCC placement to preserve confidentiality."
                            : "Merged into BCC to prevent exposing BCC recipient in CC."
                });
                continue;
            }
            if (!existingCcSet.has(recip.email) && !ccMap.has(recip.email)) {
                ccMap.set(recip.email, { ...recip, ruleId: r.id, ruleName: r.name });
                appliedCc.push(recip.email);
            }
        }

        for (const recip of addBcc) {
            if (recip.email === context.fromEmail.toLowerCase()) continue;
            if (ccMap.has(recip.email) || existingCcSet.has(recip.email)) {
                const prior = ccMap.get(recip.email);
                if (r.conflict_strategy === "HIGHER_PRIORITY_WINS" && prior) {
                    conflicts.push({
                        type: "CC_VS_BCC_CONFLICT",
                        email: recip.email,
                        ruleId: r.id,
                        ruleName: r.name,
                        conflictWithRuleId: prior.ruleId,
                        resolution: `Kept earlier higher-priority rule '${prior.ruleName}' CC placement.`
                    });
                    continue;
                }
                // Upgrade to BCC if not already in user-supplied CC
                if (prior && !existingCcSet.has(recip.email)) {
                    ccMap.delete(recip.email);
                    bccMap.set(recip.email, { ...recip, ruleId: r.id, ruleName: r.name });
                    appliedBcc.push(recip.email);
                    conflicts.push({
                        type: "CC_VS_BCC_CONFLICT",
                        email: recip.email,
                        ruleId: r.id,
                        ruleName: r.name,
                        conflictWithRuleId: prior.ruleId,
                        resolution: "Promoted from CC to BCC per privacy-first conflict rule."
                    });
                    continue;
                }
            }
            if (!existingBccSet.has(recip.email) && !bccMap.has(recip.email)) {
                bccMap.set(recip.email, { ...recip, ruleId: r.id, ruleName: r.name });
                appliedBcc.push(recip.email);
            }
        }

        matchedRules.push({
            id: r.id,
            name: r.name,
            version: r.version,
            priorityOrder: r.priority_order,
            conflictStrategy: r.conflict_strategy,
            appliedCc,
            appliedBcc,
            reasonNote: actions.reason_note || null
        });

        if (r.conflict_strategy === "STOP_ON_MATCH") {
            stoppedByRule = r;
        }
    }

    const addedCc = Array.from(ccMap.values());
    const addedBcc = Array.from(bccMap.values());
    const finalCc = normalizeAddrList([...existingCc, ...addedCc]);
    const finalBcc = normalizeAddrList([...existingBcc, ...addedBcc]);

    // Record rule executions
    for (const mr of matchedRules) {
        const conflictForRule = conflicts.find((c) => c.ruleId === mr.id);
        await db.execute(
            `INSERT INTO mail_rule_executions
             (organization_id, company_id, rule_id, rule_version, connection_id, external_message_id, direction, matched, conflict_with_rule_id, conflict_resolution, applied_actions_json, is_dry_run, actor_user_id)
             VALUES (?, ?, ?, ?, ?, ?, 'OUTBOUND', 1, ?, ?, ?, ?, ?)`,
            [
                organizationId,
                companyId,
                mr.id,
                mr.version,
                connection?.id || null,
                draft.externalMessageId || null,
                conflictForRule?.conflictWithRuleId || null,
                conflictForRule?.resolution || null,
                JSON.stringify({ addedCc: mr.appliedCc, addedBcc: mr.appliedBcc }),
                dryRun ? 1 : 0,
                userId
            ]
        );
    }

    if (!dryRun && matchedRules.length > 0) {
        await logMailActivity({
            organizationId,
            companyId,
            connectionId: connection?.id || null,
            actorUserId: userId,
            eventCategory: "RULE_EXECUTION",
            severity: conflicts.length > 0 ? "WARNING" : "INFO",
            eventCode: "OUTBOUND_CC_BCC_APPLIED",
            summary: `Applied ${matchedRules.length} outbound CC/BCC rule(s) on send to ${existingTo.map((a) => a.email).join(", ")}.`,
            metadata: {
                matchedRuleIds: matchedRules.map((m) => m.id),
                addedCc: addedCc.map((a) => a.email),
                addedBccCount: addedBcc.length,
                conflictsCount: conflicts.length
            }
        });
    }

    return {
        matchedRules,
        addedCc,
        addedBcc,
        finalCc,
        finalBcc,
        conflicts,
        stoppedByRuleId: stoppedByRule?.id || null
    };
}

/**
 * Evaluate approved INBOUND_TRIAGE rules on incoming messages.
 */
async function evaluateInboundTriageRules({ organizationId = 1, companyId = 1, connection, message }) {
    const [rules] = await db.execute(
        `SELECT * FROM mail_automation_rules
         WHERE organization_id = ? AND company_id = ?
           AND rule_category = 'INBOUND_TRIAGE'
           AND is_active = 1 AND is_approved = 1
         ORDER BY priority_order ASC, id ASC`,
        [organizationId, companyId]
    );

    const context = {
        fromEmail: message.fromEmail || "",
        mailboxEmail: connection?.email_address || "",
        to: message.to || [],
        cc: message.cc || [],
        subject: message.subject || "",
        hasAttachments: Array.isArray(message.attachments) && message.attachments.length > 0
    };

    const matchedActions = [];
    for (const r of rules) {
        if (!isRuleInScope(r, { connectionId: connection?.id })) continue;
        const conditions = safeJsonParse(r.conditions_json, {});
        const actions = safeJsonParse(r.actions_json, {});
        if (!evaluateConditionsBlock(conditions, context)) continue;

        matchedActions.push({ ruleId: r.id, ruleName: r.name, actions });
        await db.execute(
            `INSERT INTO mail_rule_executions
             (organization_id, company_id, rule_id, rule_version, connection_id, external_message_id, direction, matched, applied_actions_json, is_dry_run)
             VALUES (?, ?, ?, ?, ?, ?, 'INBOUND', 1, ?, 0)`,
            [organizationId, companyId, r.id, r.version, connection.id, message.externalMessageId, JSON.stringify(actions)]
        );

        if (r.conflict_strategy === "STOP_ON_MATCH") break;
    }

    return matchedActions;
}

module.exports = {
    normalizeAddrList,
    evaluateOutboundCcBccRules,
    evaluateInboundTriageRules
};
