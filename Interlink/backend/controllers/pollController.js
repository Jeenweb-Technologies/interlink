const pollModel = require("../models/pollModel.js");
const { getAudienceTargets } = require("../models/announcementModel.js");
const { getIO } = require("../socket.js");

// Helper to check admin/manager role
const checkIsAdminOrManager = (user) => {
    if (!user) return false;
    const r = (user.role || "").toLowerCase();
    return r === "admin" || r === "super_admin" || r === "super admin" || r === "developer" || r === "manager";
};

// ─── GET POLLS FEED ──────────────────────────────────────────────────────────
const getFeed = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const { type, status, category, scope, search } = req.query;

        const polls = await pollModel.getPolls(userId, companyId, {
            type,
            status,
            category,
            scope,
            search
        });

        return res.status(200).json({
            success: true,
            polls
        });
    } catch (error) {
        console.error("getFeed Polls Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch polls and surveys",
            error: error.message
        });
    }
};

// ─── GET SINGLE POLL DETAILS ─────────────────────────────────────────────────
const getDetails = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;

        const poll = await pollModel.getPollById(id, userId);
        if (!poll) {
            return res.status(404).json({
                success: false,
                message: "Poll or survey not found"
            });
        }

        return res.status(200).json({
            success: true,
            poll
        });
    } catch (error) {
        console.error("getDetails Poll Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch poll details",
            error: error.message
        });
    }
};

// ─── CREATE POLL / FORM / SURVEY ─────────────────────────────────────────────
const create = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const orgId = req.user.organization_id || 1;

        const {
            type = "poll",
            title,
            description,
            category = "general",
            status = "published",
            response_mode = "identified",
            anonymity_notice,
            target_type = "company",
            target_ids = [],
            start_at,
            end_at,
            is_response_limit_enabled = false,
            max_responses_per_user = 1,
            max_total_responses,
            results_visibility = "respondents_after_vote",
            allow_comments = false,
            is_pinned = false,
            reminders_enabled = true,
            reminder_frequency_days = 3,
            retention_policy = "forever",
            questions = []
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: "Title is required"
            });
        }

        if (!Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({
                success: false,
                message: "At least one question is required for a poll or survey"
            });
        }

        const newPoll = await pollModel.createPoll(
            {
                type,
                title: title.trim(),
                description: description ? description.trim() : null,
                category,
                status,
                response_mode,
                anonymity_notice,
                target_type,
                target_ids,
                start_at,
                end_at,
                is_response_limit_enabled: Boolean(is_response_limit_enabled),
                max_responses_per_user: Number(max_responses_per_user) || 1,
                max_total_responses: max_total_responses ? Number(max_total_responses) : null,
                results_visibility,
                allow_comments: Boolean(allow_comments),
                is_pinned: Boolean(is_pinned),
                reminders_enabled: Boolean(reminders_enabled),
                reminder_frequency_days: Number(reminder_frequency_days) || 3,
                retention_policy,
                questions
            },
            userId,
            companyId,
            orgId
        );

        // Broadcast via Socket.IO
        const io = getIO();
        if (io) {
            io.emit("poll_created", {
                poll: newPoll,
                company_id: companyId
            });
        }

        return res.status(201).json({
            success: true,
            message: `${type.toUpperCase()} created and published successfully`,
            poll: newPoll
        });
    } catch (error) {
        console.error("create Poll Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create poll or survey",
            error: error.message
        });
    }
};

// ─── UPDATE POLL / FORM / SURVEY ─────────────────────────────────────────────
const update = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await pollModel.getPollById(id, userId);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Poll or survey not found"
            });
        }

        if (!isSuperOrAdmin && Number(existing.created_by) !== Number(userId)) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to edit this item"
            });
        }

        const updated = await pollModel.updatePoll(id, req.body, userId);

        const io = getIO();
        if (io) {
            io.emit("poll_updated", {
                poll: updated,
                company_id: updated.company_id
            });
        }

        return res.status(200).json({
            success: true,
            message: "Poll updated successfully",
            poll: updated
        });
    } catch (error) {
        console.error("update Poll Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update poll",
            error: error.message
        });
    }
};

// ─── SUBMIT RESPONSE (VOTING) ────────────────────────────────────────────────
const submit = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const { answers = [], time_spent_seconds = 0 } = req.body;
        const deviceInfo = req.headers["user-agent"] ? req.headers["user-agent"].substring(0, 250) : "Browser";

        const submissionResult = await pollModel.submitPollResponse({
            pollId: id,
            userId,
            answers,
            timeSpentSeconds: Number(time_spent_seconds) || 0,
            deviceInfo
        });

        // Notify via Socket.IO
        const io = getIO();
        if (io) {
            io.emit("poll_response_submitted", {
                poll_id: Number(id),
                is_anonymous: submissionResult.is_anonymous
            });
        }

        return res.status(200).json({
            success: true,
            message: submissionResult.message,
            result: submissionResult
        });
    } catch (error) {
        console.error("submit Poll Error:", error);
        return res.status(400).json({
            success: false,
            message: error.message || "Failed to submit response"
        });
    }
};

// ─── GET RESULTS & ANALYTICS ─────────────────────────────────────────────────
const getResults = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isAdmin = checkIsAdminOrManager(req.user);

        const results = await pollModel.getPollResults(id, userId, isAdmin);
        if (!results) {
            return res.status(404).json({
                success: false,
                message: "Poll results not found"
            });
        }

        return res.status(200).json({
            success: true,
            results
        });
    } catch (error) {
        console.error("getResults Error:", error);
        return res.status(403).json({
            success: false,
            message: error.message || "Failed to fetch poll results"
        });
    }
};

// ─── EXPORT RESULTS ──────────────────────────────────────────────────────────
const exportResults = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isAdmin = checkIsAdminOrManager(req.user);

        const exportData = await pollModel.exportPollResults(id, userId, isAdmin);
        if (!exportData) {
            return res.status(404).json({
                success: false,
                message: "No export data available"
            });
        }

        const format = (req.query.format || "json").toLowerCase();

        if (format === "csv") {
            // Build CSV string
            const headers = ["Response ID", "Respondent", "Email", "Department", "Submitted At"];
            exportData.questions.forEach(q => headers.push(`"${q.text.replace(/"/g, '""')}"`));

            const lines = [headers.join(",")];

            exportData.rows.forEach(r => {
                const line = [
                    r.response_id,
                    `"${(r.respondent || '').replace(/"/g, '""')}"`,
                    `"${(r.email || '').replace(/"/g, '""')}"`,
                    `"${(r.department || '').replace(/"/g, '""')}"`,
                    `"${new Date(r.submitted_at).toISOString()}"`
                ];

                exportData.questions.forEach(q => {
                    const ans = r.answers[q.id] || "";
                    line.push(`"${String(ans).replace(/"/g, '""')}"`);
                });

                lines.push(line.join(","));
            });

            const csvContent = lines.join("\n");
            res.setHeader("Content-Type", "text/csv");
            res.setHeader("Content-Disposition", `attachment; filename=poll_${id}_export.csv`);
            return res.status(200).send(csvContent);
        }

        return res.status(200).json({
            success: true,
            export: exportData
        });
    } catch (error) {
        console.error("exportResults Error:", error);
        return res.status(403).json({
            success: false,
            message: error.message || "Failed to export results"
        });
    }
};

// ─── TOGGLE STATUS ───────────────────────────────────────────────────────────
const toggleStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await pollModel.getPollById(id, userId);
        if (!existing) {
            return res.status(404).json({ success: false, message: "Poll not found" });
        }

        if (!isSuperOrAdmin && Number(existing.created_by) !== Number(userId)) {
            return res.status(403).json({ success: false, message: "Unauthorized" });
        }

        const updated = await pollModel.togglePollStatus(id, status);
        return res.status(200).json({
            success: true,
            message: `Status updated to ${status}`,
            poll: updated
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── TOGGLE PIN ──────────────────────────────────────────────────────────────
const togglePin = async (req, res) => {
    try {
        const { id } = req.params;
        const { is_pinned } = req.body;
        const updated = await pollModel.togglePinPoll(id, Boolean(is_pinned));
        return res.status(200).json({
            success: true,
            message: is_pinned ? "Poll pinned to top" : "Poll unpinned",
            poll: updated
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── DELETE POLL ─────────────────────────────────────────────────────────────
const remove = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await pollModel.getPollById(id, userId);
        if (!existing) {
            return res.status(404).json({ success: false, message: "Poll not found" });
        }

        if (!isSuperOrAdmin && Number(existing.created_by) !== Number(userId)) {
            return res.status(403).json({ success: false, message: "Unauthorized to delete" });
        }

        await pollModel.deletePoll(id);
        return res.status(200).json({
            success: true,
            message: "Poll deleted successfully"
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── PURGE EXPIRED RESPONSES (RETENTION POLICY) ──────────────────────────────
const purgeRetention = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;
        const isSuperOrAdmin = checkIsAdminOrManager(req.user);

        const existing = await pollModel.getPollById(id, userId);
        if (!existing) {
            return res.status(404).json({ success: false, message: "Poll not found" });
        }

        if (!isSuperOrAdmin && Number(existing.created_by) !== Number(userId)) {
            return res.status(403).json({ success: false, message: "Unauthorized to purge data" });
        }

        const purgeResult = await pollModel.purgeExpiredResponses(id);
        return res.status(200).json(purgeResult);
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── GET STATS ───────────────────────────────────────────────────────────────
const getStats = async (req, res) => {
    try {
        const userId = req.user.id;
        const companyId = req.user.company_id || 1;
        const stats = await pollModel.getPollStats(companyId, userId);
        return res.status(200).json({ success: true, stats });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// ─── GET AUDIENCE METADATA ───────────────────────────────────────────────────
const getAudienceMetadata = async (req, res) => {
    try {
        const companyId = req.user.company_id || 1;
        const targets = await getAudienceTargets(companyId);
        return res.status(200).json({ success: true, targets });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
    getFeed,
    getDetails,
    create,
    update,
    submit,
    getResults,
    exportResults,
    toggleStatus,
    togglePin,
    remove,
    purgeRetention,
    getStats,
    getAudienceMetadata
};
