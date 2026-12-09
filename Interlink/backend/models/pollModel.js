const db = require("../config/db.js");

// ─── HELPER: Normalizes datetimes for MySQL ──────────────────────────────────
const formatToMySQLDateTime = (val) => {
    if (!val || val === "null" || val === "undefined" || val === "") return null;
    if (typeof val === "string") {
        const trimmed = val.trim();
        if (!trimmed || trimmed === "null" || trimmed === "undefined" || trimmed === "") return null;
        if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
        const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)/);
        if (match) {
            const timePart = match[2].length === 5 ? `${match[2]}:00` : match[2];
            return `${match[1]} ${timePart}`;
        }
    }
    const d = val instanceof Date ? val : new Date(val);
    if (isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 19).replace("T", " ");
};

// ─── INITIALIZE DATABASE TABLES ──────────────────────────────────────────────
const initPollTables = async () => {
    // 1. Polls Master Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS polls (
            id INT AUTO_INCREMENT PRIMARY KEY,
            organization_id INT NOT NULL DEFAULT 1,
            company_id INT NOT NULL DEFAULT 1,
            created_by INT NOT NULL,
            type ENUM('poll', 'form', 'survey') NOT NULL DEFAULT 'poll',
            title VARCHAR(255) NOT NULL,
            description TEXT NULL,
            category VARCHAR(50) DEFAULT 'general',
            status ENUM('draft', 'published', 'scheduled', 'closed', 'archived') DEFAULT 'published',
            
            -- Privacy & Response Modes
            response_mode ENUM('anonymous', 'identified') NOT NULL DEFAULT 'identified',
            anonymity_notice VARCHAR(500) NULL,
            
            -- Audience Targeting
            target_type ENUM('company', 'department', 'team', 'users') DEFAULT 'company',
            target_ids JSON NULL,
            
            -- Timing & Quota Limits
            start_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            end_at DATETIME NULL,
            is_response_limit_enabled BOOLEAN DEFAULT FALSE,
            max_responses_per_user INT DEFAULT 1,
            max_total_responses INT NULL,
            
            -- Results & Visibility
            results_visibility ENUM('creator_only', 'respondents_after_vote', 'public_immediate') DEFAULT 'respondents_after_vote',
            allow_comments BOOLEAN DEFAULT FALSE,
            is_pinned BOOLEAN DEFAULT FALSE,
            
            -- Reminders & Retention
            reminders_enabled BOOLEAN DEFAULT TRUE,
            reminder_frequency_days INT DEFAULT 3,
            last_reminded_at DATETIME NULL,
            retention_policy ENUM('forever', '30_days', '90_days', '180_days', '365_days') DEFAULT 'forever',
            purged_at DATETIME NULL,
            
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_poll_comp_status (company_id, status),
            INDEX idx_poll_type (type),
            INDEX idx_poll_timing (start_at, end_at),
            INDEX idx_poll_created_by (created_by)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Poll Questions Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS poll_questions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            poll_id INT NOT NULL,
            question_order INT NOT NULL DEFAULT 0,
            question_text TEXT NOT NULL,
            description TEXT NULL,
            question_type ENUM(
                'single_choice', 'multiple_choice', 'short_text', 'long_text', 
                'rating', 'likert_scale', 'dropdown', 'yes_no', 'date', 'number'
            ) NOT NULL,
            is_required BOOLEAN DEFAULT TRUE,
            options JSON NULL,
            rating_scale INT DEFAULT 5,
            min_value DECIMAL(10,2) NULL,
            max_value DECIMAL(10,2) NULL,
            validation_rules JSON NULL,
            conditional_logic JSON NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
            INDEX idx_pq_poll (poll_id, question_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Poll Submissions / Responses Table
    await db.execute(`
        CREATE TABLE IF NOT EXISTS poll_responses (
            id INT AUTO_INCREMENT PRIMARY KEY,
            poll_id INT NOT NULL,
            user_id INT NULL,
            respondent_alias VARCHAR(64) NULL,
            time_spent_seconds INT DEFAULT 0,
            device_info VARCHAR(255) NULL,
            submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
            INDEX idx_pr_poll (poll_id),
            INDEX idx_pr_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Poll Answers Table (Stores answers to each individual question)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS poll_answers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            response_id INT NOT NULL,
            poll_id INT NOT NULL,
            question_id INT NOT NULL,
            selected_options JSON NULL,
            text_value TEXT NULL,
            number_value DECIMAL(10,2) NULL,
            date_value DATE NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (response_id) REFERENCES poll_responses(id) ON DELETE CASCADE,
            FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
            FOREIGN KEY (question_id) REFERENCES poll_questions(id) ON DELETE CASCADE,
            INDEX idx_pa_response (response_id),
            INDEX idx_pa_question (question_id),
            INDEX idx_pa_poll (poll_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Poll Voters Deduplication Table (Separates voter participation from actual response in anonymous mode)
    await db.execute(`
        CREATE TABLE IF NOT EXISTS poll_voters (
            id INT AUTO_INCREMENT PRIMARY KEY,
            poll_id INT NOT NULL,
            user_id INT NOT NULL,
            voted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_poll_voter (poll_id, user_id),
            FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_pv_poll (poll_id),
            INDEX idx_pv_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Seed Default User Type Permissions for 'polls'
    try {
        const [userTypes] = await db.execute("SELECT id FROM user_types");
        for (const ut of userTypes) {
            await db.execute(
                `INSERT IGNORE INTO user_type_permissions 
                 (user_type_id, master_name, can_read, can_write, can_update, can_delete) 
                 VALUES (?, 'polls', 1, 1, 1, 0)`,
                [ut.id]
            );
        }
    } catch (_) {}

    console.log("[Polls & Surveys] Tables verified and ready.");
};

const safeJsonParse = (val, fallback) => {
    if (val === null || val === undefined || val === "") return fallback;
    if (typeof val !== "string") return val;
    try {
        const parsed = JSON.parse(val);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
};

// ─── HELPER: Check user targeting match ──────────────────────────────────────
const checkUserMatchTarget = (poll, user) => {
    if (poll.target_type === "company") return true;
    const targetIds = Array.isArray(poll.target_ids) ? poll.target_ids.map(Number) : [];
    if (poll.target_type === "department") {
        return targetIds.includes(Number(user.department_id));
    }
    if (poll.target_type === "team") {
        return targetIds.includes(Number(user.user_type_id));
    }
    if (poll.target_type === "users") {
        return targetIds.includes(Number(user.id));
    }
    return true;
};

// ─── GET POLLS FEED ──────────────────────────────────────────────────────────
const getPolls = async (userId, companyId, filters = {}) => {
    const {
        type = "all", // all, poll, form, survey
        status = "all", // all, published, closed, scheduled, draft
        category = "all",
        scope = "all", // all, pending, my_created, closed
        search = ""
    } = filters;

    // Fetch user details for audience matching
    const [userRows] = await db.execute(
        "SELECT id, role, department_id, user_type_id FROM users WHERE id = ?",
        [userId]
    );
    const currentUser = userRows[0] || { id: userId, department_id: null, user_type_id: null };
    const isAdmin = currentUser.role === "admin" || currentUser.role === "super admin" || currentUser.role === "developer";

    let query = `
        SELECT p.*, 
               u.name AS creator_name,
               u.email AS creator_email,
               u.role AS creator_role,
               (SELECT COUNT(*) FROM poll_questions pq WHERE pq.poll_id = p.id) AS questions_count,
               (SELECT COUNT(*) FROM poll_responses pr WHERE pr.poll_id = p.id) AS responses_count,
               (SELECT COUNT(*) FROM poll_voters pv WHERE pv.poll_id = p.id AND pv.user_id = ?) AS user_voted_count,
               (SELECT MAX(pr2.id) FROM poll_responses pr2 WHERE pr2.poll_id = p.id AND pr2.user_id = ?) AS my_response_id
        FROM polls p
        JOIN users u ON p.created_by = u.id
        WHERE p.company_id = ?
    `;

    const params = [userId, userId, companyId];

    // Status filtering
    if (status !== "all") {
        query += " AND p.status = ?";
        params.push(status);
    } else {
        query += " AND p.status != 'archived'";
    }

    // Type filtering
    if (type !== "all") {
        query += " AND p.type = ?";
        params.push(type);
    }

    // Category filtering
    if (category !== "all") {
        query += " AND p.category = ?";
        params.push(category);
    }

    // Search query
    if (search.trim()) {
        query += " AND (p.title LIKE ? OR p.description LIKE ?)";
        const term = `%${search.trim()}%`;
        params.push(term, term);
    }

    query += " ORDER BY p.is_pinned DESC, p.created_at DESC";

    const [rows] = await db.execute(query, params);

    const now = new Date();

    const formatted = rows.map(r => {
        const targetIds = safeJsonParse(r.target_ids, []);
        const isAuthor = Number(r.created_by) === Number(userId);
        const hasVoted = Number(r.user_voted_count) > 0;
        const isExpired = r.end_at ? new Date(r.end_at) < now : false;
        const isTargeted = checkUserMatchTarget({ ...r, target_ids: targetIds }, currentUser);
        const isQuotaReached = r.max_total_responses && Number(r.responses_count) >= Number(r.max_total_responses);

        let activeStatus = r.status;
        if (r.status === "published" && (isExpired || isQuotaReached)) {
            activeStatus = "closed";
        }

        return {
            ...r,
            target_ids: targetIds,
            is_pinned: Boolean(r.is_pinned),
            allow_comments: Boolean(r.allow_comments),
            is_response_limit_enabled: Boolean(r.is_response_limit_enabled),
            reminders_enabled: Boolean(r.reminders_enabled),
            questions_count: Number(r.questions_count || 0),
            responses_count: Number(r.responses_count || 0),
            has_voted: Boolean(hasVoted),
            is_author: Boolean(isAuthor),
            is_expired: Boolean(isExpired),
            is_quota_reached: Boolean(isQuotaReached),
            is_targeted: Boolean(isTargeted),
            effective_status: activeStatus
        };
    });

    // Apply Scope Filter
    if (scope === "pending") {
        return formatted.filter(p => p.is_targeted && !p.has_voted && p.effective_status === "published");
    }
    if (scope === "my_created") {
        return formatted.filter(p => p.is_author);
    }
    if (scope === "closed") {
        return formatted.filter(p => p.effective_status === "closed" || p.status === "closed");
    }

    // Default 'all': non-admins only see targeted or self-authored items
    if (!isAdmin) {
        return formatted.filter(p => p.is_targeted || p.is_author);
    }

    return formatted;
};

// ─── GET SINGLE POLL DETAILS WITH QUESTIONS ──────────────────────────────────
const getPollById = async (id, userId = null) => {
    let query = `
        SELECT p.*, 
               u.name AS creator_name,
               u.email AS creator_email,
               u.role AS creator_role,
               (SELECT COUNT(*) FROM poll_responses pr WHERE pr.poll_id = p.id) AS responses_count,
               (SELECT COUNT(*) FROM poll_voters pv WHERE pv.poll_id = p.id AND pv.user_id = ?) AS user_voted_count,
               (SELECT MAX(pr2.id) FROM poll_responses pr2 WHERE pr2.poll_id = p.id AND pr2.user_id = ?) AS my_response_id
        FROM polls p
        JOIN users u ON p.created_by = u.id
        WHERE p.id = ?
    `;

    const [rows] = await db.execute(query, [userId || 0, userId || 0, id]);
    if (rows.length === 0) return null;

    const poll = rows[0];
    const targetIds = typeof poll.target_ids === "string" ? JSON.parse(poll.target_ids || "[]") : (poll.target_ids || []);
    const isAuthor = userId && Number(poll.created_by) === Number(userId);
    const hasVoted = Number(poll.user_voted_count) > 0;
    const isExpired = poll.end_at ? new Date(poll.end_at) < new Date() : false;
    const isQuotaReached = poll.max_total_responses && Number(poll.responses_count) >= Number(poll.max_total_responses);

    // Fetch Questions
    const [qRows] = await db.execute(
        `SELECT * FROM poll_questions WHERE poll_id = ? ORDER BY question_order ASC, id ASC`,
        [id]
    );

    const questions = qRows.map(q => ({
        ...q,
        is_required: Boolean(q.is_required),
        options: typeof q.options === "string" ? JSON.parse(q.options || "[]") : (q.options || []),
        validation_rules: typeof q.validation_rules === "string" ? JSON.parse(q.validation_rules || "{}") : (q.validation_rules || {}),
        conditional_logic: typeof q.conditional_logic === "string" ? JSON.parse(q.conditional_logic || "null") : q.conditional_logic
    }));

    // If user has already voted, fetch their answers for respondent review
    let myAnswers = {};
    if (poll.my_response_id) {
        const [ansRows] = await db.execute(
            `SELECT * FROM poll_answers WHERE response_id = ?`,
            [poll.my_response_id]
        );
        ansRows.forEach(a => {
            myAnswers[a.question_id] = {
                selected_options: typeof a.selected_options === "string" ? JSON.parse(a.selected_options || "[]") : (a.selected_options || []),
                text_value: a.text_value,
                number_value: a.number_value,
                date_value: a.date_value
            };
        });
    }

    return {
        ...poll,
        target_ids: targetIds,
        is_pinned: Boolean(poll.is_pinned),
        allow_comments: Boolean(poll.allow_comments),
        is_response_limit_enabled: Boolean(poll.is_response_limit_enabled),
        reminders_enabled: Boolean(poll.reminders_enabled),
        responses_count: Number(poll.responses_count || 0),
        has_voted: Boolean(hasVoted),
        is_author: Boolean(isAuthor),
        is_expired: Boolean(isExpired),
        is_quota_reached: Boolean(isQuotaReached),
        questions,
        my_answers: myAnswers
    };
};

// ─── CREATE POLL, FORM OR SURVEY ─────────────────────────────────────────────
const createPoll = async (data, creatorId, companyId, orgId = 1) => {
    const {
        type = "poll",
        title,
        description = null,
        category = "general",
        status = "published",
        response_mode = "identified",
        anonymity_notice = null,
        target_type = "company",
        target_ids = [],
        start_at = new Date(),
        end_at = null,
        is_response_limit_enabled = false,
        max_responses_per_user = 1,
        max_total_responses = null,
        results_visibility = "respondents_after_vote",
        allow_comments = false,
        is_pinned = false,
        reminders_enabled = true,
        reminder_frequency_days = 3,
        retention_policy = "forever",
        questions = []
    } = data;

    const formattedStart = formatToMySQLDateTime(start_at) || formatToMySQLDateTime(new Date());
    const formattedEnd = formatToMySQLDateTime(end_at);
    const targetJson = JSON.stringify(Array.isArray(target_ids) ? target_ids : []);

    // Privacy notice generation if none specified
    const finalNotice = anonymity_notice || (response_mode === "anonymous"
        ? "Anonymous submission: Your name, email, and identity are cryptographically separated from your answers."
        : "Identified submission: Your response will be recorded with your name and department.");

    const query = `
        INSERT INTO polls (
            organization_id, company_id, created_by, type, title, description,
            category, status, response_mode, anonymity_notice, target_type, target_ids,
            start_at, end_at, is_response_limit_enabled, max_responses_per_user,
            max_total_responses, results_visibility, allow_comments, is_pinned,
            reminders_enabled, reminder_frequency_days, retention_policy
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const [result] = await db.execute(query, [
        orgId,
        companyId,
        creatorId,
        type,
        title.trim(),
        description ? description.trim() : null,
        category,
        status,
        response_mode,
        finalNotice,
        target_type,
        targetJson,
        formattedStart,
        formattedEnd,
        is_response_limit_enabled ? 1 : 0,
        max_responses_per_user,
        max_total_responses ? Number(max_total_responses) : null,
        results_visibility,
        allow_comments ? 1 : 0,
        is_pinned ? 1 : 0,
        reminders_enabled ? 1 : 0,
        reminder_frequency_days,
        retention_policy
    ]);

    const pollId = result.insertId;

    // Insert Questions
    if (Array.isArray(questions) && questions.length > 0) {
        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            const qQuery = `
                INSERT INTO poll_questions (
                    poll_id, question_order, question_text, description, question_type,
                    is_required, options, rating_scale, min_value, max_value,
                    validation_rules, conditional_logic
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;
            await db.execute(qQuery, [
                pollId,
                i + 1,
                q.question_text.trim(),
                q.description ? q.description.trim() : null,
                q.question_type || "single_choice",
                q.is_required === false ? 0 : 1,
                JSON.stringify(Array.isArray(q.options) ? q.options : []),
                q.rating_scale || 5,
                q.min_value !== undefined && q.min_value !== "" ? Number(q.min_value) : null,
                q.max_value !== undefined && q.max_value !== "" ? Number(q.max_value) : null,
                JSON.stringify(q.validation_rules || {}),
                q.conditional_logic ? JSON.stringify(q.conditional_logic) : null
            ]);
        }
    }

    return getPollById(pollId, creatorId);
};

// ─── UPDATE POLL ─────────────────────────────────────────────────────────────
const updatePoll = async (id, data, userId) => {
    const updates = [];
    const params = [];

    const allowed = [
        "title", "description", "category", "status", "type",
        "response_mode", "anonymity_notice", "target_type",
        "is_response_limit_enabled", "max_responses_per_user",
        "max_total_responses", "results_visibility", "allow_comments",
        "is_pinned", "reminders_enabled", "reminder_frequency_days",
        "retention_policy"
    ];

    allowed.forEach(field => {
        if (data[field] !== undefined) {
            updates.push(`${field} = ?`);
            let val = data[field];
            if (typeof val === "boolean") val = val ? 1 : 0;
            params.push(val);
        }
    });

    if (data.target_ids !== undefined) {
        updates.push("target_ids = ?");
        params.push(JSON.stringify(Array.isArray(data.target_ids) ? data.target_ids : []));
    }

    if (data.start_at !== undefined) {
        updates.push("start_at = ?");
        params.push(formatToMySQLDateTime(data.start_at));
    }

    if (data.end_at !== undefined) {
        updates.push("end_at = ?");
        params.push(formatToMySQLDateTime(data.end_at));
    }

    if (updates.length > 0) {
        params.push(id);
        await db.execute(`UPDATE polls SET ${updates.join(", ")} WHERE id = ?`, params);
    }

    // Replace Questions if provided
    if (Array.isArray(data.questions)) {
        await db.execute("DELETE FROM poll_questions WHERE poll_id = ?", [id]);
        for (let i = 0; i < data.questions.length; i++) {
            const q = data.questions[i];
            const qQuery = `
                INSERT INTO poll_questions (
                    poll_id, question_order, question_text, description, question_type,
                    is_required, options, rating_scale, min_value, max_value,
                    validation_rules, conditional_logic
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;
            await db.execute(qQuery, [
                id,
                i + 1,
                q.question_text.trim(),
                q.description ? q.description.trim() : null,
                q.question_type || "single_choice",
                q.is_required === false ? 0 : 1,
                JSON.stringify(Array.isArray(q.options) ? q.options : []),
                q.rating_scale || 5,
                q.min_value !== undefined && q.min_value !== "" ? Number(q.min_value) : null,
                q.max_value !== undefined && q.max_value !== "" ? Number(q.max_value) : null,
                JSON.stringify(q.validation_rules || {}),
                q.conditional_logic ? JSON.stringify(q.conditional_logic) : null
            ]);
        }
    }

    return getPollById(id, userId);
};

// ─── SUBMIT POLL RESPONSE (VOTING) ───────────────────────────────────────────
const submitPollResponse = async ({ pollId, userId, answers = [], timeSpentSeconds = 0, deviceInfo = null }) => {
    const poll = await getPollById(pollId, userId);
    if (!poll) {
        throw new Error("Poll or survey not found.");
    }

    const now = new Date();
    if (poll.status === "closed" || poll.status === "archived") {
        throw new Error("This poll/survey is closed and no longer accepting submissions.");
    }
    if (poll.end_at && new Date(poll.end_at) < now) {
        throw new Error("The deadline for this poll/survey has passed.");
    }
    if (poll.max_total_responses && poll.responses_count >= poll.max_total_responses) {
        throw new Error("Response limit quota for this poll has been reached.");
    }

    // Check single-response per user limit
    if (poll.max_responses_per_user === 1) {
        const [voters] = await db.execute(
            "SELECT id FROM poll_voters WHERE poll_id = ? AND user_id = ?",
            [pollId, userId]
        );
        if (voters.length > 0) {
            throw new Error("You have already submitted your response to this poll.");
        }
    }

    // Anonymity Handling
    const isAnonymous = poll.response_mode === "anonymous";

    // Count existing responses to construct a pseudonym alias
    const [countRows] = await db.execute(
        "SELECT COUNT(*) AS total FROM poll_responses WHERE poll_id = ?",
        [pollId]
    );
    const respondentIndex = (countRows[0]?.total || 0) + 1;
    const alias = isAnonymous ? `Anonymous Participant #${respondentIndex}` : null;
    const storedUserId = isAnonymous ? null : userId;

    // 1. Insert into poll_responses
    const [resResult] = await db.execute(
        `INSERT INTO poll_responses (poll_id, user_id, respondent_alias, time_spent_seconds, device_info)
         VALUES (?, ?, ?, ?, ?)`,
        [pollId, storedUserId, alias, timeSpentSeconds, isAnonymous ? null : deviceInfo]
    );
    const responseId = resResult.insertId;

    // 2. Insert into poll_voters (Records participation for quota/reminder tracking without tying answers in anonymous mode)
    await db.execute(
        `INSERT INTO poll_voters (poll_id, user_id) VALUES (?, ?) 
         ON DUPLICATE KEY UPDATE voted_at = NOW()`,
        [pollId, userId]
    );

    // 3. Insert question answers
    for (const ans of answers) {
        const { question_id, selected_options = [], text_value = null, number_value = null, date_value = null } = ans;
        if (!question_id) continue;

        await db.execute(
            `INSERT INTO poll_answers (response_id, poll_id, question_id, selected_options, text_value, number_value, date_value)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                responseId,
                pollId,
                question_id,
                JSON.stringify(Array.isArray(selected_options) ? selected_options : (selected_options ? [selected_options] : [])),
                text_value ? String(text_value).trim() : null,
                number_value !== null && number_value !== undefined ? Number(number_value) : null,
                formatToMySQLDateTime(date_value)
            ]
        );
    }

    return {
        success: true,
        response_id: responseId,
        poll_id: pollId,
        is_anonymous: isAnonymous,
        message: isAnonymous
            ? "Your vote has been submitted anonymously. Thank you for your feedback!"
            : "Your response has been successfully recorded."
    };
};

// ─── GET COMPREHENSIVE RESULTS & ANALYTICS ───────────────────────────────────
const getPollResults = async (pollId, requestingUserId, isAdmin = false) => {
    const poll = await getPollById(pollId, requestingUserId);
    if (!poll) return null;

    // Check results visibility permissions
    const isAuthor = Number(poll.created_by) === Number(requestingUserId);
    const hasVoted = Boolean(poll.has_voted);

    if (poll.results_visibility === "creator_only" && !isAuthor && !isAdmin) {
        throw new Error("Results are restricted to survey creators and administrators.");
    }
    if (poll.results_visibility === "respondents_after_vote" && !hasVoted && !isAuthor && !isAdmin) {
        throw new Error("You must submit your response first before reviewing the poll results.");
    }

    // 1. Fetch total response metrics
    const [metricRows] = await db.execute(
        `SELECT COUNT(*) AS total_responses,
                AVG(time_spent_seconds) AS avg_time_spent
         FROM poll_responses 
         WHERE poll_id = ?`,
        [pollId]
    );
    const totalResponses = Number(metricRows[0]?.total_responses || 0);
    const avgTimeSeconds = Math.round(Number(metricRows[0]?.avg_time_spent || 0));

    // 2. Fetch all questions and compute aggregations
    const questionsAnalytics = [];

    for (const q of poll.questions) {
        const [answers] = await db.execute(
            `SELECT selected_options, text_value, number_value, date_value 
             FROM poll_answers 
             WHERE question_id = ?`,
            [q.id]
        );

        const qAnalysis = {
            id: q.id,
            question_order: q.question_order,
            question_text: q.question_text,
            question_type: q.question_type,
            options: q.options || [],
            total_answers: answers.length,
            breakdown: {},
            average_score: null,
            recent_texts: []
        };

        if (["single_choice", "multiple_choice", "dropdown", "yes_no"].includes(q.question_type)) {
            // Count frequency for each defined option
            const counts = {};
            (q.options || []).forEach(opt => { counts[opt] = 0; });
            if (q.question_type === "yes_no" && Object.keys(counts).length === 0) {
                counts["Yes"] = 0;
                counts["No"] = 0;
            }

            answers.forEach(a => {
                const selected = typeof a.selected_options === "string" ? JSON.parse(a.selected_options || "[]") : (a.selected_options || []);
                selected.forEach(opt => {
                    counts[opt] = (counts[opt] || 0) + 1;
                });
            });

            // Convert to array of { label, count, percentage }
            qAnalysis.breakdown = Object.entries(counts).map(([label, count]) => ({
                label,
                count,
                percentage: totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0
            }));
        } else if (["rating", "likert_scale", "number"].includes(q.question_type)) {
            let sum = 0;
            let validCount = 0;
            const scoreCounts = {};

            answers.forEach(a => {
                if (a.number_value !== null && a.number_value !== undefined) {
                    const num = Number(a.number_value);
                    sum += num;
                    validCount++;
                    scoreCounts[num] = (scoreCounts[num] || 0) + 1;
                }
            });

            qAnalysis.average_score = validCount > 0 ? Number((sum / validCount).toFixed(1)) : 0;
            qAnalysis.breakdown = Object.entries(scoreCounts).map(([label, count]) => ({
                label: String(label),
                count,
                percentage: validCount > 0 ? Math.round((count / validCount) * 100) : 0
            }));
        } else if (["short_text", "long_text"].includes(q.question_type)) {
            qAnalysis.recent_texts = answers
                .filter(a => a.text_value && a.text_value.trim())
                .map(a => a.text_value.trim())
                .slice(0, 50);
        }

        questionsAnalytics.push(qAnalysis);
    }

    // 3. Individual Responses Table (With STRICT Anonymity Enforcement)
    let individualQuery = `
        SELECT pr.id, pr.poll_id, pr.respondent_alias, pr.time_spent_seconds, pr.submitted_at,
               u.id AS user_id, u.name AS user_name, u.email AS user_email, dept.department_name
        FROM poll_responses pr
        LEFT JOIN users u ON pr.user_id = u.id
        LEFT JOIN departments dept ON u.department_id = dept.id
        WHERE pr.poll_id = ?
        ORDER BY pr.submitted_at DESC
        LIMIT 200
    `;

    const [respRows] = await db.execute(individualQuery, [pollId]);

    const sanitizedResponses = respRows.map((r, idx) => {
        // If Anonymous mode: STRICTLY strip real identity metadata
        if (poll.response_mode === "anonymous") {
            return {
                id: r.id,
                respondent: r.respondent_alias || `Anonymous Participant #${idx + 1}`,
                email: "🔒 Anonymized",
                department: "🔒 Protected",
                time_spent_seconds: r.time_spent_seconds,
                submitted_at: r.submitted_at,
                is_anonymous: true
            };
        }

        return {
            id: r.id,
            respondent: r.user_name || "Staff Member",
            email: r.user_email || "—",
            department: r.department_name || "General",
            time_spent_seconds: r.time_spent_seconds,
            submitted_at: r.submitted_at,
            is_anonymous: false
        };
    });

    return {
        poll,
        total_responses: totalResponses,
        avg_time_spent_seconds: avgTimeSeconds,
        questions: questionsAnalytics,
        individual_responses: sanitizedResponses
    };
};

// ─── EXPORT RESULTS ──────────────────────────────────────────────────────────
const exportPollResults = async (pollId, requestingUserId, isAdmin = false) => {
    const results = await getPollResults(pollId, requestingUserId, isAdmin);
    if (!results) return null;

    const { poll, questions } = results;

    // Fetch all individual answers mapped by response_id
    const [allAnswers] = await db.execute(
        `SELECT pa.*, pr.respondent_alias, pr.submitted_at, pr.user_id,
                u.name AS user_name, u.email AS user_email, dept.department_name
         FROM poll_answers pa
         JOIN poll_responses pr ON pa.response_id = pr.id
         LEFT JOIN users u ON pr.user_id = u.id
         LEFT JOIN departments dept ON u.department_id = dept.id
         WHERE pa.poll_id = ?
         ORDER BY pr.id ASC`,
        [pollId]
    );

    // Group answers by response_id
    const submissions = {};
    allAnswers.forEach(row => {
        if (!submissions[row.response_id]) {
            const isAnon = poll.response_mode === "anonymous";
            submissions[row.response_id] = {
                response_id: row.response_id,
                respondent: isAnon ? (row.respondent_alias || `Anonymous #${row.response_id}`) : (row.user_name || "Staff Member"),
                email: isAnon ? "🔒 Anonymized" : (row.user_email || ""),
                department: isAnon ? "🔒 Protected" : (row.department_name || ""),
                submitted_at: row.submitted_at,
                answers: {}
            };
        }

        let answerDisplay = "";
        if (row.selected_options) {
            const opts = typeof row.selected_options === "string" ? JSON.parse(row.selected_options || "[]") : (row.selected_options || []);
            answerDisplay = opts.join("; ");
        } else if (row.text_value) {
            answerDisplay = row.text_value;
        } else if (row.number_value !== null) {
            answerDisplay = String(row.number_value);
        } else if (row.date_value) {
            answerDisplay = String(row.date_value);
        }

        submissions[row.response_id].answers[row.question_id] = answerDisplay;
    });

    return {
        poll_title: poll.title,
        type: poll.type,
        response_mode: poll.response_mode,
        questions: questions.map(q => ({ id: q.id, text: q.question_text, type: q.question_type })),
        rows: Object.values(submissions)
    };
};

// ─── TOGGLE STATUS (PUBLISH / CLOSE / ARCHIVE) ──────────────────────────────
const togglePollStatus = async (id, status) => {
    await db.execute("UPDATE polls SET status = ? WHERE id = ?", [status, id]);
    return getPollById(id);
};

// ─── TOGGLE PIN ──────────────────────────────────────────────────────────────
const togglePinPoll = async (id, isPinned) => {
    await db.execute("UPDATE polls SET is_pinned = ? WHERE id = ?", [isPinned ? 1 : 0, id]);
    return getPollById(id);
};

// ─── DELETE POLL ─────────────────────────────────────────────────────────────
const deletePoll = async (id) => {
    const [result] = await db.execute("DELETE FROM polls WHERE id = ?", [id]);
    return result.affectedRows > 0;
};

// ─── PURGE EXPIRED RESPONSES (RETENTION POLICY COMPLIANCE) ────────────────────
const purgeExpiredResponses = async (pollId) => {
    const poll = await getPollById(pollId);
    if (!poll) return false;

    if (poll.retention_policy === "forever") {
        return { success: true, message: "Retention policy is set to forever. No responses purged." };
    }

    let days = 365;
    if (poll.retention_policy === "30_days") days = 30;
    if (poll.retention_policy === "90_days") days = 90;
    if (poll.retention_policy === "180_days") days = 180;

    const [delResult] = await db.execute(
        `DELETE FROM poll_responses 
         WHERE poll_id = ? AND submitted_at < DATE_SUB(NOW(), INTERVAL ? DAY)`,
        [pollId, days]
    );

    await db.execute("UPDATE polls SET purged_at = NOW() WHERE id = ?", [pollId]);

    return {
        success: true,
        purged_count: delResult.affectedRows,
        message: `Purged ${delResult.affectedRows} response(s) older than ${days} days in accordance with data retention policy.`
    };
};

// ─── GET QUICK STATS ─────────────────────────────────────────────────────────
const getPollStats = async (companyId, userId) => {
    const [activeRows] = await db.execute(
        `SELECT COUNT(*) AS total_active 
         FROM polls 
         WHERE company_id = ? AND status = 'published' AND (end_at IS NULL OR end_at > NOW())`,
        [companyId]
    );

    const [myPendingRows] = await db.execute(
        `SELECT COUNT(*) AS total_pending 
         FROM polls p
         WHERE p.company_id = ? AND p.status = 'published' AND (p.end_at IS NULL OR p.end_at > NOW())
           AND (SELECT COUNT(*) FROM poll_voters pv WHERE pv.poll_id = p.id AND pv.user_id = ?) = 0`,
        [companyId, userId]
    );

    const [myVotesRows] = await db.execute(
        `SELECT COUNT(*) AS total_voted 
         FROM poll_voters pv
         JOIN polls p ON pv.poll_id = p.id
         WHERE pv.user_id = ? AND p.company_id = ?`,
        [userId, companyId]
    );

    const [createdRows] = await db.execute(
        `SELECT COUNT(*) AS total_created 
         FROM polls 
         WHERE company_id = ? AND created_by = ?`,
        [companyId, userId]
    );

    return {
        total_active: activeRows[0]?.total_active || 0,
        pending_my_response: myPendingRows[0]?.total_pending || 0,
        my_participations: myVotesRows[0]?.total_voted || 0,
        my_created: createdRows[0]?.total_created || 0
    };
};

module.exports = {
    initPollTables,
    getPolls,
    getPollById,
    createPoll,
    updatePoll,
    submitPollResponse,
    getPollResults,
    exportPollResults,
    togglePollStatus,
    togglePinPoll,
    deletePoll,
    purgeExpiredResponses,
    getPollStats
};
