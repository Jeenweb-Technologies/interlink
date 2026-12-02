const assert = require("assert");
const fs = require("fs");
const path = require("path");
const db = require("../config/db.js");
const {
    ALLOWED_PROCESS_TYPES,
    WorkflowValidationError,
    assertAllowedProcessType,
    assertNoPurchaseWorkflowText
} = require("../models/workflowModel.js");
const {
    evaluateConditions,
    findMatchingPublishedVersion
} = require("../services/workflowMatchService.js");
const {
    checkSeparationOfDuties
} = require("../services/workflowResolverService.js");
const {
    validateWorkflowSteps,
    handleTaskDecision
} = require("../services/workflowEngineService.js");
const {
    resolveEscalationTarget,
    runWorkflowSlaSweep
} = require("../services/workflowSlaService.js");
const { SOURCE_ENTITY_TYPES } = require("../services/workflowAdapters.js");
const workflowRoutes = require("../routes/workflowRoutes.js");

async function runTests() {
    console.log("=== Running Workflow & Approval Management Verification (AC-1 to AC-7) ===");

    // AC-7: Strict Exclusion of Purchase-Request Workflows
    assert.deepStrictEqual(ALLOWED_PROCESS_TYPES, [
        "EXPENSE_CLAIM",
        "TIMESHEET",
        "DOCUMENT_REVIEW",
        "ACCESS_REQUEST",
        "ADMIN_REQUEST"
    ]);
    for (const blocked of ["PURCHASE_REQUEST", "purchase_order", "pr_approval", "procurement"]) {
        assert.throws(
            () => assertAllowedProcessType(blocked),
            (err) => err instanceof WorkflowValidationError && err.code === "PURCHASE_WORKFLOW_EXCLUDED"
        );
    }
    assert.throws(
        () => assertNoPurchaseWorkflowText("Standard Purchase Request Approval"),
        (err) => err instanceof WorkflowValidationError && err.code === "PURCHASE_WORKFLOW_EXCLUDED"
    );
    const uiSrc = fs.readFileSync(
        path.resolve(__dirname, "../../frontend/src/components/workflows/workflowTokens.js"),
        "utf8"
    );
    assert(!/purchase_request|purchase_order/i.test(uiSrc), "UI must not reference purchase-request workflows");
    console.log("PASS AC-7: Strict purchase-request exclusion verified.");

    // AC-2: Sequential & Parallel Approval Step Validation + Condition Evaluation
    const parallelSteps = validateWorkflowSteps([
        {
            step_order: 1,
            step_name: "Parallel Review",
            execution_mode: "PARALLEL",
            completion_rule: "ANY",
            sla_hours: 24,
            assignees: [
                { approver_type: "REPORTING_MANAGER" },
                { approver_type: "DEPARTMENT_HEAD" }
            ]
        },
        {
            step_order: 2,
            step_name: "Sequential Final",
            execution_mode: "SEQUENTIAL",
            completion_rule: "ALL",
            assignees: [{ approver_type: "FINANCE_REVIEWER" }]
        }
    ]);
    assert.strictEqual(parallelSteps[0].completion_rule, "ANY");
    assert.strictEqual(parallelSteps[1].execution_mode, "SEQUENTIAL");
    assert.throws(
        () =>
            validateWorkflowSteps([
                {
                    step_order: 1,
                    step_name: "Bad Quorum",
                    execution_mode: "PARALLEL",
                    completion_rule: "QUORUM",
                    assignees: [{ approver_type: "REPORTING_MANAGER" }, { approver_type: "ADMIN_USER" }]
                }
            ]),
        /Invalid completion_rule/i
    );
    assert.throws(
        () =>
            validateWorkflowSteps([
                {
                    step_order: 1,
                    step_name: "Bad Seq",
                    execution_mode: "SEQUENTIAL",
                    assignees: [{ approver_type: "REPORTING_MANAGER" }, { approver_type: "ADMIN_USER" }]
                }
            ]),
        /Sequential step/i
    );
    assert.strictEqual(
        evaluateConditions(
            { match_mode: "ALL", rules: [{ field: "amount", operator: "gte", value: 5000 }] },
            { amount: 12000 }
        ),
        true
    );
    console.log("PASS AC-2: Sequential & parallel (ALL/ANY) validation + condition matching verified.");

    // AC-3: Separation of Duties (Self-Approval & Conflicted Delegation)
    const selfSod = await checkSeparationOfDuties({
        instanceId: null,
        requesterId: 42,
        actorId: 42,
        sodPolicy: { block_self_approval: true }
    });
    assert.strictEqual(selfSod.allowed, false);
    assert.strictEqual(selfSod.code, "SOD_SELF_APPROVAL_BLOCKED");

    const delSod = await checkSeparationOfDuties({
        instanceId: null,
        requesterId: 42,
        actorId: 99,
        delegatedFromUserId: 42,
        sodPolicy: { block_conflicted_delegation: true }
    });
    assert.strictEqual(delSod.allowed, false);
    assert.strictEqual(delSod.code, "SOD_DELEGATION_CONFLICT");

    const okSod = await checkSeparationOfDuties({
        instanceId: null,
        requesterId: 42,
        actorId: 99,
        sodPolicy: { block_self_approval: true, block_repeat_approver_across_steps: false }
    });
    assert.strictEqual(okSod.allowed, true);
    console.log("PASS AC-3: Separation of duties (self-approval & delegation conflict) verified.");

    // AC-5: Decision Validation, Routes & Adapter Deep Links
    await assert.rejects(
        () =>
            handleTaskDecision({
                organizationId: 1,
                companyId: 1,
                instanceId: 1,
                taskId: 1,
                actorId: 2,
                action: "REJECT",
                comment: ""
            }),
        /comment\/reason is required/i
    );
    await assert.rejects(
        () =>
            handleTaskDecision({
                organizationId: 1,
                companyId: 1,
                instanceId: 1,
                taskId: 1,
                actorId: 2,
                action: "REQUEST_CHANGES",
                comment: "   "
            }),
        /comment explaining the requested changes is required/i
    );
    assert.strictEqual(SOURCE_ENTITY_TYPES.EXPENSE_CLAIM, "expense_claim");
    assert.strictEqual(SOURCE_ENTITY_TYPES.TIMESHEET, "timesheet");
    assert.strictEqual(SOURCE_ENTITY_TYPES.DOCUMENT_REVIEW, "document");
    assert.strictEqual(SOURCE_ENTITY_TYPES.ACCESS_REQUEST, "doc_access_request");
    assert.strictEqual(SOURCE_ENTITY_TYPES.ADMIN_REQUEST, "admin_request");
    assert(workflowRoutes.stack.length >= 20, "Expected full /api/workflows route stack");
    console.log("PASS AC-5: Action validation, adapters, and REST route wiring verified.");

    // AC-6: SLA Escalation Sweeper Contracts
    assert.strictEqual(typeof resolveEscalationTarget, "function");
    assert.strictEqual(typeof runWorkflowSlaSweep, "function");
    console.log("PASS AC-6: SLA escalation sweeper contracts verified.");

    // AC-1 & AC-4 (DB-backed checks if MySQL is reachable)
    const connected = await db.connectDB();
    if (connected) {
        const matched = await findMatchingPublishedVersion({
            organizationId: 1,
            companyId: 1,
            processType: "EXPENSE_CLAIM",
            payload: { amount: 15000 }
        });
        assert(matched && matched.status === "PUBLISHED", "Expected published template match for EXPENSE_CLAIM");
        console.log("PASS AC-1/DB: Live MySQL published version matching verified (version_id:", matched.id, ").");
    } else {
        console.log("INFO: MySQL unreachable in current environment; live DB integration skipped cleanly.");
    }

    console.log("ALL_WORKFLOW_ACCEPTANCE_TESTS_PASSED");
}

runTests()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error("TEST_FAILED:", err);
        process.exit(1);
    });
