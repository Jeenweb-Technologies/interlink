const db = require("../config/db.js");
const { resolveEscalationTarget } = require("./ticketSlaService.js");
const { sendEmail, wrapInterlinkTemplate } = require("./emailService.js");

let lastSweepAt = 0;
const SWEEP_INTERVAL_MS = 60 * 1000; // Run SLA & escalation checks every 60 seconds

/**
 * Periodic SLA warning, breach detection, and auto-escalation sweep
 */
const runTicketSlaSweep = async (io = null, force = false) => {
    const nowMs = Date.now();
    if (!force && nowMs - lastSweepAt < SWEEP_INTERVAL_MS) {
        return;
    }
    lastSweepAt = nowMs;

    try {
        // 1. Mark First-Response SLA Breaches
        const [frBreached] = await db.execute(`
            SELECT t.id, t.tenant_id, t.company_id, t.ticket_code, t.subject, t.assignee_id, t.queue_id
            FROM tickets t
            WHERE t.deleted_at IS NULL
              AND t.status IN ('open', 'in_progress', 'escalated')
              AND t.sla_paused_at IS NULL
              AND t.first_response_at IS NULL
              AND t.first_response_breached = 0
              AND t.first_response_due_at IS NOT NULL
              AND t.first_response_due_at < NOW()
            LIMIT 50
        `);

        for (const t of frBreached) {
            await db.execute(
                "UPDATE tickets SET first_response_breached = 1 WHERE id = ?",
                [t.id]
            );
            await db.execute(
                `INSERT INTO ticket_audit_logs (ticket_id, tenant_id, company_id, actor_id, action, old_value, new_value, description)
                 VALUES (?, ?, ?, NULL, 'first_response_sla_breached', NULL, ?, ?)`,
                [
                    t.id,
                    t.tenant_id,
                    t.company_id,
                    JSON.stringify({ first_response_breached: true }),
                    `First response SLA target breached for ${t.ticket_code}.`
                ]
            );
            if (io && t.assignee_id) {
                io.to(`user_${t.assignee_id}`).emit("ticket_sla_warning", {
                    ticketId: t.id,
                    ticketCode: t.ticket_code,
                    subject: t.subject,
                    type: "first_response_breached",
                    timestamp: new Date().toISOString()
                });
            }
        }

        // 2. Send SLA Warning Alerts when approaching resolution threshold (default 80%)
        const [warningCandidates] = await db.execute(`
            SELECT t.id, t.tenant_id, t.company_id, t.ticket_code, t.subject, t.assignee_id, t.queue_id,
                   t.created_at, t.resolution_due_at, t.sla_paused_seconds,
                   COALESCE(p.warning_threshold_pct, 80) AS warning_threshold_pct
            FROM tickets t
            LEFT JOIN ticket_sla_policies p ON p.id = t.sla_policy_id
            WHERE t.deleted_at IS NULL
              AND t.status IN ('open', 'in_progress', 'escalated')
              AND t.sla_paused_at IS NULL
              AND t.sla_warning_sent_at IS NULL
              AND t.resolution_breached = 0
              AND t.resolution_due_at IS NOT NULL
              AND t.resolution_due_at > NOW()
            LIMIT 100
        `);

        for (const t of warningCandidates) {
            const createdMs = new Date(t.created_at).getTime();
            const dueMs = new Date(t.resolution_due_at).getTime();
            const totalWindowMs = Math.max(60000, dueMs - createdMs);
            const elapsedMs = nowMs - createdMs;
            const pct = (elapsedMs / totalWindowMs) * 100;

            if (pct >= Number(t.warning_threshold_pct || 80)) {
                await db.execute(
                    "UPDATE tickets SET sla_warning_sent_at = NOW() WHERE id = ?",
                    [t.id]
                );
                await db.execute(
                    `INSERT INTO ticket_audit_logs (ticket_id, tenant_id, company_id, actor_id, action, old_value, new_value, description)
                     VALUES (?, ?, ?, NULL, 'sla_warning', NULL, ?, ?)`,
                    [
                        t.id,
                        t.tenant_id,
                        t.company_id,
                        JSON.stringify({ threshold_pct: t.warning_threshold_pct }),
                        `SLA warning triggered (${Math.round(pct)}% of resolution window elapsed).`
                    ]
                );

                if (io) {
                    const payload = {
                        ticketId: t.id,
                        ticketCode: t.ticket_code,
                        subject: t.subject,
                        type: "resolution_warning",
                        elapsedPct: Math.round(pct),
                        timestamp: new Date().toISOString()
                    };
                    if (t.assignee_id) io.to(`user_${t.assignee_id}`).emit("ticket_sla_warning", payload);
                    io.to(`ticket_${t.id}`).emit("ticket_sla_warning", payload);
                }
            }
        }

        // 3. Resolution SLA Breaches + Auto-Escalation
        const [resBreached] = await db.execute(`
            SELECT t.*, p.auto_escalate_on_breach, p.escalate_to_role, p.escalate_to_user_id
            FROM tickets t
            LEFT JOIN ticket_sla_policies p ON p.id = t.sla_policy_id
            WHERE t.deleted_at IS NULL
              AND t.status IN ('open', 'in_progress', 'escalated')
              AND t.sla_paused_at IS NULL
              AND t.resolution_breached = 0
              AND t.resolution_due_at IS NOT NULL
              AND t.resolution_due_at < NOW()
            LIMIT 50
        `);

        for (const t of resBreached) {
            const shouldEscalate = t.auto_escalate_on_breach === null ? true : Boolean(t.auto_escalate_on_breach);
            let escalateToId = null;

            if (shouldEscalate) {
                escalateToId = await resolveEscalationTarget(t, {
                    escalate_to_role: t.escalate_to_role || "queue_lead",
                    escalate_to_user_id: t.escalate_to_user_id || null
                });
            }

            if (shouldEscalate && escalateToId) {
                await db.execute(
                    `UPDATE tickets
                     SET resolution_breached = 1,
                         status = 'escalated',
                         escalation_level = escalation_level + 1,
                         escalated_at = NOW(),
                         escalated_to_id = ?
                     WHERE id = ?`,
                    [escalateToId, t.id]
                );
                await db.execute(
                    `INSERT INTO ticket_audit_logs (ticket_id, tenant_id, company_id, actor_id, action, old_value, new_value, description)
                     VALUES (?, ?, ?, NULL, 'sla_breached_escalated', ?, ?, ?)`,
                    [
                        t.id,
                        t.tenant_id,
                        t.company_id,
                        JSON.stringify({ status: t.status, escalation_level: t.escalation_level }),
                        JSON.stringify({ status: "escalated", escalation_level: (t.escalation_level || 0) + 1, escalated_to_id: escalateToId }),
                        `Resolution SLA breached; ticket auto-escalated (level ${(t.escalation_level || 0) + 1}).`
                    ]
                );

                if (io) {
                    const escPayload = {
                        ticketId: t.id,
                        ticketCode: t.ticket_code,
                        subject: t.subject,
                        escalatedToId: escalateToId,
                        escalationLevel: (t.escalation_level || 0) + 1,
                        timestamp: new Date().toISOString()
                    };
                    io.to(`user_${escalateToId}`).emit("ticket_escalated", escPayload);
                    if (t.assignee_id) io.to(`user_${t.assignee_id}`).emit("ticket_escalated", escPayload);
                    io.to(`ticket_${t.id}`).emit("ticket_updated", { ticketId: t.id, action: "escalated" });
                }

                // Best-effort email alert
                try {
                    const [uRows] = await db.execute("SELECT email, name FROM users WHERE id = ? LIMIT 1", [escalateToId]);
                    if (uRows.length > 0 && uRows[0].email) {
                        await sendEmail({
                            to: uRows[0].email,
                            subject: `[SLA Escalation] ${t.ticket_code}: ${t.subject}`,
                            html: wrapInterlinkTemplate({
                                title: `Ticket Escalated: ${t.ticket_code}`,
                                preheader: `SLA breach escalation for ${t.ticket_code}`,
                                contentHtml: `<p>Hello ${uRows[0].name || "Team Lead"},</p>
                                           <p>Ticket <strong>${t.ticket_code}</strong> ("${t.subject}") breached its resolution SLA target and has been escalated to you.</p>
                                           <p>Priority: <strong>${String(t.priority).toUpperCase()}</strong></p>`
                            })
                        });
                    }
                } catch (_) {}
            } else {
                await db.execute(
                    "UPDATE tickets SET resolution_breached = 1 WHERE id = ?",
                    [t.id]
                );
                await db.execute(
                    `INSERT INTO ticket_audit_logs (ticket_id, tenant_id, company_id, actor_id, action, old_value, new_value, description)
                     VALUES (?, ?, ?, NULL, 'sla_breached', NULL, ?, ?)`,
                    [
                        t.id,
                        t.tenant_id,
                        t.company_id,
                        JSON.stringify({ resolution_breached: true }),
                        `Resolution SLA target breached for ${t.ticket_code}.`
                    ]
                );
            }
        }
    } catch (err) {
        if (err.code !== "ER_NO_SUCH_TABLE") {
            console.error("[TicketDaemon] SLA sweep warning:", err.message);
        }
    }
};

module.exports = {
    runTicketSlaSweep
};
