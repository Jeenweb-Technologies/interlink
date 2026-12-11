const db = require("../config/db.js");
const { ensureCompanyExpenseDefaults } = require("../models/expenseModel.js");

const PERIOD_DATE_SQL = {
    DAILY: "CURDATE()",
    MONTHLY: "DATE_FORMAT(CURDATE(), '%Y-%m-01')",
    QUARTERLY: "MAKEDATE(YEAR(CURDATE()), 1) + INTERVAL (QUARTER(CURDATE()) - 1) QUARTER",
    YEARLY: "DATE_FORMAT(CURDATE(), '%Y-01-01')"
};

const TARGET_PRIORITY = {
    USER: 5,
    DESIGNATION: 4,
    USER_TYPE: 3,
    DEPARTMENT: 2,
    ALL: 1
};

const getCompanyExpenseSettings = async (organizationId = 1, companyId = 1) => {
    await ensureCompanyExpenseDefaults(organizationId, companyId);
    const [settingsRows] = await db.execute(
        `SELECT s.*, COALESCE(c.default_currency, 'INR') AS default_currency
         FROM expense_company_settings s
         LEFT JOIN companies c ON c.id = s.company_id
         WHERE s.organization_id = ? AND s.company_id = ?
         LIMIT 1`,
        [organizationId, companyId]
    );
    if (settingsRows.length > 0) return settingsRows[0];
    return {
        organization_id: organizationId,
        company_id: companyId,
        default_currency: "INR",
        block_duplicate_receipts: 0,
        require_finance_review: 1,
        sync_project_actual_cost: 1,
        mileage_unit: "KM",
        default_mileage_rate: 12.0,
        default_per_diem_rate: 1500.0
    };
};

const getFxRate = async (organizationId = 1, companyId = 1, fromCurrency = "INR", toCurrency = "INR") => {
    const from = String(fromCurrency || "INR").toUpperCase();
    const to = String(toCurrency || "INR").toUpperCase();
    if (from === to) return { rate: 1, source: "IDENTITY" };

    // Direct pair
    const [direct] = await db.execute(
        `SELECT rate FROM expense_fx_rates
         WHERE organization_id = ? AND company_id = ? AND from_currency = ? AND to_currency = ?
         ORDER BY effective_date DESC, id DESC LIMIT 1`,
        [organizationId, companyId, from, to]
    );
    if (direct.length > 0) return { rate: Number(direct[0].rate), source: "DIRECT" };

    // Inverse pair
    const [inverse] = await db.execute(
        `SELECT rate FROM expense_fx_rates
         WHERE organization_id = ? AND company_id = ? AND from_currency = ? AND to_currency = ?
         ORDER BY effective_date DESC, id DESC LIMIT 1`,
        [organizationId, companyId, to, from]
    );
    if (inverse.length > 0 && Number(inverse[0].rate) > 0) {
        return { rate: Number((1 / Number(inverse[0].rate)).toFixed(6)), source: "INVERSE" };
    }

    // Pivot via INR
    if (from !== "INR" && to !== "INR") {
        const r1 = await getFxRate(organizationId, companyId, from, "INR");
        const r2 = await getFxRate(organizationId, companyId, "INR", to);
        if (r1.source !== "DEFAULT" && r2.source !== "DEFAULT") {
            return { rate: Number((r1.rate * r2.rate).toFixed(6)), source: "PIVOT_INR" };
        }
    }

    return { rate: 1, source: "DEFAULT" };
};

/**
 * Resolve all applicable allowance policies & current utilization for a given user
 */
const resolveUserAllowanceProfile = async (userId, organizationId = 1, companyId = 1, excludeClaimId = null) => {
    await ensureCompanyExpenseDefaults(organizationId, companyId);
    const settings = await getCompanyExpenseSettings(organizationId, companyId);

    const [userRows] = await db.execute(
        `SELECT id, name, department_id, user_type_id, designation
         FROM users WHERE id = ? LIMIT 1`,
        [userId]
    );
    const user = userRows[0] || { id: userId, department_id: null, user_type_id: null, designation: null };

    const [userDeptRows] = await db.execute(
        `SELECT department_id FROM user_departments WHERE user_id = ?`,
        [userId]
    );
    const deptIds = new Set(userDeptRows.map((r) => Number(r.department_id)));
    if (user.department_id) deptIds.add(Number(user.department_id));

    const [policyRows] = await db.execute(
        `SELECT p.*, c.name AS category_name, c.code AS category_code, c.category_type,
                e.id AS elig_id, e.target_type, e.target_id, e.target_text, e.override_limit_amount
         FROM expense_allowance_policies p
         LEFT JOIN expense_categories c ON c.id = p.category_id
         LEFT JOIN expense_policy_eligibility e ON e.policy_id = p.id
         WHERE p.organization_id = ? AND p.company_id = ? AND p.is_active = 1
           AND (p.effective_from IS NULL OR p.effective_from <= CURDATE())
           AND (p.effective_to IS NULL OR p.effective_to >= CURDATE())
         ORDER BY p.id ASC`,
        [organizationId, companyId]
    );

    // Group eligibility rows per policy and select highest-priority matching rule for this user
    const policyMap = new Map();
    for (const row of policyRows) {
        let matchedPriority = 0;
        let effectiveLimit = Number(row.limit_amount || 0);

        if (!row.elig_id || row.target_type === "ALL") {
            matchedPriority = TARGET_PRIORITY.ALL;
        } else if (row.target_type === "DEPARTMENT" && deptIds.has(Number(row.target_id))) {
            matchedPriority = TARGET_PRIORITY.DEPARTMENT;
        } else if (row.target_type === "USER_TYPE" && user.user_type_id && Number(row.target_id) === Number(user.user_type_id)) {
            matchedPriority = TARGET_PRIORITY.USER_TYPE;
        } else if (
            row.target_type === "DESIGNATION" &&
            user.designation &&
            row.target_text &&
            user.designation.trim().toLowerCase() === row.target_text.trim().toLowerCase()
        ) {
            matchedPriority = TARGET_PRIORITY.DESIGNATION;
        } else if (row.target_type === "USER" && Number(row.target_id) === Number(userId)) {
            matchedPriority = TARGET_PRIORITY.USER;
        }

        if (matchedPriority === 0) continue;

        if (row.override_limit_amount !== null && row.override_limit_amount !== undefined) {
            effectiveLimit = Number(row.override_limit_amount);
        }

        const existing = policyMap.get(row.id);
        if (!existing || matchedPriority > existing._priority) {
            policyMap.set(row.id, {
                id: row.id,
                name: row.name,
                description: row.description,
                category_id: row.category_id,
                category_name: row.category_name || "All Categories",
                category_code: row.category_code || "ALL",
                currency: row.currency || settings.default_currency,
                period_type: row.period_type,
                limit_amount: effectiveLimit,
                per_transaction_limit: row.per_transaction_limit !== null ? Number(row.per_transaction_limit) : null,
                allow_mileage: Boolean(row.allow_mileage),
                mileage_rate_per_unit: row.mileage_rate_per_unit !== null ? Number(row.mileage_rate_per_unit) : Number(settings.default_mileage_rate || 0),
                mileage_unit: row.mileage_unit || settings.mileage_unit || "KM",
                allow_per_diem: Boolean(row.allow_per_diem),
                per_diem_daily_rate: row.per_diem_daily_rate !== null ? Number(row.per_diem_daily_rate) : Number(settings.default_per_diem_rate || 0),
                require_receipt_above: Number(row.require_receipt_above || 0),
                matched_by: row.target_type || "ALL",
                _priority: matchedPriority
            });
        }
    }

    const activePolicies = Array.from(policyMap.values());

    // Compute period-to-date utilization for each active policy
    for (const pol of activePolicies) {
        if (pol.period_type === "PER_CLAIM") {
            pol.utilized_amount = 0;
            pol.remaining_amount = pol.limit_amount;
            continue;
        }
        const dateExpr = PERIOD_DATE_SQL[pol.period_type] || PERIOD_DATE_SQL.MONTHLY;
        const params = [organizationId, companyId, userId];
        let catClause = "";
        if (pol.category_id) {
            catClause = "AND eci.category_id = ?";
            params.push(pol.category_id);
        }
        let exclClause = "";
        if (excludeClaimId) {
            exclClause = "AND ec.id <> ?";
            params.push(excludeClaimId);
        }

        const [sumRows] = await db.execute(
            `SELECT COALESCE(SUM(eci.base_amount), 0) AS total_used
             FROM expense_claim_items eci
             JOIN expense_claims ec ON ec.id = eci.claim_id
             WHERE ec.organization_id = ?
               AND ec.company_id = ?
               AND ec.user_id = ?
               AND ec.deleted_at IS NULL
               AND ec.status NOT IN ('DRAFT', 'REJECTED', 'CANCELLED')
               AND eci.expense_date >= ${dateExpr}
               ${catClause}
               ${exclClause}`,
            params
        );
        const used = Number(sumRows[0]?.total_used || 0);
        pol.utilized_amount = Number(used.toFixed(2));
        pol.remaining_amount = Number(Math.max(0, pol.limit_amount - used).toFixed(2));
    }

    // Determine aggregate mileage / per-diem eligibility across matched policies
    const mileagePolicy = activePolicies.find((p) => p.allow_mileage) || null;
    const perDiemPolicy = activePolicies.find((p) => p.allow_per_diem) || null;

    return {
        base_currency: settings.default_currency || "INR",
        settings,
        allow_mileage: Boolean(mileagePolicy),
        mileage_rate_per_unit: mileagePolicy ? mileagePolicy.mileage_rate_per_unit : Number(settings.default_mileage_rate || 0),
        mileage_unit: mileagePolicy ? mileagePolicy.mileage_unit : settings.mileage_unit || "KM",
        allow_per_diem: Boolean(perDiemPolicy),
        per_diem_daily_rate: perDiemPolicy ? perDiemPolicy.per_diem_daily_rate : Number(settings.default_per_diem_rate || 0),
        policies: activePolicies.map(({ _priority, ...rest }) => rest)
    };
};

const isValidYmd = (ymd) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
    const [y, m, d] = ymd.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const toLocalYmd = (date = new Date()) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
};

/**
 * Validate and normalize multi-line expense items against categories, FX rates, and allowance policies
 */
const validateAndNormalizeClaimItems = async ({
    items = [],
    userId,
    organizationId = 1,
    companyId = 1,
    excludeClaimId = null
}) => {
    const profile = await resolveUserAllowanceProfile(userId, organizationId, companyId, excludeClaimId);
    const baseCurrency = profile.base_currency;
    const todayYmd = toLocalYmd(new Date());

    const [catRows] = await db.execute(
        `SELECT * FROM expense_categories WHERE organization_id = ? AND company_id = ? AND is_active = 1`,
        [organizationId, companyId]
    );
    const catMap = new Map(catRows.map((c) => [Number(c.id), c]));

    const normalized = [];
    const policyAlerts = [];
    let totalBaseAmount = 0;

    // Track running totals per policy across lines in this claim
    const runningPolicyAdditions = new Map();

    for (let idx = 0; idx < items.length; idx++) {
        const raw = items[idx];
        const lineNum = idx + 1;
        const lineType = ["STANDARD", "MILEAGE", "PER_DIEM"].includes(String(raw.line_type || "STANDARD").toUpperCase())
            ? String(raw.line_type || "STANDARD").toUpperCase()
            : "STANDARD";

        const categoryId = parseInt(raw.category_id, 10);
        const cat = catMap.get(categoryId);
        if (!cat) {
            throw new Error(`Line #${lineNum}: Invalid or inactive expense category.`);
        }

        if (lineType === "MILEAGE" && !profile.allow_mileage) {
            throw new Error(`Line #${lineNum}: Mileage reimbursement is not enabled in your approved allowance policy.`);
        }
        if (lineType === "PER_DIEM" && !profile.allow_per_diem) {
            throw new Error(`Line #${lineNum}: Per-diem allowance is not enabled in your approved allowance policy.`);
        }

        const expenseDate = raw.expense_date ? String(raw.expense_date).slice(0, 10) : null;
        if (!expenseDate || !isValidYmd(expenseDate)) {
            throw new Error(`Line #${lineNum}: Valid expense date (YYYY-MM-DD) is required.`);
        }
        if (expenseDate > todayYmd) {
            throw new Error(`Line #${lineNum}: Expense date cannot be in the future.`);
        }

        let currency = String(raw.currency || baseCurrency).toUpperCase().slice(0, 10);
        let amount = Number(raw.amount || 0);
        let distanceUnits = raw.distance_units !== undefined && raw.distance_units !== null && raw.distance_units !== "" ? Number(raw.distance_units) : null;
        let distanceUnit = raw.distance_unit || profile.mileage_unit || "KM";
        let rateApplied = raw.rate_applied !== undefined && raw.rate_applied !== null && raw.rate_applied !== "" ? Number(raw.rate_applied) : null;
        let perDiemDays = raw.per_diem_days !== undefined && raw.per_diem_days !== null && raw.per_diem_days !== "" ? Number(raw.per_diem_days) : null;

        if (lineType === "MILEAGE") {
            if (!distanceUnits || !Number.isFinite(distanceUnits) || distanceUnits <= 0) {
                throw new Error(`Line #${lineNum}: Distance must be greater than zero for mileage claims.`);
            }
            rateApplied = profile.mileage_rate_per_unit;
            distanceUnit = profile.mileage_unit;
            amount = Number((distanceUnits * rateApplied).toFixed(2));
            currency = baseCurrency;
        } else if (lineType === "PER_DIEM") {
            if (!perDiemDays || !Number.isFinite(perDiemDays) || perDiemDays <= 0) {
                throw new Error(`Line #${lineNum}: Number of days must be greater than zero for per-diem claims.`);
            }
            rateApplied = profile.per_diem_daily_rate;
            amount = Number((perDiemDays * rateApplied).toFixed(2));
            currency = baseCurrency;
        } else if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error(`Line #${lineNum}: Amount must be greater than zero.`);
        }

        const hasExplicitFx = raw.fx_rate !== undefined && raw.fx_rate !== null && raw.fx_rate !== "";
        let fxRate = hasExplicitFx ? Number(raw.fx_rate) : null;
        if (hasExplicitFx && (!Number.isFinite(fxRate) || fxRate <= 0)) {
            throw new Error(`Line #${lineNum}: FX rate must be greater than zero.`);
        }
        if (!fxRate || fxRate <= 0) {
            const fxRes = await getFxRate(organizationId, companyId, currency, baseCurrency);
            fxRate = fxRes.rate;
        }
        const baseAmount = Number((amount * fxRate).toFixed(2));
        totalBaseAmount += baseAmount;

        // Find matching category policy or fallback general policy
        const matchingPolicy =
            profile.policies.find((p) => Number(p.category_id) === Number(categoryId)) ||
            profile.policies.find((p) => !p.category_id) ||
            null;

        const warnings = [];
        let isOverLimit = false;

        // Category transaction limit check
        if (cat.default_per_transaction_limit && baseAmount > Number(cat.default_per_transaction_limit)) {
            isOverLimit = true;
            warnings.push(`Exceeds category transaction limit (${baseCurrency} ${Number(cat.default_per_transaction_limit).toFixed(2)})`);
        }

        // Policy limits check
        if (matchingPolicy) {
            if (matchingPolicy.per_transaction_limit && baseAmount > matchingPolicy.per_transaction_limit) {
                isOverLimit = true;
                warnings.push(`Exceeds per-transaction policy limit (${matchingPolicy.currency} ${matchingPolicy.per_transaction_limit.toFixed(2)})`);
            }
            const prevAdded = runningPolicyAdditions.get(matchingPolicy.id) || 0;
            const nextAdded = prevAdded + baseAmount;
            runningPolicyAdditions.set(matchingPolicy.id, nextAdded);

            if (matchingPolicy.period_type === "PER_CLAIM") {
                if (nextAdded > matchingPolicy.limit_amount) {
                    isOverLimit = true;
                    warnings.push(`Exceeds per-claim allowance (${matchingPolicy.currency} ${matchingPolicy.limit_amount.toFixed(2)})`);
                }
            } else if (nextAdded > matchingPolicy.remaining_amount) {
                isOverLimit = true;
                warnings.push(`Exceeds remaining ${matchingPolicy.period_type.toLowerCase()} allowance (${matchingPolicy.currency} ${matchingPolicy.remaining_amount.toFixed(2)} left)`);
            }
        }

        // Receipt requirement check
        const hasReceipt = Boolean(raw.receipt_id || (Array.isArray(raw.receipt_ids) && raw.receipt_ids.length > 0));
        const receiptThreshold = matchingPolicy ? matchingPolicy.require_receipt_above : Number(cat.receipt_threshold_amount || 0);
        if (cat.requires_receipt && lineType === "STANDARD" && baseAmount >= receiptThreshold && !hasReceipt) {
            warnings.push(`Receipt required for amounts >= ${baseCurrency} ${Number(receiptThreshold).toFixed(2)}`);
        }

        const warningText = warnings.length > 0 ? warnings.join("; ") : null;
        if (warningText) {
            policyAlerts.push({ line_number: lineNum, warning: warningText, is_over_limit: isOverLimit });
        }

        normalized.push({
            line_number: lineNum,
            line_type: lineType,
            expense_date: expenseDate,
            category_id: categoryId,
            project_id: raw.project_id ? parseInt(raw.project_id, 10) : null,
            task_id: raw.task_id ? parseInt(raw.task_id, 10) : null,
            is_billable: raw.is_billable ? 1 : 0,
            merchant_name: raw.merchant_name ? String(raw.merchant_name).trim().slice(0, 150) : null,
            description: String(raw.description || "").trim().slice(0, 500) || cat.name,
            currency,
            amount: Number(amount.toFixed(2)),
            fx_rate: Number(fxRate.toFixed(6)),
            base_amount: baseAmount,
            distance_units: distanceUnits,
            distance_unit: lineType === "MILEAGE" ? distanceUnit : null,
            rate_applied: rateApplied,
            per_diem_days: perDiemDays,
            origin_location: raw.origin_location ? String(raw.origin_location).trim().slice(0, 150) : null,
            destination_location: raw.destination_location ? String(raw.destination_location).trim().slice(0, 150) : null,
            policy_id: matchingPolicy ? matchingPolicy.id : null,
            policy_warning: warningText,
            is_over_limit: isOverLimit ? 1 : 0,
            receipt_ids: Array.isArray(raw.receipt_ids)
                ? raw.receipt_ids.map((id) => parseInt(id, 10)).filter(Boolean)
                : (raw.receipt_id ? [parseInt(raw.receipt_id, 10)].filter(Boolean) : [])
        });
    }

    return {
        base_currency: baseCurrency,
        total_base_amount: Number(totalBaseAmount.toFixed(2)),
        has_policy_warnings: policyAlerts.length > 0,
        policy_summary: policyAlerts,
        items: normalized,
        profile
    };
};

module.exports = {
    getCompanyExpenseSettings,
    getFxRate,
    resolveUserAllowanceProfile,
    validateAndNormalizeClaimItems
};
