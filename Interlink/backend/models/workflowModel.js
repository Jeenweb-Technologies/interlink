const crypto = require("crypto");
const db = require("../config/db.js");

const SHORT_ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const generateShortId = (length = 6) => {
    const bytes = crypto.randomBytes(length);
    let out = "";
    for (let i = 0; i < length; i++) {
        out += SHORT_ID_ALPHABET[bytes[i] % SHORT_ID_ALPHABET.length];
    }
    return out;
};

const ALLOWED_PROCESS_TYPES = Object.freeze([
    "EXPENSE_CLAIM",
    "TIMESHEET",
    "DOCUMENT_REVIEW",
    "ACCESS_REQUEST",
    "ADMIN_REQUEST"
]);

const BLOCKED_PROCESS_KEYWORDS = Object.freeze([
    "purchase",
    "procurement",
    "purchase_request",
    "purchase_order",
    "pr_approval",
    "po_approval"
]);

class WorkflowValidationError extends Error {
    constructor(message, statusCode = 400, code = "WORKFLOW_VALIDATION_ERROR") {
        super(message);
        this.name = "WorkflowValidationError";
        this.statusCode = statusCode;
        this.code = code;
    }
}

/**
 * Safely parse JSON columns returned by mysql2 (string or already parsed object).
 */
const safeJsonParse = (value, fallback = null) => {
    if (value === null || value === undefined || value === "") return fallback;
    if (typeof value === "object") return value;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
};

/**
 * Enforce supported process types and strictly block purchase-request workflows.
 */
const assertAllowedProcessType = (processType, label = "process_type") => {
    const normalized = String(processType || "").trim().toUpperCase();
    const lower = normalized.toLowerCase();

    if (!normalized) {
        throw new WorkflowValidationError(`${label} is required.`);
    }
    if (BLOCKED_PROCESS_KEYWORDS.some((kw) => lower.includes(kw))) {
        throw new WorkflowValidationError(
            "Purchase-request approval workflows are strictly excluded from this platform.",
            400,
            "PURCHASE_WORKFLOW_EXCLUDED"
        );
    }
    if (!ALLOWED_PROCESS_TYPES.includes(normalized)) {
        throw new WorkflowValidationError(
            `Unsupported ${label}: '${processType}'. Allowed values: ${ALLOWED_PROCESS_TYPES.join(", ")}.`
        );
    }
    return normalized;
};

/**
 * Assert free-text workflow names/keys/descriptions do not introduce purchase-request approvals.
 */
const assertNoPurchaseWorkflowText = (...fields) => {
    for (const val of fields) {
        if (!val) continue;
        const lower = String(val).toLowerCase();
        if (
            lower.includes("purchase request") ||
            lower.includes("purchase_request") ||
            lower.includes("purchase order") ||
            lower.includes("purchase_order") ||
            lower.includes("pr approval") ||
            lower.includes("pr_approval")
        ) {
            throw new WorkflowValidationError(
                "Purchase-request approval workflows are strictly excluded from this platform.",
                400,
                "PURCHASE_WORKFLOW_EXCLUDED"
            );
        }
    }
};

const SYSTEM_TEMPLATE_SEEDS = [
    {
        workflow_key: "tpl_expense_claim_standard",
        name: "Tiered Expense Claim Approval",
        description: "Routes expense claims to Reporting Manager (up to limit) and Finance Reviewer with cross-step SoD and 24h/48h SLAs.",
        process_type: "EXPENSE_CLAIM",
        template_category: "Finance & Expenses",
        trigger_event: "ON_SUBMIT",
        priority_order: 10,
        conditions_json: {
            match_mode: "ALL",
            rules: [{ field: "amount", operator: "gte", value: 0 }]
        },
        sod_policy_json: {
            block_self_approval: true,
            block_repeat_approver_across_steps: true,
            block_conflicted_delegation: true
        },
        steps_json: [
            {
                step_key: "step_manager_review",
                step_order: 1,
                step_name: "Manager Approval",
                execution_mode: "SEQUENTIAL",
                completion_rule: "ALL",
                sla_hours: 24,
                max_approval_amount: 25000,
                escalation: {
                    enabled: true,
                    action: "ESCALATE_TO_ROLE",
                    target_type: "DEPARTMENT_HEAD"
                },
                assignees: [
                    {
                        branch_key: "manager_branch",
                        approver_type: "REPORTING_MANAGER",
                        fallback_type: "DEPARTMENT_HEAD",
                        label: "Reporting Manager"
                    }
                ]
            },
            {
                step_key: "step_finance_review",
                step_order: 2,
                step_name: "Finance Review",
                execution_mode: "SEQUENTIAL",
                completion_rule: "ALL",
                sla_hours: 48,
                max_approval_amount: null,
                escalation: {
                    enabled: true,
                    action: "NOTIFY_MANAGER",
                    target_type: "ADMIN_USER"
                },
                assignees: [
                    {
                        branch_key: "finance_branch",
                        approver_type: "FINANCE_REVIEWER",
                        fallback_type: "ADMIN_USER",
                        label: "Finance Reviewer"
                    }
                ]
            }
        ],
        outcomes_json: {
            on_approve: { target_status: "APPROVED", trigger_payout_queue: true },
            on_reject: { target_status: "REJECTED" },
            on_changes_requested: { target_status: "CLARIFICATION_REQUIRED" }
        }
    },
    {
        workflow_key: "tpl_timesheet_weekly",
        name: "Weekly Timesheet Sign-Off",
        description: "Routes submitted weekly timesheets to Project Manager or Reporting Manager with a 60-hour threshold check and 24h SLA.",
        process_type: "TIMESHEET",
        template_category: "Operations & Time",
        trigger_event: "ON_SUBMIT",
        priority_order: 20,
        conditions_json: {
            match_mode: "ALL",
            rules: [{ field: "hours", operator: "gt", value: 0 }]
        },
        sod_policy_json: {
            block_self_approval: true,
            block_repeat_approver_across_steps: true,
            block_conflicted_delegation: true
        },
        steps_json: [
            {
                step_key: "step_ts_manager",
                step_order: 1,
                step_name: "Project / Reporting Manager Review",
                execution_mode: "SEQUENTIAL",
                completion_rule: "ALL",
                sla_hours: 24,
                max_approval_quantity: 60,
                escalation: {
                    enabled: true,
                    action: "ESCALATE_TO_ROLE",
                    target_type: "DEPARTMENT_HEAD"
                },
                assignees: [
                    {
                        branch_key: "ts_mgr_branch",
                        approver_type: "PROJECT_MANAGER",
                        fallback_type: "REPORTING_MANAGER",
                        label: "Project / Reporting Manager"
                    }
                ]
            }
        ],
        outcomes_json: {
            on_approve: { target_status: "APPROVED", lock_timesheet: true },
            on_reject: { target_status: "REJECTED", lock_timesheet: false },
            on_changes_requested: { target_status: "DRAFT", lock_timesheet: false }
        }
    },
    {
        workflow_key: "tpl_document_parallel_review",
        name: "Multi-Stage Parallel Document Review",
        description: "Parallel departmental and compliance review followed by final Department Head sign-off before releasing a document.",
        process_type: "DOCUMENT_REVIEW",
        template_category: "Document Governance",
        trigger_event: "ON_SUBMIT",
        priority_order: 15,
        conditions_json: {
            match_mode: "ALL",
            rules: []
        },
        sod_policy_json: {
            block_self_approval: true,
            block_repeat_approver_across_steps: true,
            block_conflicted_delegation: true
        },
        steps_json: [
            {
                step_key: "step_doc_parallel_review",
                step_order: 1,
                step_name: "Parallel Peer & Compliance Review",
                execution_mode: "PARALLEL",
                completion_rule: "ALL",
                sla_hours: 48,
                escalation: {
                    enabled: true,
                    action: "NOTIFY_MANAGER",
                    target_type: "DEPARTMENT_HEAD"
                },
                assignees: [
                    {
                        branch_key: "dept_lead_review",
                        approver_type: "REPORTING_MANAGER",
                        fallback_type: "DEPARTMENT_HEAD",
                        label: "Manager Review"
                    },
                    {
                        branch_key: "governance_review",
                        approver_type: "DEPARTMENT_HEAD",
                        fallback_type: "ADMIN_USER",
                        label: "Department / Governance Sign-Off"
                    }
                ]
            },
            {
                step_key: "step_doc_final_release",
                step_order: 2,
                step_name: "Final Release Authorization",
                execution_mode: "SEQUENTIAL",
                completion_rule: "ALL",
                sla_hours: 24,
                escalation: {
                    enabled: true,
                    action: "NOTIFY_MANAGER",
                    target_type: "ADMIN_USER"
                },
                assignees: [
                    {
                        branch_key: "final_release_branch",
                        approver_type: "ADMIN_USER",
                        label: "Release Administrator"
                    }
                ]
            }
        ],
        outcomes_json: {
            on_approve: { target_status: "active" },
            on_reject: { target_status: "rejected" },
            on_changes_requested: { target_status: "pending_approval" }
        }
    },
    {
        workflow_key: "tpl_access_request_fast",
        name: "Restricted Access Request Approval",
        description: "Fast-track access request routed in parallel (any one approver) to Resource Owner or Department Head with 12h SLA.",
        process_type: "ACCESS_REQUEST",
        template_category: "Security & Access",
        trigger_event: "ON_SUBMIT",
        priority_order: 10,
        conditions_json: {
            match_mode: "ALL",
            rules: []
        },
        sod_policy_json: {
            block_self_approval: true,
            block_repeat_approver_across_steps: false,
            block_conflicted_delegation: true
        },
        steps_json: [
            {
                step_key: "step_access_gate",
                step_order: 1,
                step_name: "Owner or Department Head Approval",
                execution_mode: "PARALLEL",
                completion_rule: "ANY",
                sla_hours: 12,
                escalation: {
                    enabled: true,
                    action: "ESCALATE_TO_ROLE",
                    target_type: "ADMIN_USER"
                },
                assignees: [
                    {
                        branch_key: "resource_owner_branch",
                        approver_type: "RESOURCE_OWNER",
                        fallback_type: "DEPARTMENT_HEAD",
                        label: "Resource Owner"
                    },
                    {
                        branch_key: "dept_head_branch",
                        approver_type: "DEPARTMENT_HEAD",
                        fallback_type: "ADMIN_USER",
                        label: "Department Head"
                    }
                ]
            }
        ],
        outcomes_json: {
            on_approve: { target_status: "approved", auto_grant_permission: true },
            on_reject: { target_status: "denied" },
            on_changes_requested: { target_status: "pending" }
        }
    },
    {
        workflow_key: "tpl_admin_request_standard",
        name: "Administrative Request Approval",
        description: "Two-step approval for device exceptions, shift changes, and allowance overrides with Reporting Manager and Admin sign-off.",
        process_type: "ADMIN_REQUEST",
        template_category: "Administration",
        trigger_event: "ON_SUBMIT",
        priority_order: 30,
        conditions_json: {
            match_mode: "ALL",
            rules: []
        },
        sod_policy_json: {
            block_self_approval: true,
            block_repeat_approver_across_steps: true,
            block_conflicted_delegation: true
        },
        steps_json: [
            {
                step_key: "step_admin_mgr",
                step_order: 1,
                step_name: "Manager Endorsement",
                execution_mode: "SEQUENTIAL",
                completion_rule: "ALL",
                sla_hours: 24,
                escalation: {
                    enabled: true,
                    action: "ESCALATE_TO_ROLE",
                    target_type: "DEPARTMENT_HEAD"
                },
                assignees: [
                    {
                        branch_key: "admin_mgr_branch",
                        approver_type: "REPORTING_MANAGER",
                        fallback_type: "DEPARTMENT_HEAD",
                        label: "Reporting Manager"
                    }
                ]
            },
            {
                step_key: "step_admin_ops",
                step_order: 2,
                step_name: "Administrator Approval",
                execution_mode: "SEQUENTIAL",
                completion_rule: "ALL",
                sla_hours: 24,
                escalation: {
                    enabled: true,
                    action: "NOTIFY_MANAGER",
                    target_type: "ADMIN_USER"
                },
                assignees: [
                    {
                        branch_key: "admin_ops_branch",
                        approver_type: "ADMIN_USER",
                        label: "Company Administrator"
                    }
                ]
            }
        ],
        outcomes_json: {
            on_approve: { target_status: "APPROVED" },
            on_reject: { target_status: "REJECTED" },
            on_changes_requested: { target_status: "CHANGES_REQUESTED" }
        }
    }
];

const seededTemplateScopes = new Set();

/**
 * Seed system workflow templates idempotently for an organization & company.
 */
const seedWorkflowTemplates = async (organizationId = 1, companyId = 1) => {
    const scopeKey = `${organizationId}:${companyId}`;
    if (seededTemplateScopes.has(scopeKey)) return;

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        for (const tpl of SYSTEM_TEMPLATE_SEEDS) {
            assertAllowedProcessType(tpl.process_type);
            assertNoPurchaseWorkflowText(tpl.workflow_key, tpl.name, tpl.description);

            const [existing] = await conn.execute(
                `SELECT id, active_version_id FROM workflow_definitions
                 WHERE organization_id = ? AND company_id = ? AND workflow_key = ?
                 LIMIT 1`,
                [organizationId, companyId, tpl.workflow_key]
            );

            if (existing.length > 0) continue;

            const [defRes] = await conn.execute(
                `INSERT INTO workflow_definitions
                 (organization_id, company_id, workflow_key, name, description, process_type, is_template, template_category, is_active, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, NULL)`,
                [
                    organizationId,
                    companyId,
                    tpl.workflow_key,
                    tpl.name,
                    tpl.description,
                    tpl.process_type,
                    tpl.template_category
                ]
            );
            const definitionId = defRes.insertId;

            const [verRes] = await conn.execute(
                `INSERT INTO workflow_versions
                 (definition_id, version_number, status, trigger_event, priority_order, conditions_json, steps_json, outcomes_json, sod_policy_json, change_notes, published_at)
                 VALUES (?, 1, 'PUBLISHED', ?, ?, ?, ?, ?, ?, 'System template initial version', NOW())`,
                [
                    definitionId,
                    tpl.trigger_event,
                    tpl.priority_order,
                    JSON.stringify(tpl.conditions_json),
                    JSON.stringify(tpl.steps_json),
                    JSON.stringify(tpl.outcomes_json),
                    JSON.stringify(tpl.sod_policy_json)
                ]
            );

            await conn.execute(
                `UPDATE workflow_definitions SET active_version_id = ? WHERE id = ?`,
                [verRes.insertId, definitionId]
            );
        }

        await conn.commit();
        seededTemplateScopes.add(scopeKey);
    } catch (err) {
        await conn.rollback();
        console.warn("[Workflow] Template seeding notice:", err.message);
    } finally {
        conn.release();
    }
};

/**
 * Initialize all Workflow & Approval Management tables.
 */
const initWorkflowTables = async () => {
    // 1. Workflow Definitions (logical workflow identity + templates)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_definitions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            workflow_key VARCHAR(120) NOT NULL,
            name VARCHAR(180) NOT NULL,
            description TEXT NULL,
            process_type ENUM('EXPENSE_CLAIM', 'TIMESHEET', 'DOCUMENT_REVIEW', 'ACCESS_REQUEST', 'ADMIN_REQUEST') NOT NULL,
            is_template TINYINT(1) NOT NULL DEFAULT 0,
            template_category VARCHAR(100) NULL,
            active_version_id INT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_wf_def_key (organization_id, company_id, workflow_key),
            INDEX idx_wf_def_proc (organization_id, company_id, process_type, is_active, is_template)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Workflow Versions (immutable published snapshots; edits create new DRAFT versions)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_versions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            definition_id INT NOT NULL,
            version_number INT NOT NULL DEFAULT 1,
            status ENUM('DRAFT', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
            trigger_event ENUM('ON_SUBMIT', 'ON_RESUBMIT', 'ON_THRESHOLD_BREACH') NOT NULL DEFAULT 'ON_SUBMIT',
            priority_order INT NOT NULL DEFAULT 100,
            conditions_json JSON NULL,
            steps_json JSON NOT NULL,
            outcomes_json JSON NULL,
            sod_policy_json JSON NULL,
            change_notes VARCHAR(500) NULL,
            created_by INT NULL,
            published_by INT NULL,
            published_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_wf_ver_num (definition_id, version_number),
            INDEX idx_wf_ver_status (definition_id, status, priority_order),
            FOREIGN KEY (definition_id) REFERENCES workflow_definitions(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Workflow Instances (pinned to workflow_version_id + frozen_definition_json at submission)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_instances (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            instance_code VARCHAR(40) NOT NULL UNIQUE,
            definition_id INT NOT NULL,
            workflow_version_id INT NOT NULL,
            frozen_definition_json JSON NOT NULL,
            process_type ENUM('EXPENSE_CLAIM', 'TIMESHEET', 'DOCUMENT_REVIEW', 'ACCESS_REQUEST', 'ADMIN_REQUEST') NOT NULL,
            source_entity_type VARCHAR(80) NOT NULL,
            source_entity_id INT NOT NULL,
            requester_id INT NOT NULL,
            department_id INT NULL,
            request_title VARCHAR(255) NOT NULL,
            request_amount DECIMAL(14, 2) NULL,
            request_quantity DECIMAL(10, 2) NULL,
            currency VARCHAR(10) NOT NULL DEFAULT 'INR',
            payload_snapshot_json JSON NULL,
            current_step_order INT NOT NULL DEFAULT 1,
            status ENUM('IN_PROGRESS', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'ESCALATED') NOT NULL DEFAULT 'IN_PROGRESS',
            sla_due_at DATETIME NULL,
            started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            completed_at TIMESTAMP NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wf_inst_comp_status (organization_id, company_id, status, process_type),
            INDEX idx_wf_inst_source (source_entity_type, source_entity_id),
            INDEX idx_wf_inst_requester (requester_id, status),
            INDEX idx_wf_inst_ver (workflow_version_id, status),
            FOREIGN KEY (definition_id) REFERENCES workflow_definitions(id),
            FOREIGN KEY (workflow_version_id) REFERENCES workflow_versions(id),
            FOREIGN KEY (requester_id) REFERENCES users(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Workflow Instance Steps (sequential stages & parallel stage containers)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_instance_steps (
            id INT AUTO_INCREMENT PRIMARY KEY,
            instance_id INT NOT NULL,
            step_key VARCHAR(80) NOT NULL,
            step_order INT NOT NULL DEFAULT 1,
            step_name VARCHAR(150) NOT NULL,
            execution_mode ENUM('SEQUENTIAL', 'PARALLEL') NOT NULL DEFAULT 'SEQUENTIAL',
            completion_rule ENUM('ALL', 'ANY') NOT NULL DEFAULT 'ALL',
            status ENUM('PENDING', 'ACTIVE', 'COMPLETED', 'REJECTED', 'CHANGES_REQUESTED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
            sla_hours INT NULL,
            sla_due_at DATETIME NULL,
            escalated_at TIMESTAMP NULL,
            activated_at TIMESTAMP NULL,
            completed_at TIMESTAMP NULL,
            INDEX idx_wf_step_inst (instance_id, step_order, status),
            INDEX idx_wf_step_sla (status, sla_due_at, escalated_at),
            FOREIGN KEY (instance_id) REFERENCES workflow_instances(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Workflow Step Tasks (individual approver tasks — 1 for sequential, N for parallel branches)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_step_tasks (
            id INT AUTO_INCREMENT PRIMARY KEY,
            instance_id INT NOT NULL,
            step_id INT NOT NULL,
            branch_key VARCHAR(80) NOT NULL DEFAULT 'default',
            assigned_user_id INT NULL,
            assigned_role_id INT NULL,
            approver_source_type VARCHAR(50) NOT NULL,
            original_assignee_id INT NULL,
            delegated_from_user_id INT NULL,
            delegation_id INT NULL,
            approval_limit_applied DECIMAL(14, 2) NULL,
            status ENUM('PENDING', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'REASSIGNED', 'SKIPPED_SOD', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
            acted_by INT NULL,
            acted_at TIMESTAMP NULL,
            decision_comment TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wf_task_inbox (assigned_user_id, status),
            INDEX idx_wf_task_role (assigned_role_id, status),
            INDEX idx_wf_task_step (step_id, status),
            INDEX idx_wf_task_inst (instance_id, status),
            FOREIGN KEY (instance_id) REFERENCES workflow_instances(id) ON DELETE CASCADE,
            FOREIGN KEY (step_id) REFERENCES workflow_instance_steps(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Workflow Delegations (Out-of-Office / standing backup rules)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_delegations (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            delegator_id INT NOT NULL,
            delegatee_id INT NOT NULL,
            start_at DATETIME NOT NULL,
            end_at DATETIME NOT NULL,
            reason VARCHAR(255) NULL,
            created_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wf_del_lookup (organization_id, company_id, delegator_id, start_at, end_at),
            INDEX idx_wf_del_delegatee (delegatee_id),
            FOREIGN KEY (delegator_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (delegatee_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Workflow Approval Limits (role/user/dept-role monetary & quantitative authority caps)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_approval_limits (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            scope_type ENUM('USER_TYPE', 'USER', 'DEPARTMENT_ROLE') NOT NULL,
            scope_id INT NOT NULL,
            process_type ENUM('EXPENSE_CLAIM', 'TIMESHEET', 'DOCUMENT_REVIEW', 'ACCESS_REQUEST', 'ADMIN_REQUEST') NOT NULL,
            max_amount DECIMAL(14, 2) NULL,
            max_hours DECIMAL(8, 2) NULL,
            currency VARCHAR(10) NOT NULL DEFAULT 'INR',
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            updated_by INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_wf_limit_scope (organization_id, company_id, scope_type, scope_id, process_type),
            INDEX idx_wf_limit_lookup (organization_id, company_id, process_type, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Workflow Audit Logs (append-only immutable history)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS workflow_audit_logs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            instance_id INT NOT NULL,
            step_id INT NULL,
            task_id INT NULL,
            actor_id INT NULL,
            on_behalf_of_user_id INT NULL,
            action_type ENUM(
                'TRIGGERED',
                'STEP_ACTIVATED',
                'APPROVED',
                'REJECTED',
                'CHANGES_REQUESTED',
                'RESUBMITTED',
                'DELEGATED',
                'REASSIGNED',
                'ESCALATED',
                'SOD_BLOCKED',
                'LIMIT_EXCEEDED',
                'COMPLETED',
                'CANCELLED'
            ) NOT NULL,
            from_status VARCHAR(50) NULL,
            to_status VARCHAR(50) NULL,
            comment TEXT NULL,
            metadata_json JSON NULL,
            ip_address VARCHAR(64) NULL,
            device_id VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_wf_audit_inst (instance_id, created_at),
            INDEX idx_wf_audit_comp (organization_id, company_id, action_type, created_at),
            FOREIGN KEY (instance_id) REFERENCES workflow_instances(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await seedWorkflowTemplates(1, 1);
    console.log("[Workflow] Workflow & Approval Management tables verified and ready.");
};

module.exports = {
    ALLOWED_PROCESS_TYPES,
    BLOCKED_PROCESS_KEYWORDS,
    WorkflowValidationError,
    safeJsonParse,
    generateShortId,
    assertAllowedProcessType,
    assertNoPurchaseWorkflowText,
    seedWorkflowTemplates,
    initWorkflowTables
};
