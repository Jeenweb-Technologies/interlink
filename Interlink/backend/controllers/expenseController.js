const path = require("path");
const db = require("../config/db.js");
const { persistUploadedFile } = require("../middleware/uploadMiddleware.js");
const storageService = require("../services/storageService.js");
const {
    syncModuleSubmissionToWorkflow,
    syncModuleDecisionToWorkflow
} = require("../services/workflowAdapters.js");
const {
    ensureCompanyExpenseDefaults,
    safeJsonParse,
    generateClaimCode,
    generateBatchCode
} = require("../models/expenseModel.js");
const {
    getCompanyExpenseSettings,
    resolveUserAllowanceProfile,
    validateAndNormalizeClaimItems
} = require("../services/expensePolicyService.js");
const {
    computeFileSha256,
    findDuplicateReceiptsByHash,
    detectDuplicatesForClaimItems
} = require("../services/expenseDuplicateService.js");
const {
    buildApprovalChainForClaim,
    syncProjectExpenseCosts,
    logExpenseHistory,
    notifyExpenseStakeholder
} = require("../services/expenseRoutingService.js");
const {
    buildAccountingExportRows,
    convertRowsToCsv,
    recordExportAudit
} = require("../services/expenseExportService.js");
const { createAuditLog, logRequestAudit } = require("../models/auditLogModel.js");

const ALLOWED_RECEIPT_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf"]);

const getDeviceId = (req) => req.headers["x-device-id"] || req.headers["device-id"] || "Unknown";

const getUserExpensePerms = async (user) => {
    const isAdmin = ["admin", "super admin", "super_admin", "developer"].includes(String(user?.role || "").toLowerCase());
    if (isAdmin) {
        return {
            isAdmin: true,
            canRead: true,
            canWrite: true,
            canApprove: true,
            canFinance: true,
            canSettings: true,
            canReports: true
        };
    }

    const perms = {
        isAdmin: false,
        canRead: false,
        canWrite: false,
        canApprove: false,
        canFinance: false,
        canSettings: false,
        canReports: false
    };

    if (!user?.id) return perms;
    const [uRows] = await db.execute("SELECT user_type_id FROM users WHERE id = ? LIMIT 1", [user.id]);
    const userTypeId = uRows[0]?.user_type_id;
    if (!userTypeId) return perms;

    const [rows] = await db.execute(
        `SELECT master_name, can_read, can_write, can_update, can_delete
         FROM user_type_permissions
         WHERE user_type_id = ?
           AND master_name IN ('expenses', 'expense_approvals', 'expense_finance', 'expense_settings', 'expense_reports')`,
        [userTypeId]
    );

    for (const r of rows) {
        if (r.master_name === "expenses") {
            perms.canRead = Boolean(r.can_read);
            perms.canWrite = Boolean(r.can_write || r.can_update);
        } else if (r.master_name === "expense_approvals") {
            perms.canApprove = Boolean(r.can_read || r.can_write || r.can_update);
        } else if (r.master_name === "expense_finance") {
            perms.canFinance = Boolean(r.can_read || r.can_write || r.can_update);
        } else if (r.master_name === "expense_settings") {
            perms.canSettings = Boolean(r.can_read && (r.can_write || r.can_update));
        } else if (r.master_name === "expense_reports") {
            perms.canReports = Boolean(r.can_read);
        }
    }

    return perms;
};

const emitExpenseSocket = (req, userIds = [], payload = {}) => {
    try {
        const io = req.app?.get("io");
        if (!io) return;
        for (const uid of [...new Set(userIds.filter(Boolean))]) {
            io.to(`user_${uid}`).emit("expense:updated", payload);
        }
    } catch (_) {}
};

// ─── METADATA & ALLOWANCES ───────────────────────────────────────────────────

exports.getExpenseMetadata = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        await ensureCompanyExpenseDefaults(organizationId, companyId);

        const perms = await getUserExpensePerms(req.user);
        const profile = await resolveUserAllowanceProfile(req.user.id, organizationId, companyId);

        const [
            [categories],
            [projects],
            [tasks],
            [departments],
            [users],
            [userTypes],
            [fxRates]
        ] = await Promise.all([
            db.execute(
                `SELECT * FROM expense_categories
                 WHERE organization_id = ? AND company_id = ?
                 ORDER BY is_active DESC, name ASC`,
                [organizationId, companyId]
            ),
            db.execute(
                `SELECT id, code, name, status, currency, owner_id
                 FROM projects
                 WHERE tenant_id = ? AND company_id = ? AND deleted_at IS NULL AND status NOT IN ('archived', 'cancelled')
                 ORDER BY name ASC`,
                [organizationId, companyId]
            ),
            db.execute(
                `SELECT id, task_code, title, project_id, status
                 FROM tasks
                 WHERE tenant_id = ? AND company_id = ? AND deleted_at IS NULL
                 ORDER BY id DESC LIMIT 500`,
                [organizationId, companyId]
            ),
            db.execute(
                `SELECT id, department_name, head_user_id, cost_center_code
                 FROM departments
                 WHERE (company_id = ? OR company_id IS NULL) AND status = 'ACTIVE'
                 ORDER BY department_name ASC`,
                [companyId]
            ),
            db.execute(
                `SELECT id, name, username, email, designation, department_id, manager_id, user_type_id
                 FROM users
                 WHERE organization_id = ? AND active = 1
                 ORDER BY name ASC`,
                [organizationId]
            ),
            db.execute(`SELECT id, type_name FROM user_types ORDER BY type_name ASC`),
            db.execute(
                `SELECT * FROM expense_fx_rates
                 WHERE organization_id = ? AND company_id = ?
                 ORDER BY from_currency ASC, to_currency ASC`,
                [organizationId, companyId]
            )
        ]);

        return res.status(200).json({
            success: true,
            data: {
                permissions: perms,
                allowanceProfile: profile,
                settings: profile.settings,
                baseCurrency: profile.base_currency,
                currencies: ["INR", "USD", "EUR", "GBP", "AED", "SGD", "CAD", "AUD"],
                categories,
                projects,
                tasks,
                departments,
                users,
                userTypes,
                fxRates
            }
        });
    } catch (err) {
        console.error("getExpenseMetadata error:", err);
        return res.status(500).json({ success: false, message: "Failed to load expense metadata." });
    }
};

exports.getMyAllowances = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const profile = await resolveUserAllowanceProfile(req.user.id, organizationId, companyId);
        return res.status(200).json({ success: true, data: profile });
    } catch (err) {
        console.error("getMyAllowances error:", err);
        return res.status(500).json({ success: false, message: "Failed to resolve employee allowances." });
    }
};

// ─── RECEIPT UPLOAD & DUPLICATE DETECTION ────────────────────────────────────

exports.uploadReceipt = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: "No receipt file uploaded." });
        }

        const ext = path.extname(req.file.originalname || "").toLowerCase();
        if (!ALLOWED_RECEIPT_EXTS.has(ext)) {
            return res.status(400).json({
                success: false,
                message: "Unsupported receipt format. Please upload JPG, PNG, WEBP, GIF, or PDF."
            });
        }

        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const excludeClaimId = req.body.claim_id ? parseInt(req.body.claim_id, 10) : null;

        const sha256Hash = await computeFileSha256(req.file.path);
        const matches = await findDuplicateReceiptsByHash(organizationId, sha256Hash, excludeClaimId);

        const stored = await persistUploadedFile(req, req.file, "public");
        const publicPath = `/uploads/${stored.key}`;
        const [ins] = await db.execute(
            `INSERT INTO expense_receipts
             (organization_id, company_id, claim_id, claim_item_id, uploaded_by, file_name, file_path, mime_type, file_size, sha256_hash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                organizationId,
                companyId,
                excludeClaimId || null,
                req.body.claim_item_id ? parseInt(req.body.claim_item_id, 10) : null,
                req.user.id,
                req.file.originalname,
                publicPath,
                req.file.mimetype,
                req.file.size,
                sha256Hash
            ]
        );

        return res.status(201).json({
            success: true,
            receipt: {
                id: ins.insertId,
                file_name: req.file.originalname,
                file_path: publicPath,
                mime_type: req.file.mimetype,
                file_size: req.file.size,
                sha256_hash: sha256Hash
            },
            duplicateCheck: {
                isDuplicate: matches.length > 0,
                matches
            }
        });
    } catch (err) {
        console.error("uploadReceipt error:", err);
        return res.status(500).json({ success: false, message: "Failed to upload receipt." });
    }
};

exports.deleteReceipt = async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await db.execute("SELECT * FROM expense_receipts WHERE id = ? LIMIT 1", [id]);
        if (!rows.length) return res.status(404).json({ success: false, message: "Receipt not found." });

        const rec = rows[0];
        if (Number(rec.uploaded_by) !== Number(req.user.id)) {
            const perms = await getUserExpensePerms(req.user);
            if (!perms.isAdmin && !perms.canFinance) {
                return res.status(403).json({ success: false, message: "Not authorized to remove this receipt." });
            }
        }

        await db.execute("DELETE FROM expense_receipts WHERE id = ?", [id]);
        if (rec.file_path && String(rec.file_path).startsWith("/uploads/")) {
            const relKey = rec.file_path.replace(/^\/uploads\//, "").replace(/^\/+/, "");
            if (relKey) {
                await storageService.deleteObject({
                    tenant: req.tenant,
                    scope: "public",
                    key: relKey
                }).catch(() => {});
            }
        }
        return res.status(200).json({ success: true, message: "Receipt deleted." });
    } catch (err) {
        console.error("deleteReceipt error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete receipt." });
    }
};

// ─── CLAIMS LIST, DETAIL, CREATE, UPDATE, SUBMIT ─────────────────────────────

const fetchFullClaimById = async (claimId) => {
    const [claimRows] = await db.execute(
        `SELECT ec.*,
                u.name AS claimant_name, u.email AS claimant_email, u.employee_code AS claimant_employee_code, u.designation AS claimant_designation,
                d.department_name, d.cost_center_code,
                ear.name AS matched_rule_name,
                pb.name AS paid_by_name,
                erb.batch_code
         FROM expense_claims ec
         JOIN users u ON u.id = ec.user_id
         LEFT JOIN departments d ON d.id = ec.department_id
         LEFT JOIN expense_approval_rules ear ON ear.id = ec.matched_rule_id
         LEFT JOIN users pb ON pb.id = ec.paid_by
         LEFT JOIN expense_reimbursement_batches erb ON erb.id = ec.reimbursement_batch_id
         WHERE ec.id = ? AND ec.deleted_at IS NULL
         LIMIT 1`,
        [claimId]
    );
    if (!claimRows.length) return null;

    const claim = {
        ...claimRows[0],
        policy_summary_json: safeJsonParse(claimRows[0].policy_summary_json, [])
    };

    const [items] = await db.execute(
        `SELECT eci.*,
                cat.name AS category_name, cat.code AS category_code, cat.gl_account_code, cat.category_type,
                p.name AS project_name, p.code AS project_code,
                t.title AS task_title, t.task_code,
                pol.name AS policy_name
         FROM expense_claim_items eci
         LEFT JOIN expense_categories cat ON cat.id = eci.category_id
         LEFT JOIN projects p ON p.id = eci.project_id
         LEFT JOIN tasks t ON t.id = eci.task_id
         LEFT JOIN expense_allowance_policies pol ON pol.id = eci.policy_id
         WHERE eci.claim_id = ?
         ORDER BY eci.line_number ASC, eci.id ASC`,
        [claimId]
    );

    const [receipts] = await db.execute(
        `SELECT er.*, u.name AS uploader_name
         FROM expense_receipts er
         LEFT JOIN users u ON u.id = er.uploaded_by
         WHERE er.claim_id = ?
         ORDER BY er.id ASC`,
        [claimId]
    );

    const receiptsByItem = new Map();
    for (const r of receipts) {
        const key = r.claim_item_id || 0;
        if (!receiptsByItem.has(key)) receiptsByItem.set(key, []);
        receiptsByItem.get(key).push(r);
    }

    claim.items = items.map((it) => ({
        ...it,
        duplicate_details_json: safeJsonParse(it.duplicate_details_json, []),
        receipts: receiptsByItem.get(it.id) || []
    }));
    claim.receipts = receipts;

    const [steps] = await db.execute(
        `SELECT eas.*,
                au.name AS assigned_user_name, au.email AS assigned_user_email,
                ut.type_name AS assigned_user_type_name,
                act.name AS acted_by_name
         FROM expense_approval_steps eas
         LEFT JOIN users au ON au.id = eas.assigned_user_id
         LEFT JOIN user_types ut ON ut.id = eas.assigned_user_type_id
         LEFT JOIN users act ON act.id = eas.acted_by
         WHERE eas.claim_id = ?
         ORDER BY eas.step_order ASC`,
        [claimId]
    );
    claim.approval_steps = steps;

    const [history] = await db.execute(
        `SELECT eah.*, u.name AS actor_name, u.designation AS actor_designation
         FROM expense_audit_history eah
         LEFT JOIN users u ON u.id = eah.actor_id
         WHERE eah.claim_id = ?
         ORDER BY eah.created_at ASC, eah.id ASC`,
        [claimId]
    );
    claim.audit_history = history.map((h) => ({
        ...h,
        metadata_json: safeJsonParse(h.metadata_json, null)
    }));

    return claim;
};

exports.listClaims = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        const { scope = "mine", status, reimbursement_status, project_id, search } = req.query;
        const where = ["ec.organization_id = ?", "ec.company_id = ?", "ec.deleted_at IS NULL"];
        const params = [organizationId, companyId];

        const canSeeAll = perms.isAdmin || perms.canFinance || perms.canReports;
        if (scope !== "all" || !canSeeAll) {
            where.push("ec.user_id = ?");
            params.push(req.user.id);
        }

        if (status && status !== "ALL") {
            where.push("ec.status = ?");
            params.push(status);
        }
        if (reimbursement_status && reimbursement_status !== "ALL") {
            where.push("ec.reimbursement_status = ?");
            params.push(reimbursement_status);
        }
        if (project_id) {
            where.push("EXISTS (SELECT 1 FROM expense_claim_items eci WHERE eci.claim_id = ec.id AND eci.project_id = ?)");
            params.push(parseInt(project_id, 10));
        }
        if (search && search.trim()) {
            const term = `%${search.trim()}%`;
            where.push("(ec.claim_code LIKE ? OR ec.title LIKE ? OR u.name LIKE ? OR ec.payment_reference LIKE ?)");
            params.push(term, term, term, term);
        }

        const [rows] = await db.execute(
            `SELECT ec.*,
                    u.name AS claimant_name, u.designation AS claimant_designation,
                    d.department_name,
                    (SELECT COUNT(*) FROM expense_claim_items eci WHERE eci.claim_id = ec.id) AS line_count,
                    (SELECT COUNT(*) FROM expense_receipts er WHERE er.claim_id = ec.id) AS receipt_count
             FROM expense_claims ec
             JOIN users u ON u.id = ec.user_id
             LEFT JOIN departments d ON d.id = ec.department_id
             WHERE ${where.join(" AND ")}
             ORDER BY ec.updated_at DESC, ec.id DESC
             LIMIT 300`,
            params
        );

        return res.status(200).json({ success: true, claims: rows });
    } catch (err) {
        console.error("listClaims error:", err);
        return res.status(500).json({ success: false, message: "Failed to fetch expense claims." });
    }
};

exports.getClaimById = async (req, res) => {
    try {
        const { id } = req.params;
        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Expense claim not found." });

        const perms = await getUserExpensePerms(req.user);
        const isOwner = Number(claim.user_id) === Number(req.user.id);
        const isStepActor = claim.approval_steps.some(
            (s) => Number(s.assigned_user_id) === Number(req.user.id) || Number(s.acted_by) === Number(req.user.id)
        );

        if (!isOwner && !isStepActor && !perms.isAdmin && !perms.canApprove && !perms.canFinance && !perms.canReports) {
            return res.status(403).json({ success: false, message: "Access denied to this expense claim." });
        }

        return res.status(200).json({ success: true, claim });
    } catch (err) {
        console.error("getClaimById error:", err);
        return res.status(500).json({ success: false, message: "Failed to load expense claim." });
    }
};

const saveClaimItemsAndReceipts = async ({ claimId, items, userId }) => {
    await db.execute("DELETE FROM expense_claim_items WHERE claim_id = ?", [claimId]);

    for (const item of items) {
        const [insItem] = await db.execute(
            `INSERT INTO expense_claim_items
             (claim_id, line_number, line_type, expense_date, category_id, project_id, task_id, is_billable, merchant_name, description, currency, amount, fx_rate, base_amount, distance_units, distance_unit, rate_applied, per_diem_days, origin_location, destination_location, policy_id, policy_warning, is_over_limit, duplicate_flag, duplicate_details_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                claimId,
                item.line_number,
                item.line_type,
                item.expense_date,
                item.category_id,
                item.project_id,
                item.task_id,
                item.is_billable,
                item.merchant_name,
                item.description,
                item.currency,
                item.amount,
                item.fx_rate,
                item.base_amount,
                item.distance_units,
                item.distance_unit,
                item.rate_applied,
                item.per_diem_days,
                item.origin_location,
                item.destination_location,
                item.policy_id,
                item.policy_warning,
                item.is_over_limit,
                item.duplicate_flag || "NONE",
                item.duplicate_details ? JSON.stringify(item.duplicate_details) : null
            ]
        );

        if (Array.isArray(item.receipt_ids) && item.receipt_ids.length > 0) {
            const placeholders = item.receipt_ids.map(() => "?").join(", ");
            await db.execute(
                `UPDATE expense_receipts
                 SET claim_id = ?, claim_item_id = ?
                 WHERE id IN (${placeholders}) AND uploaded_by = ?`,
                [claimId, insItem.insertId, ...item.receipt_ids, userId]
            );
        }
    }
};

const executeClaimSubmission = async ({ req, claimId, isResubmit = false, replyComment = null }) => {
    const organizationId = req.user.organization_id || 1;
    const companyId = req.user.company_id || 1;
    const claim = await fetchFullClaimById(claimId);
    if (!claim) throw new Error("Claim not found.");

    if (!claim.items || claim.items.length === 0) {
        throw new Error("Add at least one expense line item before submitting.");
    }

    const settings = await getCompanyExpenseSettings(organizationId, companyId);
    if (settings.block_duplicate_receipts && claim.has_duplicate_flags) {
        throw new Error("Duplicate receipt detected. Your organization policy blocks submitting duplicate receipts.");
    }

    const routing = await buildApprovalChainForClaim({
        claim,
        items: claim.items,
        organizationId,
        companyId
    });

    const approvedAtSql = routing.initialStatus === "APPROVED" ? ", approved_at = NOW(), approved_base_amount = total_base_amount" : "";
    await db.execute(
        `UPDATE expense_claims
         SET status = ?, current_step_order = ?, matched_rule_id = ?, submitted_at = COALESCE(submitted_at, NOW()) ${approvedAtSql}
         WHERE id = ?`,
        [routing.initialStatus, routing.currentStepOrder, routing.ruleId, claimId]
    );

    await logExpenseHistory({
        organizationId,
        claimId,
        actorId: req.user.id,
        actorName: req.user.name || req.user.username,
        deviceId: getDeviceId(req),
        companyId,
        actionType: isResubmit ? "RESUBMITTED" : "SUBMITTED",
        stepOrder: routing.currentStepOrder,
        comment: replyComment || null,
        metadata: {
            total_base_amount: claim.total_base_amount,
            base_currency: claim.base_currency,
            next_status: routing.initialStatus
        }
    });

    if (routing.initialStatus === "APPROVED") {
        await syncProjectExpenseCosts(claimId, organizationId, companyId);
    } else {
        await syncModuleSubmissionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: claimId,
            triggerEvent: isResubmit ? "ON_RESUBMIT" : "ON_SUBMIT",
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });
    }

    if (routing.firstActiveStep?.assigned_user_id) {
        emitExpenseSocket(req, [routing.firstActiveStep.assigned_user_id], {
            type: "APPROVAL_ASSIGNED",
            claim_id: claimId,
            claim_code: claim.claim_code
        });
        await notifyExpenseStakeholder({
            userId: routing.firstActiveStep.assigned_user_id,
            subject: `[Interlink Expenses] Approval Needed: ${claim.claim_code}`,
            headline: `Expense Claim ${claim.claim_code} Awaiting Your Review`,
            bodyLines: [
                `<strong>Claimant:</strong> ${claim.claimant_name}`,
                `<strong>Title:</strong> ${claim.title}`,
                `<strong>Total:</strong> ${claim.base_currency} ${Number(claim.total_base_amount).toFixed(2)}`
            ],
            actionUrl: routing.initialStatus === "FINANCE_REVIEW" ? "/expenses/finance" : "/expenses/approvals"
        });
    }

    return await fetchFullClaimById(claimId);
};

exports.createClaim = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const { title, description, department_id, items = [], submitNow = false } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: "Claim title is required." });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: "At least one expense line item is required." });
        }

        const [uRows] = await db.execute("SELECT department_id FROM users WHERE id = ? LIMIT 1", [req.user.id]);
        const resolvedDeptId = department_id ? parseInt(department_id, 10) : (uRows[0]?.department_id || null);

        const validated = await validateAndNormalizeClaimItems({
            items,
            userId: req.user.id,
            organizationId,
            companyId
        });

        const dupCheck = await detectDuplicatesForClaimItems({
            organizationId,
            userId: req.user.id,
            items: validated.items
        });

        const claimCode = await generateClaimCode(organizationId);
        const [ins] = await db.execute(
            `INSERT INTO expense_claims
             (organization_id, company_id, claim_code, user_id, department_id, title, description, base_currency, total_base_amount, status, has_policy_warnings, has_duplicate_flags, policy_summary_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`,
            [
                organizationId,
                companyId,
                claimCode,
                req.user.id,
                resolvedDeptId,
                title.trim(),
                description ? description.trim() : null,
                validated.base_currency,
                validated.total_base_amount,
                validated.has_policy_warnings ? 1 : 0,
                dupCheck.has_duplicate_flags ? 1 : 0,
                JSON.stringify(validated.policy_summary)
            ]
        );

        const claimId = ins.insertId;
        await saveClaimItemsAndReceipts({ claimId, items: dupCheck.items, userId: req.user.id });

        await logExpenseHistory({
            organizationId,
            claimId,
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "CREATED",
            metadata: { claim_code: claimCode, total_base_amount: validated.total_base_amount }
        });

        let finalClaim = await fetchFullClaimById(claimId);
        if (submitNow) {
            finalClaim = await executeClaimSubmission({ req, claimId });
        }

        return res.status(201).json({
            success: true,
            message: submitNow ? "Expense claim submitted for approval." : "Expense claim saved as draft.",
            claim: finalClaim
        });
    } catch (err) {
        console.error("createClaim error:", err);
        return res.status(400).json({ success: false, message: err.message || "Failed to create expense claim." });
    }
};

exports.updateClaim = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const existing = await fetchFullClaimById(id);

        if (!existing) return res.status(404).json({ success: false, message: "Expense claim not found." });
        if (Number(existing.user_id) !== Number(req.user.id)) {
            return res.status(403).json({ success: false, message: "Only the claimant can edit this claim." });
        }
        if (!["DRAFT", "CLARIFICATION_REQUESTED"].includes(existing.status)) {
            return res.status(400).json({ success: false, message: "Only draft or clarification-requested claims can be edited." });
        }

        const { title, description, department_id, items = [], submitNow = false, reply_comment } = req.body;
        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: "Claim title is required." });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: "At least one expense line item is required." });
        }

        const validated = await validateAndNormalizeClaimItems({
            items,
            userId: req.user.id,
            organizationId,
            companyId,
            excludeClaimId: Number(id)
        });

        const dupCheck = await detectDuplicatesForClaimItems({
            organizationId,
            userId: req.user.id,
            items: validated.items,
            excludeClaimId: Number(id)
        });

        await db.execute(
            `UPDATE expense_claims
             SET title = ?, description = ?, department_id = ?, base_currency = ?, total_base_amount = ?,
                 has_policy_warnings = ?, has_duplicate_flags = ?, policy_summary_json = ?
             WHERE id = ?`,
            [
                title.trim(),
                description ? description.trim() : null,
                department_id ? parseInt(department_id, 10) : existing.department_id,
                validated.base_currency,
                validated.total_base_amount,
                validated.has_policy_warnings ? 1 : 0,
                dupCheck.has_duplicate_flags ? 1 : 0,
                JSON.stringify(validated.policy_summary),
                id
            ]
        );

        await saveClaimItemsAndReceipts({ claimId: Number(id), items: dupCheck.items, userId: req.user.id });

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "UPDATED",
            metadata: { total_base_amount: validated.total_base_amount }
        });

        let finalClaim = await fetchFullClaimById(id);
        if (submitNow) {
            finalClaim = await executeClaimSubmission({
                req,
                claimId: Number(id),
                isResubmit: existing.status === "CLARIFICATION_REQUESTED",
                replyComment: reply_comment
            });
        }

        return res.status(200).json({
            success: true,
            message: submitNow ? "Expense claim submitted." : "Expense claim updated.",
            claim: finalClaim
        });
    } catch (err) {
        console.error("updateClaim error:", err);
        return res.status(400).json({ success: false, message: err.message || "Failed to update expense claim." });
    }
};

exports.submitClaim = async (req, res) => {
    try {
        const { id } = req.params;
        const existing = await fetchFullClaimById(id);
        if (!existing) return res.status(404).json({ success: false, message: "Claim not found." });
        if (Number(existing.user_id) !== Number(req.user.id)) {
            return res.status(403).json({ success: false, message: "Only the claimant can submit this claim." });
        }
        if (!["DRAFT", "CLARIFICATION_REQUESTED"].includes(existing.status)) {
            return res.status(400).json({ success: false, message: "Claim cannot be submitted from its current status." });
        }

        const updated = await executeClaimSubmission({
            req,
            claimId: Number(id),
            isResubmit: existing.status === "CLARIFICATION_REQUESTED",
            replyComment: req.body?.comment || null
        });

        return res.status(200).json({ success: true, message: "Expense claim submitted for approval.", claim: updated });
    } catch (err) {
        console.error("submitClaim error:", err);
        return res.status(400).json({ success: false, message: err.message || "Failed to submit expense claim." });
    }
};

exports.replyClarification = async (req, res) => {
    try {
        const { id } = req.params;
        const { comment } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });
        if (Number(claim.user_id) !== Number(req.user.id)) {
            return res.status(403).json({ success: false, message: "Only the claimant can reply to clarification requests." });
        }
        if (claim.status !== "CLARIFICATION_REQUESTED") {
            return res.status(400).json({ success: false, message: "This claim is not awaiting clarification." });
        }
        if (!comment || !comment.trim()) {
            return res.status(400).json({ success: false, message: "Please provide a clarification response." });
        }

        // Reactivate the step that requested clarification
        const clarStep = claim.approval_steps.find((s) => s.status === "CLARIFICATION_REQUESTED");
        let nextClaimStatus = "IN_REVIEW";
        let nextStepOrder = claim.current_step_order;
        if (clarStep) {
            await db.execute("UPDATE expense_approval_steps SET status = 'ACTIVE' WHERE id = ?", [clarStep.id]);
            nextStepOrder = clarStep.step_order;
            if (clarStep.approver_type === "FINANCE_REVIEWER") {
                nextClaimStatus = "FINANCE_REVIEW";
            }
        }

        await db.execute(
            "UPDATE expense_claims SET status = ?, current_step_order = ? WHERE id = ?",
            [nextClaimStatus, nextStepOrder, id]
        );

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "CLARIFICATION_REPLIED",
            stepOrder: nextStepOrder,
            comment: comment.trim()
        });

        if (clarStep?.assigned_user_id) {
            emitExpenseSocket(req, [clarStep.assigned_user_id], { type: "CLARIFICATION_REPLIED", claim_id: Number(id) });
        }

        await syncModuleSubmissionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: Number(id),
            triggerEvent: "ON_RESUBMIT",
            extraPayload: { comment: comment.trim() },
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });

        const updated = await fetchFullClaimById(id);
        return res.status(200).json({ success: true, message: "Clarification reply submitted and claim re-queued.", claim: updated });
    } catch (err) {
        console.error("replyClarification error:", err);
        return res.status(500).json({ success: false, message: "Failed to submit clarification reply." });
    }
};

exports.cancelOrDeleteClaim = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });

        const perms = await getUserExpensePerms(req.user);
        if (Number(claim.user_id) !== Number(req.user.id) && !perms.isAdmin) {
            return res.status(403).json({ success: false, message: "Not authorized to delete or cancel this claim." });
        }
        if (!["DRAFT", "CLARIFICATION_REQUESTED", "SUBMITTED", "IN_REVIEW"].includes(claim.status) && !perms.isAdmin) {
            return res.status(400).json({ success: false, message: "Approved or paid claims cannot be cancelled." });
        }

        if (claim.status === "DRAFT") {
            await db.execute("UPDATE expense_claims SET deleted_at = NOW(), status = 'CANCELLED' WHERE id = ?", [id]);
        } else {
            await db.execute("UPDATE expense_claims SET status = 'CANCELLED' WHERE id = ?", [id]);
        }

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "CANCELLED",
            comment: req.body?.comment || "Claim cancelled"
        });

        await syncModuleDecisionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: Number(id),
            actorId: req.user.id,
            action: "CANCEL",
            comment: req.body?.comment || "Claim cancelled",
            finalOutcome: true,
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });

        return res.status(200).json({ success: true, message: "Expense claim cancelled." });
    } catch (err) {
        console.error("cancelOrDeleteClaim error:", err);
        return res.status(500).json({ success: false, message: "Failed to cancel claim." });
    }
};

// ─── APPROVAL QUEUE & DECISIONS ──────────────────────────────────────────────

exports.getApprovalQueue = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        if (!perms.isAdmin && !perms.canApprove && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Approval queue permission required." });
        }

        const [uRows] = await db.execute("SELECT user_type_id FROM users WHERE id = ? LIMIT 1", [req.user.id]);
        const myUserTypeId = uRows[0]?.user_type_id || -1;

        const { view = "pending" } = req.query;

        let query = "";
        let params = [];

        if (view === "acted") {
            query = `
                SELECT DISTINCT ec.*,
                       u.name AS claimant_name, u.designation AS claimant_designation,
                       d.department_name,
                       eas.step_order AS my_step_order, eas.step_label AS my_step_label, eas.status AS my_step_status, eas.acted_at,
                       (SELECT COUNT(*) FROM expense_claim_items eci WHERE eci.claim_id = ec.id) AS line_count,
                       (SELECT COUNT(*) FROM expense_receipts er WHERE er.claim_id = ec.id) AS receipt_count
                FROM expense_claims ec
                JOIN users u ON u.id = ec.user_id
                JOIN expense_approval_steps eas ON eas.claim_id = ec.id
                LEFT JOIN departments d ON d.id = ec.department_id
                WHERE ec.organization_id = ? AND ec.company_id = ? AND ec.deleted_at IS NULL
                  AND eas.acted_by = ?
                ORDER BY eas.acted_at DESC, ec.id DESC
                LIMIT 100
            `;
            params = [organizationId, companyId, req.user.id];
        } else {
            const actorClause = perms.isAdmin
                ? "eas.status = 'ACTIVE' AND eas.approver_type <> 'FINANCE_REVIEWER'"
                : "eas.status = 'ACTIVE' AND eas.approver_type <> 'FINANCE_REVIEWER' AND (eas.assigned_user_id = ? OR (eas.assigned_user_id IS NULL AND eas.assigned_user_type_id = ?))";
            params = perms.isAdmin
                ? [organizationId, companyId]
                : [organizationId, companyId, req.user.id, myUserTypeId];

            query = `
                SELECT ec.*,
                       u.name AS claimant_name, u.designation AS claimant_designation,
                       d.department_name,
                       eas.id AS active_step_id, eas.step_order AS my_step_order, eas.step_label AS my_step_label, eas.approver_type AS my_approver_type,
                       (SELECT COUNT(*) FROM expense_claim_items eci WHERE eci.claim_id = ec.id) AS line_count,
                       (SELECT COUNT(*) FROM expense_receipts er WHERE er.claim_id = ec.id) AS receipt_count
                FROM expense_claims ec
                JOIN users u ON u.id = ec.user_id
                JOIN expense_approval_steps eas ON eas.claim_id = ec.id
                LEFT JOIN departments d ON d.id = ec.department_id
                WHERE ec.organization_id = ? AND ec.company_id = ? AND ec.deleted_at IS NULL
                  AND ec.status IN ('IN_REVIEW', 'SUBMITTED')
                  AND ${actorClause}
                ORDER BY ec.submitted_at ASC, ec.id ASC
            `;
        }

        const [claims] = await db.execute(query, params);
        return res.status(200).json({ success: true, claims });
    } catch (err) {
        console.error("getApprovalQueue error:", err);
        return res.status(500).json({ success: false, message: "Failed to load approval queue." });
    }
};

const verifyCanActOnStep = async (req, step) => {
    const perms = await getUserExpensePerms(req.user);
    if (perms.isAdmin) return true;
    if (step.assigned_user_id && Number(step.assigned_user_id) === Number(req.user.id)) return true;
    if (!step.assigned_user_id && step.assigned_user_type_id) {
        const [uRows] = await db.execute("SELECT user_type_id FROM users WHERE id = ? LIMIT 1", [req.user.id]);
        if (Number(uRows[0]?.user_type_id) === Number(step.assigned_user_type_id)) return true;
    }
    if (step.approver_type === "FINANCE_REVIEWER" && perms.canFinance) return true;
    return false;
};

exports.approveClaimStep = async (req, res) => {
    try {
        const { id } = req.params;
        const { comment } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });

        if (Number(claim.user_id) === Number(req.user.id)) {
            const perms = await getUserExpensePerms(req.user);
            if (!perms.isAdmin) {
                return res.status(403).json({ success: false, message: "You cannot approve your own expense claim." });
            }
        }

        const activeStep = claim.approval_steps.find((s) => s.status === "ACTIVE");
        if (!activeStep) {
            return res.status(400).json({ success: false, message: "No active approval step on this claim." });
        }

        const allowed = await verifyCanActOnStep(req, activeStep);
        if (!allowed) {
            return res.status(403).json({ success: false, message: "You are not assigned to this approval step." });
        }

        await db.execute(
            "UPDATE expense_approval_steps SET status = 'APPROVED', acted_by = ?, acted_at = NOW(), comment = ? WHERE id = ?",
            [req.user.id, comment ? comment.trim() : null, activeStep.id]
        );

        // Find next pending non-skipped step
        const nextStep = claim.approval_steps.find((s) => s.step_order > activeStep.step_order && s.status === "PENDING");
        let nextClaimStatus = "APPROVED";
        let nextStepOrder = activeStep.step_order;

        if (nextStep) {
            await db.execute("UPDATE expense_approval_steps SET status = 'ACTIVE' WHERE id = ?", [nextStep.id]);
            nextStepOrder = nextStep.step_order;
            nextClaimStatus = nextStep.approver_type === "FINANCE_REVIEWER" ? "FINANCE_REVIEW" : "IN_REVIEW";
            await db.execute(
                "UPDATE expense_claims SET status = ?, current_step_order = ? WHERE id = ?",
                [nextClaimStatus, nextStepOrder, id]
            );
        } else {
            await db.execute(
                "UPDATE expense_claims SET status = 'APPROVED', approved_at = NOW(), approved_base_amount = total_base_amount WHERE id = ?",
                [id]
            );
            await syncProjectExpenseCosts(Number(id), organizationId, companyId);
        }

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: activeStep.approver_type === "FINANCE_REVIEWER" ? "FINANCE_APPROVED" : "STEP_APPROVED",
            stepOrder: activeStep.step_order,
            comment: comment ? comment.trim() : null,
            metadata: { step_label: activeStep.step_label, next_status: nextClaimStatus }
        });

        await syncModuleDecisionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: Number(id),
            actorId: req.user.id,
            action: "APPROVE",
            comment: comment ? comment.trim() : null,
            finalOutcome: nextClaimStatus === "APPROVED",
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });

        emitExpenseSocket(req, [claim.user_id, nextStep?.assigned_user_id], {
            type: "CLAIM_STEP_APPROVED",
            claim_id: Number(id),
            status: nextClaimStatus
        });

        if (nextStep?.assigned_user_id) {
            await notifyExpenseStakeholder({
                userId: nextStep.assigned_user_id,
                subject: `[Interlink Expenses] Claim ${claim.claim_code} Ready for ${nextStep.step_label}`,
                headline: `Claim ${claim.claim_code} Moved to ${nextStep.step_label}`,
                bodyLines: [
                    `<strong>Claimant:</strong> ${claim.claimant_name}`,
                    `<strong>Amount:</strong> ${claim.base_currency} ${Number(claim.total_base_amount).toFixed(2)}`
                ],
                actionUrl: nextClaimStatus === "FINANCE_REVIEW" ? "/expenses/finance" : "/expenses/approvals"
            });
        } else if (nextClaimStatus === "APPROVED") {
            await notifyExpenseStakeholder({
                userId: claim.user_id,
                subject: `[Interlink Expenses] Claim ${claim.claim_code} Approved`,
                headline: `Your Expense Claim ${claim.claim_code} Has Been Approved`,
                bodyLines: [
                    `<strong>Approved Amount:</strong> ${claim.base_currency} ${Number(claim.total_base_amount).toFixed(2)}`,
                    `Your claim is now queued for reimbursement.`
                ],
                actionUrl: `/expenses/${claim.id}`
            });
        }

        const updated = await fetchFullClaimById(id);
        return res.status(200).json({ success: true, message: "Claim approved.", claim: updated });
    } catch (err) {
        console.error("approveClaimStep error:", err);
        return res.status(500).json({ success: false, message: "Failed to approve claim." });
    }
};

exports.rejectClaimStep = async (req, res) => {
    try {
        const { id } = req.params;
        const { comment } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        if (!comment || !comment.trim()) {
            return res.status(400).json({ success: false, message: "A rejection reason comment is required." });
        }

        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });

        const activeStep = claim.approval_steps.find((s) => s.status === "ACTIVE");
        const perms = await getUserExpensePerms(req.user);
        if (activeStep) {
            const allowed = await verifyCanActOnStep(req, activeStep);
            if (!allowed) return res.status(403).json({ success: false, message: "Not authorized to reject this step." });
            await db.execute(
                "UPDATE expense_approval_steps SET status = 'REJECTED', acted_by = ?, acted_at = NOW(), comment = ? WHERE id = ?",
                [req.user.id, comment.trim(), activeStep.id]
            );
        } else if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Not authorized to reject this claim." });
        }

        await db.execute(
            "UPDATE expense_claims SET status = 'REJECTED', rejected_at = NOW() WHERE id = ?",
            [id]
        );

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "REJECTED",
            stepOrder: activeStep?.step_order || null,
            comment: comment.trim()
        });

        await syncModuleDecisionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: Number(id),
            actorId: req.user.id,
            action: "REJECT",
            comment: comment.trim(),
            finalOutcome: true,
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });

        emitExpenseSocket(req, [claim.user_id], { type: "CLAIM_REJECTED", claim_id: Number(id) });
        await notifyExpenseStakeholder({
            userId: claim.user_id,
            subject: `[Interlink Expenses] Claim ${claim.claim_code} Rejected`,
            headline: `Expense Claim ${claim.claim_code} Was Rejected`,
            bodyLines: [`<strong>Reason:</strong> ${comment.trim()}`],
            actionUrl: `/expenses/${claim.id}`
        });

        const updated = await fetchFullClaimById(id);
        return res.status(200).json({ success: true, message: "Claim rejected.", claim: updated });
    } catch (err) {
        console.error("rejectClaimStep error:", err);
        return res.status(500).json({ success: false, message: "Failed to reject claim." });
    }
};

exports.requestClarification = async (req, res) => {
    try {
        const { id } = req.params;
        const { comment } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        if (!comment || !comment.trim()) {
            return res.status(400).json({ success: false, message: "Clarification question/comment is required." });
        }

        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });

        const activeStep = claim.approval_steps.find((s) => s.status === "ACTIVE");
        const perms = await getUserExpensePerms(req.user);
        if (activeStep) {
            const allowed = await verifyCanActOnStep(req, activeStep);
            if (!allowed) return res.status(403).json({ success: false, message: "Not authorized to request clarification." });
            await db.execute(
                "UPDATE expense_approval_steps SET status = 'CLARIFICATION_REQUESTED', acted_by = ?, acted_at = NOW(), comment = ? WHERE id = ?",
                [req.user.id, comment.trim(), activeStep.id]
            );
        } else if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Not authorized to request clarification." });
        }

        await db.execute(
            "UPDATE expense_claims SET status = 'CLARIFICATION_REQUESTED' WHERE id = ?",
            [id]
        );

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "CLARIFICATION_REQUESTED",
            stepOrder: activeStep?.step_order || null,
            comment: comment.trim()
        });

        await syncModuleDecisionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: Number(id),
            actorId: req.user.id,
            action: "REQUEST_CHANGES",
            comment: comment.trim(),
            finalOutcome: false,
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });

        emitExpenseSocket(req, [claim.user_id], { type: "CLARIFICATION_REQUESTED", claim_id: Number(id) });
        await notifyExpenseStakeholder({
            userId: claim.user_id,
            subject: `[Interlink Expenses] Clarification Needed: ${claim.claim_code}`,
            headline: `Clarification Requested on ${claim.claim_code}`,
            bodyLines: [`<strong>Reviewer Note:</strong> ${comment.trim()}`],
            actionUrl: `/expenses/${claim.id}`
        });

        const updated = await fetchFullClaimById(id);
        return res.status(200).json({ success: true, message: "Clarification requested from claimant.", claim: updated });
    } catch (err) {
        console.error("requestClarification error:", err);
        return res.status(500).json({ success: false, message: "Failed to request clarification." });
    }
};

// ─── FINANCE REVIEW, REIMBURSEMENTS & EXPORTS ────────────────────────────────

exports.getFinanceQueue = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Finance review permission required." });
        }

        const { status = "FINANCE_REVIEW" } = req.query;
        const where = ["ec.organization_id = ?", "ec.company_id = ?", "ec.deleted_at IS NULL"];
        const params = [organizationId, companyId];

        if (status === "ALL") {
            where.push("ec.status IN ('FINANCE_REVIEW', 'APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID', 'REJECTED')");
        } else {
            where.push("ec.status = ?");
            params.push(status);
        }

        const [claims] = await db.execute(
            `SELECT ec.*,
                    u.name AS claimant_name, u.employee_code AS claimant_employee_code, u.designation AS claimant_designation,
                    d.department_name, d.cost_center_code,
                    (SELECT COUNT(*) FROM expense_claim_items eci WHERE eci.claim_id = ec.id) AS line_count,
                    (SELECT COUNT(*) FROM expense_receipts er WHERE er.claim_id = ec.id) AS receipt_count
             FROM expense_claims ec
             JOIN users u ON u.id = ec.user_id
             LEFT JOIN departments d ON d.id = ec.department_id
             WHERE ${where.join(" AND ")}
             ORDER BY ec.submitted_at ASC, ec.id DESC
             LIMIT 250`,
            params
        );

        const [exports] = await db.execute(
            `SELECT ee.*, u.name AS exported_by_name
             FROM expense_exports ee
             LEFT JOIN users u ON u.id = ee.exported_by
             WHERE ee.organization_id = ? AND ee.company_id = ?
             ORDER BY ee.created_at DESC
             LIMIT 20`,
            [organizationId, companyId]
        );

        return res.status(200).json({ success: true, claims, exports });
    } catch (err) {
        console.error("getFinanceQueue error:", err);
        return res.status(500).json({ success: false, message: "Failed to load finance review queue." });
    }
};

exports.financeVerifyAndApprove = async (req, res) => {
    try {
        const { id } = req.params;
        const { comment, approved_base_amount, override_duplicate = false, override_reason = null } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Finance review permission required." });
        }

        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });

        if (claim.has_duplicate_flags && !override_duplicate) {
            const unresolved = claim.items.some((i) => i.duplicate_flag === "EXACT_FILE" || i.duplicate_flag === "POSSIBLE_METADATA");
            if (unresolved) {
                return res.status(400).json({
                    success: false,
                    message: "This claim has unresolved duplicate receipt flags. Confirm duplicate override with a reason before approving."
                });
            }
        }

        if (override_duplicate && claim.has_duplicate_flags) {
            await db.execute(
                `UPDATE expense_claim_items
                 SET duplicate_flag = 'OVERRIDDEN'
                 WHERE claim_id = ? AND duplicate_flag IN ('EXACT_FILE', 'POSSIBLE_METADATA')`,
                [id]
            );
            await logExpenseHistory({
                organizationId,
                claimId: Number(id),
                actorId: req.user.id,
                actorName: req.user.name || req.user.username,
                deviceId: getDeviceId(req),
                companyId,
                actionType: "DUPLICATE_OVERRIDDEN",
                comment: override_reason || comment || "Finance verified receipt and overrode duplicate warning"
            });
        }

        // Complete any active Finance step
        const financeStep = claim.approval_steps.find((s) => s.status === "ACTIVE" && s.approver_type === "FINANCE_REVIEWER");
        if (financeStep) {
            await db.execute(
                "UPDATE expense_approval_steps SET status = 'APPROVED', acted_by = ?, acted_at = NOW(), comment = ? WHERE id = ?",
                [req.user.id, comment ? comment.trim() : null, financeStep.id]
            );
        }

        const finalApprovedAmount =
            approved_base_amount !== undefined && approved_base_amount !== null && approved_base_amount !== ""
                ? Number(approved_base_amount)
                : Number(claim.total_base_amount);

        await db.execute(
            `UPDATE expense_claims
             SET status = 'APPROVED', approved_base_amount = ?, approved_at = NOW()
             WHERE id = ?`,
            [finalApprovedAmount, id]
        );

        await syncProjectExpenseCosts(Number(id), organizationId, companyId);

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "FINANCE_APPROVED",
            stepOrder: financeStep?.step_order || null,
            comment: comment ? comment.trim() : "Finance audit passed and approved for reimbursement",
            metadata: { approved_base_amount: finalApprovedAmount }
        });

        await syncModuleDecisionToWorkflow({
            organizationId,
            companyId,
            processType: "EXPENSE_CLAIM",
            sourceEntityId: Number(id),
            actorId: req.user.id,
            action: "APPROVE",
            comment: comment ? comment.trim() : "Finance audit passed and approved for reimbursement",
            finalOutcome: true,
            io: req.app?.get("io") || null,
            deviceId: getDeviceId(req)
        });

        emitExpenseSocket(req, [claim.user_id], { type: "FINANCE_APPROVED", claim_id: Number(id) });
        await notifyExpenseStakeholder({
            userId: claim.user_id,
            subject: `[Interlink Expenses] Claim ${claim.claim_code} Approved by Finance`,
            headline: `Finance Approved Claim ${claim.claim_code}`,
            bodyLines: [
                `<strong>Approved Amount:</strong> ${claim.base_currency} ${finalApprovedAmount.toFixed(2)}`,
                `Queued for reimbursement payout.`
            ],
            actionUrl: `/expenses/reimbursements`
        });

        const updated = await fetchFullClaimById(id);
        return res.status(200).json({ success: true, message: "Claim verified and approved for reimbursement.", claim: updated });
    } catch (err) {
        console.error("financeVerifyAndApprove error:", err);
        return res.status(500).json({ success: false, message: "Failed to approve claim in finance review." });
    }
};

exports.getReimbursements = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        const canManagePayouts = perms.isAdmin || perms.canFinance;
        const { scope = canManagePayouts ? "all" : "mine", reimbursement_status } = req.query;

        const where = [
            "ec.organization_id = ?",
            "ec.company_id = ?",
            "ec.deleted_at IS NULL",
            "ec.status IN ('APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID')"
        ];
        const params = [organizationId, companyId];

        if (!canManagePayouts || scope === "mine") {
            where.push("ec.user_id = ?");
            params.push(req.user.id);
        }
        if (reimbursement_status && reimbursement_status !== "ALL") {
            where.push("ec.reimbursement_status = ?");
            params.push(reimbursement_status);
        }

        const [claims] = await db.execute(
            `SELECT ec.*,
                    u.name AS claimant_name, u.employee_code AS claimant_employee_code, u.email AS claimant_email,
                    d.department_name,
                    erb.batch_code,
                    pb.name AS paid_by_name
             FROM expense_claims ec
             JOIN users u ON u.id = ec.user_id
             LEFT JOIN departments d ON d.id = ec.department_id
             LEFT JOIN expense_reimbursement_batches erb ON erb.id = ec.reimbursement_batch_id
             LEFT JOIN users pb ON pb.id = ec.paid_by
             WHERE ${where.join(" AND ")}
             ORDER BY FIELD(ec.reimbursement_status, 'UNPAID', 'SCHEDULED', 'PROCESSING', 'PAID', 'FAILED'), ec.approved_at DESC
             LIMIT 300`,
            params
        );

        let batches = [];
        if (canManagePayouts) {
            const [bRows] = await db.execute(
                `SELECT erb.*, cu.name AS created_by_name, pu.name AS paid_by_name
                 FROM expense_reimbursement_batches erb
                 LEFT JOIN users cu ON cu.id = erb.created_by
                 LEFT JOIN users pu ON pu.id = erb.paid_by
                 WHERE erb.organization_id = ? AND erb.company_id = ?
                 ORDER BY erb.created_at DESC
                 LIMIT 50`,
                [organizationId, companyId]
            );
            batches = bRows;
        }

        return res.status(200).json({ success: true, claims, batches, canManagePayouts });
    } catch (err) {
        console.error("getReimbursements error:", err);
        return res.status(500).json({ success: false, message: "Failed to load reimbursement tracker." });
    }
};

exports.createReimbursementBatch = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Finance permission required to create payout batches." });
        }

        const { claim_ids = [], payment_method = "BANK_TRANSFER", notes = "" } = req.body;
        const ids = Array.isArray(claim_ids) ? claim_ids.map(Number).filter(Boolean) : [];
        if (ids.length === 0) {
            return res.status(400).json({ success: false, message: "Select at least one approved claim for the payout batch." });
        }

        const placeholders = ids.map(() => "?").join(", ");
        const [claimRows] = await db.execute(
            `SELECT id, user_id, base_currency, approved_base_amount, total_base_amount
             FROM expense_claims
             WHERE organization_id = ? AND company_id = ? AND id IN (${placeholders})
               AND status = 'APPROVED' AND reimbursement_status IN ('UNPAID', 'FAILED')`,
            [organizationId, companyId, ...ids]
        );
        if (claimRows.length === 0) {
            return res.status(400).json({ success: false, message: "No eligible unpaid approved claims found." });
        }

        const totalAmount = claimRows.reduce((s, r) => s + Number(r.approved_base_amount || r.total_base_amount || 0), 0);
        const batchCode = await generateBatchCode(organizationId);
        const currency = claimRows[0].base_currency || "INR";

        const [ins] = await db.execute(
            `INSERT INTO expense_reimbursement_batches
             (organization_id, company_id, batch_code, payment_method, currency, total_amount, claim_count, status, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCESSING', ?, ?)`,
            [organizationId, companyId, batchCode, payment_method, currency, Number(totalAmount.toFixed(2)), claimRows.length, notes || null, req.user.id]
        );

        const eligibleIds = claimRows.map((c) => c.id);
        const ePlaceholders = eligibleIds.map(() => "?").join(", ");
        await db.execute(
            `UPDATE expense_claims
             SET status = 'REIMBURSEMENT_PROCESSING', reimbursement_status = 'PROCESSING', reimbursement_batch_id = ?, payment_method = ?
             WHERE id IN (${ePlaceholders})`,
            [ins.insertId, payment_method, ...eligibleIds]
        );

        for (const c of claimRows) {
            await logExpenseHistory({
                organizationId,
                claimId: c.id,
                actorId: req.user.id,
                actorName: req.user.name || req.user.username,
                deviceId: getDeviceId(req),
                companyId,
                actionType: "MARKED_PROCESSING",
                comment: `Added to payout batch ${batchCode} (${payment_method})`
            });
        }

        return res.status(201).json({
            success: true,
            message: `Payout batch ${batchCode} created for ${claimRows.length} claim(s).`,
            batch: { id: ins.insertId, batch_code: batchCode, total_amount: totalAmount, claim_count: claimRows.length }
        });
    } catch (err) {
        console.error("createReimbursementBatch error:", err);
        return res.status(500).json({ success: false, message: "Failed to create reimbursement batch." });
    }
};

exports.markClaimPaid = async (req, res) => {
    try {
        const { id } = req.params;
        const { payment_method = "BANK_TRANSFER", payment_reference, paid_at, comment } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Finance permission required to record payouts." });
        }
        if (!payment_reference || !payment_reference.trim()) {
            return res.status(400).json({ success: false, message: "Payment reference / transaction ID is required." });
        }

        const claim = await fetchFullClaimById(id);
        if (!claim) return res.status(404).json({ success: false, message: "Claim not found." });
        if (!["APPROVED", "REIMBURSEMENT_PROCESSING"].includes(claim.status)) {
            return res.status(400).json({ success: false, message: "Only approved or processing claims can be marked paid." });
        }

        const paidDateVal = paid_at ? new Date(paid_at) : new Date();
        await db.execute(
            `UPDATE expense_claims
             SET status = 'PAID', reimbursement_status = 'PAID', payment_method = ?, payment_reference = ?, paid_at = ?, paid_by = ?
             WHERE id = ?`,
            [payment_method, payment_reference.trim(), paidDateVal, req.user.id, id]
        );

        await logExpenseHistory({
            organizationId,
            claimId: Number(id),
            actorId: req.user.id,
            actorName: req.user.name || req.user.username,
            deviceId: getDeviceId(req),
            companyId,
            actionType: "MARKED_PAID",
            comment: comment || `Reimbursed via ${payment_method} (Ref: ${payment_reference.trim()})`,
            metadata: { payment_method, payment_reference: payment_reference.trim() }
        });

        emitExpenseSocket(req, [claim.user_id], { type: "CLAIM_PAID", claim_id: Number(id), payment_reference: payment_reference.trim() });
        await notifyExpenseStakeholder({
            userId: claim.user_id,
            subject: `[Interlink Expenses] Reimbursement Paid: ${claim.claim_code}`,
            headline: `Reimbursement Completed for ${claim.claim_code}`,
            bodyLines: [
                `<strong>Amount:</strong> ${claim.base_currency} ${Number(claim.approved_base_amount || claim.total_base_amount).toFixed(2)}`,
                `<strong>Method:</strong> ${payment_method}`,
                `<strong>Payment Reference:</strong> ${payment_reference.trim()}`
            ],
            actionUrl: `/expenses/reimbursements`
        });

        const updated = await fetchFullClaimById(id);
        return res.status(200).json({ success: true, message: "Claim marked as reimbursed.", claim: updated });
    } catch (err) {
        console.error("markClaimPaid error:", err);
        return res.status(500).json({ success: false, message: "Failed to record payment." });
    }
};

exports.markBatchPaid = async (req, res) => {
    try {
        const { batchId } = req.params;
        const { payment_reference, paid_at } = req.body;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;

        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Finance permission required." });
        }
        if (!payment_reference || !payment_reference.trim()) {
            return res.status(400).json({ success: false, message: "Batch payment reference is required." });
        }

        const [batchRows] = await db.execute(
            "SELECT * FROM expense_reimbursement_batches WHERE id = ? AND organization_id = ? AND company_id = ? LIMIT 1",
            [batchId, organizationId, companyId]
        );
        if (!batchRows.length) return res.status(404).json({ success: false, message: "Payout batch not found." });
        const batch = batchRows[0];

        const paidDateVal = paid_at ? new Date(paid_at) : new Date();
        await db.execute(
            `UPDATE expense_reimbursement_batches
             SET status = 'PAID', payment_reference = ?, paid_by = ?, paid_at = ?
             WHERE id = ?`,
            [payment_reference.trim(), req.user.id, paidDateVal, batchId]
        );

        const [batchClaims] = await db.execute(
            "SELECT id, user_id, claim_code, base_currency, approved_base_amount, total_base_amount FROM expense_claims WHERE reimbursement_batch_id = ?",
            [batchId]
        );

        await db.execute(
            `UPDATE expense_claims
             SET status = 'PAID', reimbursement_status = 'PAID', payment_method = ?, payment_reference = ?, paid_at = ?, paid_by = ?
             WHERE reimbursement_batch_id = ?`,
            [batch.payment_method, payment_reference.trim(), paidDateVal, req.user.id, batchId]
        );

        for (const c of batchClaims) {
            await logExpenseHistory({
                organizationId,
                claimId: c.id,
                actorId: req.user.id,
                actorName: req.user.name || req.user.username,
                deviceId: getDeviceId(req),
                companyId,
                actionType: "MARKED_PAID",
                comment: `Batch ${batch.batch_code} settled via ${batch.payment_method} (Ref: ${payment_reference.trim()})`,
                metadata: { batch_code: batch.batch_code, payment_reference: payment_reference.trim() }
            });
            emitExpenseSocket(req, [c.user_id], { type: "CLAIM_PAID", claim_id: c.id });
        }

        return res.status(200).json({
            success: true,
            message: `Payout batch ${batch.batch_code} marked as paid (${batchClaims.length} claims).`
        });
    } catch (err) {
        console.error("markBatchPaid error:", err);
        return res.status(500).json({ success: false, message: "Failed to settle payout batch." });
    }
};

exports.exportForFinance = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        if (!perms.isAdmin && !perms.canFinance && !perms.canReports) {
            return res.status(403).json({ success: false, message: "Finance or reports permission required to export." });
        }

        const { format = "CSV", status, reimbursement_status, date_from, date_to, claim_ids, department_id, category_id, project_id } = req.query;
        const parsedIds = claim_ids ? String(claim_ids).split(",").map(Number).filter(Boolean) : null;

        const rows = await buildAccountingExportRows({
            organizationId,
            companyId,
            status: status || null,
            reimbursementStatus: reimbursement_status || null,
            dateFrom: date_from || null,
            dateTo: date_to || null,
            claimIds: parsedIds,
            departmentId: department_id ? parseInt(department_id, 10) || null : null,
            categoryId: category_id ? parseInt(category_id, 10) || null : null,
            projectId: project_id ? parseInt(project_id, 10) || null : null
        });

        const upperFormat = String(format || "CSV").toUpperCase();
        await recordExportAudit({
            organizationId,
            companyId,
            format: ["CSV", "XLSX", "ERP_JOURNAL_CSV", "JSON"].includes(upperFormat) ? upperFormat : "CSV",
            rows,
            exportedBy: req.user.id,
            filters: { status, reimbursement_status, date_from, date_to }
        });

        await logRequestAudit(req, "Expense Export", "exported", null, {
            format: upperFormat,
            record_count: rows.length,
            filters: { status, reimbursement_status, date_from, date_to, department_id, category_id, project_id }
        });

        if (upperFormat === "JSON" || upperFormat === "XLSX") {
            return res.status(200).json({ success: true, rows, count: rows.length });
        }

        const csv = convertRowsToCsv(rows, upperFormat);
        const filename = `interlink-expenses-${upperFormat.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(csv);
    } catch (err) {
        console.error("exportForFinance error:", err);
        return res.status(500).json({ success: false, message: "Failed to export expense records." });
    }
};

// ─── SETTINGS CRUD (CATEGORIES, POLICIES, APPROVAL RULES, FX, GENERAL) ───────

exports.getSettingsBundle = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        await ensureCompanyExpenseDefaults(organizationId, companyId);

        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Allowance settings permission required." });
        }

        const settings = await getCompanyExpenseSettings(organizationId, companyId);
        const [categories] = await db.execute(
            "SELECT * FROM expense_categories WHERE organization_id = ? AND company_id = ? ORDER BY is_active DESC, name ASC",
            [organizationId, companyId]
        );
        const [policies] = await db.execute(
            `SELECT p.*, c.name AS category_name
             FROM expense_allowance_policies p
             LEFT JOIN expense_categories c ON c.id = p.category_id
             WHERE p.organization_id = ? AND p.company_id = ?
             ORDER BY p.is_active DESC, p.id DESC`,
            [organizationId, companyId]
        );
        const [eligRows] = await db.execute(
            `SELECT e.* FROM expense_policy_eligibility e
             JOIN expense_allowance_policies p ON p.id = e.policy_id
             WHERE p.organization_id = ? AND p.company_id = ?`,
            [organizationId, companyId]
        );
        const eligMap = new Map();
        for (const e of eligRows) {
            if (!eligMap.has(e.policy_id)) eligMap.set(e.policy_id, []);
            eligMap.get(e.policy_id).push(e);
        }
        const policiesWithElig = policies.map((p) => ({ ...p, eligibility: eligMap.get(p.id) || [] }));

        const [approvalRules] = await db.execute(
            "SELECT * FROM expense_approval_rules WHERE organization_id = ? AND company_id = ? ORDER BY priority_order ASC, id ASC",
            [organizationId, companyId]
        );
        const parsedRules = approvalRules.map((r) => ({
            ...r,
            conditions_json: safeJsonParse(r.conditions_json, {}),
            steps_json: safeJsonParse(r.steps_json, [])
        }));

        const [fxRates] = await db.execute(
            "SELECT * FROM expense_fx_rates WHERE organization_id = ? AND company_id = ? ORDER BY from_currency ASC, to_currency ASC",
            [organizationId, companyId]
        );

        return res.status(200).json({
            success: true,
            data: {
                settings,
                categories,
                policies: policiesWithElig,
                approvalRules: parsedRules,
                fxRates
            }
        });
    } catch (err) {
        console.error("getSettingsBundle error:", err);
        return res.status(500).json({ success: false, message: "Failed to load allowance settings." });
    }
};

exports.updateGeneralSettings = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const {
            block_duplicate_receipts,
            require_finance_review,
            sync_project_actual_cost,
            mileage_unit,
            default_mileage_rate,
            default_per_diem_rate
        } = req.body;

        await db.execute(
            `INSERT INTO expense_company_settings
             (organization_id, company_id, block_duplicate_receipts, require_finance_review, sync_project_actual_cost, mileage_unit, default_mileage_rate, default_per_diem_rate, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                block_duplicate_receipts = VALUES(block_duplicate_receipts),
                require_finance_review = VALUES(require_finance_review),
                sync_project_actual_cost = VALUES(sync_project_actual_cost),
                mileage_unit = VALUES(mileage_unit),
                default_mileage_rate = VALUES(default_mileage_rate),
                default_per_diem_rate = VALUES(default_per_diem_rate),
                updated_by = VALUES(updated_by)`,
            [
                organizationId,
                companyId,
                block_duplicate_receipts ? 1 : 0,
                require_finance_review !== false ? 1 : 0,
                sync_project_actual_cost !== false ? 1 : 0,
                mileage_unit === "MILE" ? "MILE" : "KM",
                Number(default_mileage_rate || 0.45),
                Number(default_per_diem_rate || 65),
                req.user.id
            ]
        );

        await createAuditLog(req.user.id, req.user.name, getDeviceId(req), "Allowance Settings", "updated", null, req.body, null, companyId);
        return res.status(200).json({ success: true, message: "Expense company settings updated." });
    } catch (err) {
        console.error("updateGeneralSettings error:", err);
        return res.status(500).json({ success: false, message: "Failed to update settings." });
    }
};

exports.saveCategory = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const {
            id,
            name,
            code,
            gl_account_code,
            description,
            category_type = "STANDARD",
            requires_receipt = true,
            receipt_threshold_amount = 0,
            default_per_transaction_limit = null,
            is_active = true
        } = req.body;

        if (!name || !code) {
            return res.status(400).json({ success: false, message: "Category name and code are required." });
        }

        if (id) {
            await db.execute(
                `UPDATE expense_categories
                 SET name = ?, code = ?, gl_account_code = ?, description = ?, category_type = ?, requires_receipt = ?, receipt_threshold_amount = ?, default_per_transaction_limit = ?, is_active = ?
                 WHERE id = ? AND organization_id = ? AND company_id = ?`,
                [
                    name.trim(),
                    code.trim().toUpperCase(),
                    gl_account_code || null,
                    description || null,
                    category_type,
                    requires_receipt ? 1 : 0,
                    Number(receipt_threshold_amount || 0),
                    default_per_transaction_limit !== null && default_per_transaction_limit !== "" ? Number(default_per_transaction_limit) : null,
                    is_active ? 1 : 0,
                    id,
                    organizationId,
                    companyId
                ]
            );
        } else {
            await db.execute(
                `INSERT INTO expense_categories
                 (organization_id, company_id, name, code, gl_account_code, description, category_type, requires_receipt, receipt_threshold_amount, default_per_transaction_limit, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    organizationId,
                    companyId,
                    name.trim(),
                    code.trim().toUpperCase(),
                    gl_account_code || null,
                    description || null,
                    category_type,
                    requires_receipt ? 1 : 0,
                    Number(receipt_threshold_amount || 0),
                    default_per_transaction_limit !== null && default_per_transaction_limit !== "" ? Number(default_per_transaction_limit) : null,
                    is_active ? 1 : 0
                ]
            );
        }

        await logRequestAudit(req, "Expense Categories", id ? "updated" : "created", null, { id: id || null, name: name.trim(), code: code.trim().toUpperCase() });
        return res.status(200).json({ success: true, message: "Expense category saved." });
    } catch (err) {
        console.error("saveCategory error:", err);
        return res.status(500).json({ success: false, message: "Failed to save category." });
    }
};

exports.deleteCategory = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) return res.status(403).json({ success: false, message: "Permission denied." });

        await db.execute(
            "UPDATE expense_categories SET is_active = 0 WHERE id = ? AND organization_id = ? AND company_id = ?",
            [id, organizationId, companyId]
        );
        await logRequestAudit(req, "Expense Categories", "deactivated", { id: Number(id), is_active: true }, { id: Number(id), is_active: false });
        return res.status(200).json({ success: true, message: "Category deactivated." });
    } catch (err) {
        console.error("deleteCategory error:", err);
        return res.status(500).json({ success: false, message: "Failed to deactivate category." });
    }
};

exports.saveAllowancePolicy = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) return res.status(403).json({ success: false, message: "Permission denied." });

        const {
            id,
            name,
            description,
            category_id = null,
            currency = "INR",
            period_type = "MONTHLY",
            limit_amount = 0,
            per_transaction_limit = null,
            allow_mileage = false,
            mileage_rate_per_unit = null,
            mileage_unit = "KM",
            allow_per_diem = false,
            per_diem_daily_rate = null,
            require_receipt_above = 0,
            effective_from = null,
            effective_to = null,
            is_active = true,
            eligibility = [{ target_type: "ALL", target_id: null, target_text: "All Employees" }]
        } = req.body;

        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Policy name is required." });
        }

        let policyId = id ? parseInt(id, 10) : null;
        if (policyId) {
            await db.execute(
                `UPDATE expense_allowance_policies
                 SET name = ?, description = ?, category_id = ?, currency = ?, period_type = ?, limit_amount = ?, per_transaction_limit = ?,
                     allow_mileage = ?, mileage_rate_per_unit = ?, mileage_unit = ?, allow_per_diem = ?, per_diem_daily_rate = ?,
                     require_receipt_above = ?, effective_from = ?, effective_to = ?, is_active = ?
                 WHERE id = ? AND organization_id = ? AND company_id = ?`,
                [
                    name.trim(),
                    description || null,
                    category_id ? parseInt(category_id, 10) : null,
                    String(currency || "INR").toUpperCase(),
                    period_type,
                    Number(limit_amount || 0),
                    per_transaction_limit !== null && per_transaction_limit !== "" ? Number(per_transaction_limit) : null,
                    allow_mileage ? 1 : 0,
                    mileage_rate_per_unit !== null && mileage_rate_per_unit !== "" ? Number(mileage_rate_per_unit) : null,
                    mileage_unit === "MILE" ? "MILE" : "KM",
                    allow_per_diem ? 1 : 0,
                    per_diem_daily_rate !== null && per_diem_daily_rate !== "" ? Number(per_diem_daily_rate) : null,
                    Number(require_receipt_above || 0),
                    effective_from || null,
                    effective_to || null,
                    is_active ? 1 : 0,
                    policyId,
                    organizationId,
                    companyId
                ]
            );
        } else {
            const [ins] = await db.execute(
                `INSERT INTO expense_allowance_policies
                 (organization_id, company_id, name, description, category_id, currency, period_type, limit_amount, per_transaction_limit,
                  allow_mileage, mileage_rate_per_unit, mileage_unit, allow_per_diem, per_diem_daily_rate, require_receipt_above, effective_from, effective_to, is_active, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    organizationId,
                    companyId,
                    name.trim(),
                    description || null,
                    category_id ? parseInt(category_id, 10) : null,
                    String(currency || "INR").toUpperCase(),
                    period_type,
                    Number(limit_amount || 0),
                    per_transaction_limit !== null && per_transaction_limit !== "" ? Number(per_transaction_limit) : null,
                    allow_mileage ? 1 : 0,
                    mileage_rate_per_unit !== null && mileage_rate_per_unit !== "" ? Number(mileage_rate_per_unit) : null,
                    mileage_unit === "MILE" ? "MILE" : "KM",
                    allow_per_diem ? 1 : 0,
                    per_diem_daily_rate !== null && per_diem_daily_rate !== "" ? Number(per_diem_daily_rate) : null,
                    Number(require_receipt_above || 0),
                    effective_from || null,
                    effective_to || null,
                    is_active ? 1 : 0,
                    req.user.id
                ]
            );
            policyId = ins.insertId;
        }

        // Sync eligibility rows
        await db.execute("DELETE FROM expense_policy_eligibility WHERE policy_id = ?", [policyId]);
        const eligList = Array.isArray(eligibility) && eligibility.length > 0
            ? eligibility
            : [{ target_type: "ALL", target_id: null, target_text: "All Employees" }];

        for (const e of eligList) {
            await db.execute(
                `INSERT INTO expense_policy_eligibility (policy_id, target_type, target_id, target_text, override_limit_amount)
                 VALUES (?, ?, ?, ?, ?)`,
                [
                    policyId,
                    e.target_type || "ALL",
                    e.target_id ? parseInt(e.target_id, 10) : null,
                    e.target_text || null,
                    e.override_limit_amount !== undefined && e.override_limit_amount !== null && e.override_limit_amount !== ""
                        ? Number(e.override_limit_amount)
                        : null
                ]
            );
        }

        await createAuditLog(req.user.id, req.user.name, getDeviceId(req), "Allowance Settings", id ? "updated" : "created", null, { policy_id: policyId, name }, null, companyId);
        return res.status(200).json({ success: true, message: "Allowance policy saved.", policyId });
    } catch (err) {
        console.error("saveAllowancePolicy error:", err);
        return res.status(500).json({ success: false, message: "Failed to save allowance policy." });
    }
};

exports.deleteAllowancePolicy = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) return res.status(403).json({ success: false, message: "Permission denied." });

        await db.execute(
            "DELETE FROM expense_allowance_policies WHERE id = ? AND organization_id = ? AND company_id = ?",
            [id, organizationId, companyId]
        );
        await logRequestAudit(req, "Allowance Settings", "deleted", { policy_id: Number(id) }, null);
        return res.status(200).json({ success: true, message: "Allowance policy removed." });
    } catch (err) {
        console.error("deleteAllowancePolicy error:", err);
        return res.status(500).json({ success: false, message: "Failed to remove allowance policy." });
    }
};

exports.saveApprovalRule = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) return res.status(403).json({ success: false, message: "Permission denied." });

        const { id, name, description, priority_order = 100, conditions_json = {}, steps_json = [], is_active = true } = req.body;
        if (!name || !Array.isArray(steps_json) || steps_json.length === 0) {
            return res.status(400).json({ success: false, message: "Rule name and at least one approval step are required." });
        }

        if (id) {
            await db.execute(
                `UPDATE expense_approval_rules
                 SET name = ?, description = ?, priority_order = ?, conditions_json = ?, steps_json = ?, is_active = ?
                 WHERE id = ? AND organization_id = ? AND company_id = ?`,
                [
                    name.trim(),
                    description || null,
                    Number(priority_order || 100),
                    JSON.stringify(conditions_json || {}),
                    JSON.stringify(steps_json),
                    is_active ? 1 : 0,
                    id,
                    organizationId,
                    companyId
                ]
            );
        } else {
            await db.execute(
                `INSERT INTO expense_approval_rules
                 (organization_id, company_id, name, description, priority_order, conditions_json, steps_json, is_active, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    organizationId,
                    companyId,
                    name.trim(),
                    description || null,
                    Number(priority_order || 100),
                    JSON.stringify(conditions_json || {}),
                    JSON.stringify(steps_json),
                    is_active ? 1 : 0,
                    req.user.id
                ]
            );
        }

        await logRequestAudit(req, "Expense Approval Rules", id ? "updated" : "created", null, { id: id || null, name: name.trim(), is_active });
        return res.status(200).json({ success: true, message: "Approval rule saved." });
    } catch (err) {
        console.error("saveApprovalRule error:", err);
        return res.status(500).json({ success: false, message: "Failed to save approval rule." });
    }
};

exports.deleteApprovalRule = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings) return res.status(403).json({ success: false, message: "Permission denied." });

        await db.execute(
            "DELETE FROM expense_approval_rules WHERE id = ? AND organization_id = ? AND company_id = ?",
            [id, organizationId, companyId]
        );
        await logRequestAudit(req, "Expense Approval Rules", "deleted", { id: Number(id) }, null);
        return res.status(200).json({ success: true, message: "Approval rule removed." });
    } catch (err) {
        console.error("deleteApprovalRule error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete approval rule." });
    }
};

exports.saveFxRate = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        const { id, from_currency, to_currency, rate, effective_date } = req.body;
        if (!from_currency || !to_currency || !rate || Number(rate) <= 0) {
            return res.status(400).json({ success: false, message: "Valid currency pair and positive rate are required." });
        }

        if (id) {
            await db.execute(
                `UPDATE expense_fx_rates SET from_currency = ?, to_currency = ?, rate = ?, effective_date = ?, updated_by = ?
                 WHERE id = ? AND organization_id = ? AND company_id = ?`,
                [from_currency.toUpperCase(), to_currency.toUpperCase(), Number(rate), effective_date || null, req.user.id, id, organizationId, companyId]
            );
        } else {
            await db.execute(
                `INSERT INTO expense_fx_rates (organization_id, company_id, from_currency, to_currency, rate, effective_date, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [organizationId, companyId, from_currency.toUpperCase(), to_currency.toUpperCase(), Number(rate), effective_date || new Date().toISOString().slice(0, 10), req.user.id]
            );
        }

        await logRequestAudit(req, "Expense FX Rates", id ? "updated" : "created", null, {
            id: id || null,
            from_currency: from_currency.toUpperCase(),
            to_currency: to_currency.toUpperCase(),
            rate: Number(rate)
        });
        return res.status(200).json({ success: true, message: "FX rate saved." });
    } catch (err) {
        console.error("saveFxRate error:", err);
        return res.status(500).json({ success: false, message: "Failed to save FX rate." });
    }
};

exports.deleteFxRate = async (req, res) => {
    try {
        const { id } = req.params;
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);
        if (!perms.isAdmin && !perms.canSettings && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Permission denied." });
        }

        await db.execute("DELETE FROM expense_fx_rates WHERE id = ? AND organization_id = ? AND company_id = ?", [id, organizationId, companyId]);
        await logRequestAudit(req, "Expense FX Rates", "deleted", { id: Number(id) }, null);
        return res.status(200).json({ success: true, message: "FX rate deleted." });
    } catch (err) {
        console.error("deleteFxRate error:", err);
        return res.status(500).json({ success: false, message: "Failed to delete FX rate." });
    }
};

// ─── EXPENSE REPORTS & ANALYTICS ─────────────────────────────────────────────

exports.getExpenseReportsSummary = async (req, res) => {
    try {
        const organizationId = req.user.organization_id || 1;
        const companyId = req.user.company_id || 1;
        const perms = await getUserExpensePerms(req.user);

        if (!perms.isAdmin && !perms.canReports && !perms.canFinance) {
            return res.status(403).json({ success: false, message: "Expense reports permission required." });
        }

        const { date_from, date_to, department_id, category_id, project_id } = req.query;
        const settings = await getCompanyExpenseSettings(organizationId, companyId);

        const where = ["ec.organization_id = ?", "ec.company_id = ?", "ec.deleted_at IS NULL", "ec.status <> 'CANCELLED'"];
        const params = [organizationId, companyId];

        if (date_from) {
            where.push("eci.expense_date >= ?");
            params.push(date_from);
        }
        if (date_to) {
            where.push("eci.expense_date <= ?");
            params.push(date_to);
        }
        if (department_id) {
            where.push("ec.department_id = ?");
            params.push(parseInt(department_id, 10));
        }
        if (category_id) {
            where.push("eci.category_id = ?");
            params.push(parseInt(category_id, 10));
        }
        if (project_id) {
            where.push("eci.project_id = ?");
            params.push(parseInt(project_id, 10));
        }

        const whereSql = where.join(" AND ");

        const [
            [kpiRows],
            [byCategory],
            [byDepartment],
            [byProject],
            [byMonth],
            [byEmployee]
        ] = await Promise.all([
            db.execute(
                `SELECT
                    COUNT(DISTINCT ec.id) AS total_claims,
                    COALESCE(SUM(eci.base_amount), 0) AS total_claimed,
                    COALESCE(SUM(CASE WHEN ec.status IN ('APPROVED', 'REIMBURSEMENT_PROCESSING', 'PAID') THEN eci.base_amount ELSE 0 END), 0) AS total_approved,
                    COALESCE(SUM(CASE WHEN ec.status = 'PAID' THEN eci.base_amount ELSE 0 END), 0) AS total_paid,
                    COALESCE(SUM(CASE WHEN ec.status IN ('APPROVED', 'REIMBURSEMENT_PROCESSING') THEN eci.base_amount ELSE 0 END), 0) AS pending_reimbursement,
                    COALESCE(SUM(CASE WHEN ec.status IN ('IN_REVIEW', 'FINANCE_REVIEW', 'SUBMITTED') THEN eci.base_amount ELSE 0 END), 0) AS in_review_amount,
                    COUNT(DISTINCT CASE WHEN ec.has_policy_warnings = 1 THEN ec.id END) AS policy_flagged_claims,
                    COUNT(DISTINCT CASE WHEN ec.has_duplicate_flags = 1 THEN ec.id END) AS duplicate_flagged_claims
                 FROM expense_claims ec
                 JOIN expense_claim_items eci ON eci.claim_id = ec.id
                 WHERE ${whereSql}`,
                params
            ),
            db.execute(
                `SELECT cat.id, cat.name, cat.code, cat.gl_account_code,
                        COUNT(eci.id) AS line_count,
                        COALESCE(SUM(eci.base_amount), 0) AS total_amount
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 LEFT JOIN expense_categories cat ON cat.id = eci.category_id
                 WHERE ${whereSql}
                 GROUP BY cat.id
                 ORDER BY total_amount DESC`,
                params
            ),
            db.execute(
                `SELECT COALESCE(d.id, 0) AS id, COALESCE(d.department_name, 'Unassigned') AS department_name, d.cost_center_code,
                        COUNT(DISTINCT ec.id) AS claim_count,
                        COALESCE(SUM(eci.base_amount), 0) AS total_amount
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 LEFT JOIN departments d ON d.id = ec.department_id
                 WHERE ${whereSql}
                 GROUP BY d.id
                 ORDER BY total_amount DESC`,
                params
            ),
            db.execute(
                `SELECT p.id, p.code, p.name, p.approved_budget,
                        COUNT(eci.id) AS line_count,
                        COALESCE(SUM(eci.base_amount), 0) AS total_amount,
                        COALESCE(SUM(CASE WHEN eci.is_billable = 1 THEN eci.base_amount ELSE 0 END), 0) AS billable_amount
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 JOIN projects p ON p.id = eci.project_id
                 WHERE ${whereSql}
                 GROUP BY p.id
                 ORDER BY total_amount DESC
                 LIMIT 15`,
                params
            ),
            db.execute(
                `SELECT DATE_FORMAT(eci.expense_date, '%Y-%m') AS month_key,
                        COALESCE(SUM(eci.base_amount), 0) AS claimed_amount,
                        COALESCE(SUM(CASE WHEN ec.status = 'PAID' THEN eci.base_amount ELSE 0 END), 0) AS paid_amount
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 WHERE ${whereSql}
                 GROUP BY DATE_FORMAT(eci.expense_date, '%Y-%m')
                 ORDER BY month_key ASC
                 LIMIT 12`,
                params
            ),
            db.execute(
                `SELECT u.id, u.name, u.employee_code, u.designation,
                        COUNT(DISTINCT ec.id) AS claim_count,
                        COALESCE(SUM(eci.base_amount), 0) AS total_amount,
                        COALESCE(SUM(CASE WHEN ec.status = 'PAID' THEN eci.base_amount ELSE 0 END), 0) AS paid_amount
                 FROM expense_claim_items eci
                 JOIN expense_claims ec ON ec.id = eci.claim_id
                 JOIN users u ON u.id = ec.user_id
                 WHERE ${whereSql}
                 GROUP BY u.id
                 ORDER BY total_amount DESC
                 LIMIT 20`,
                params
            )
        ]);

        return res.status(200).json({
            success: true,
            data: {
                base_currency: settings.default_currency || "INR",
                kpis: kpiRows[0] || {},
                byCategory,
                byDepartment,
                byProject,
                byMonth,
                byEmployee
            }
        });
    } catch (err) {
        console.error("getExpenseReportsSummary error:", err);
        return res.status(500).json({ success: false, message: "Failed to build expense reports." });
    }
};
