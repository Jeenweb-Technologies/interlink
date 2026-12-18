const db = require("../config/db.js");
const {
    getDueRemindersForWorker,
    logReminderDelivery,
    escalateReminder,
    getReminderPreferences
} = require("../models/reminderModel.js");
const { notifyUser } = require("../models/notificationModel.js");
const { runKbStaleContentScan } = require("./kbStaleService.js");
const { runTicketSlaSweep } = require("./ticketDaemon.js");
const { runDocumentGovernanceSweep } = require("./docGovernanceSweepService.js");
const { runWorkflowSlaSweep } = require("./workflowSlaService.js");
const { runScheduledReportsSweep } = require("./scheduledReportService.js");
const { runMailSyncAndRetentionSweep } = require("./mailDaemon.js");
const { runMeetingLifecycleSweep } = require("./meetingLifecycleService.js");
const { isMultiTenantDbEnabled } = require("../config/masterDb.js");
const { getActiveMasterTenants, upsertTenantStatsCache } = require("../models/masterModel.js");
const { runWithTenant } = require("../config/tenantPoolManager.js");

let daemonInterval = null;
const tenantSweepTimestamps = new Map();

async function refreshTenantStatsSnapshot(tenantId) {
    try {
        const [[compRow]] = await db.execute("SELECT COUNT(*) AS cnt FROM companies");
        const [[userRow]] = await db.execute("SELECT COUNT(*) AS cnt FROM users");
        const [[projRow]] = await db.execute("SELECT COUNT(*) AS cnt FROM projects WHERE deleted_at IS NULL");
        const [[primaryComp]] = await db.execute("SELECT name FROM companies ORDER BY id ASC LIMIT 1");
        const [[adminRow]] = await db.execute(
            "SELECT name, username, email, mob_no, active FROM users WHERE role = 'admin' ORDER BY active DESC, id ASC LIMIT 1"
        );
        await upsertTenantStatsCache(tenantId, {
            companies_count: compRow?.cnt || 0,
            users_count: userRow?.cnt || 0,
            projects_count: projRow?.cnt || 0,
            primary_company_name: primaryComp?.name || null,
            admin_name: adminRow?.name || null,
            admin_username: adminRow?.username || null,
            admin_email: adminRow?.email || null,
            admin_phone: adminRow?.mob_no || null,
            admin_active: adminRow?.active
        });
    } catch (_) {}
}

/**
 * Start precision scheduler daemon for background reminders & escalations
 */
const startReminderDaemon = (io) => {
    if (daemonInterval) {
        clearInterval(daemonInterval);
    }

    console.log("[ReminderDaemon] Precision scheduler started (interval: 30s).");

    const runSingleTenantTick = async (tenant = null) => {
        try {
            // 1. Process Due Reminders
            const dueReminders = await getDueRemindersForWorker(50);

            for (const rem of dueReminders) {
                const prefs = await getReminderPreferences(rem.user_id);

                // Check quiet hours (DND)
                let suppressForQuietHours = false;
                if (prefs.quiet_hours_enabled) {
                    const now = new Date();
                    const nowTime = now.toTimeString().slice(0, 8); // "HH:MM:SS"
                    if (prefs.quiet_hours_start < prefs.quiet_hours_end) {
                        suppressForQuietHours = nowTime >= prefs.quiet_hours_start && nowTime <= prefs.quiet_hours_end;
                    } else {
                        // Overnight quiet hours (e.g. 22:00 to 08:00)
                        suppressForQuietHours = nowTime >= prefs.quiet_hours_start || nowTime <= prefs.quiet_hours_end;
                    }
                }

                // In-App Socket.IO delivery + persistent notification bell entry
                if (prefs.channel_in_app && !suppressForQuietHours && io) {
                    io.to(`user_${rem.user_id}`).emit("reminder_alert", {
                        id: rem.id,
                        title: rem.title,
                        description: rem.description,
                        sourceType: rem.source_type,
                        sourceId: rem.source_id,
                        deepLinkUrl: rem.deep_link_url,
                        triggerAt: rem.trigger_at,
                        snoozeCount: rem.snooze_count,
                        timestamp: new Date().toISOString()
                    });
                    await logReminderDelivery(rem.id, rem.user_id, 'in_app', 'sent');

                    await notifyUser({
                        io,
                        organization_id: rem.organization_id || 1,
                        company_id: rem.company_id || 1,
                        user_id: rem.user_id,
                        type: rem.source_type === 'calendar' ? 'calendar_reminder' : 'reminder',
                        title: rem.title,
                        message: rem.description || 'Scheduled reminder is due now',
                        source_type: rem.source_type,
                        source_id: rem.source_id || rem.id,
                        deep_link: rem.deep_link_url || '/reminders'
                    });
                } else if (suppressForQuietHours) {
                    await logReminderDelivery(rem.id, rem.user_id, 'in_app', 'suppressed_quiet_hours');
                }

                // If snoozed, reset status back to pending after firing alert
                if (rem.status === 'snoozed') {
                    await db.execute(`
                        UPDATE reminders 
                        SET status = 'pending', snooze_until = NULL 
                        WHERE id = ?
                    `, [rem.id]);
                }
            }

            // 2. Process Escalations for overdue, unacknowledged reminders
            const [pendingEscalations] = await db.execute(`
                SELECT r.*, u.name as user_name, u.department_id
                FROM reminders r
                JOIN users u ON r.user_id = u.id
                WHERE r.status = 'pending'
                  AND r.escalation_enabled = TRUE
                  AND r.escalated_at IS NULL
                  AND r.trigger_at <= DATE_SUB(NOW(), INTERVAL 60 MINUTE)
                LIMIT 20
            `);

            for (const item of pendingEscalations) {
                let targetEscalateUserId = null;
                try {
                    const escRule = typeof item.escalation_rule === 'string'
                        ? JSON.parse(item.escalation_rule)
                        : item.escalation_rule;

                    targetEscalateUserId = escRule?.escalate_to_user_id || null;
                } catch (_) { }

                // If no specific user specified in rule, escalate to department head or admin
                if (!targetEscalateUserId && item.department_id) {
                    const [dept] = await db.execute(`
                        SELECT manager_id FROM departments WHERE id = ?
                    `, [item.department_id]);
                    if (dept.length > 0 && dept[0].manager_id) {
                        targetEscalateUserId = dept[0].manager_id;
                    }
                }

                if (targetEscalateUserId) {
                    await escalateReminder(item.id, targetEscalateUserId);

                    if (io) {
                        io.to(`user_${targetEscalateUserId}`).emit("reminder_escalated", {
                            id: item.id,
                            title: `[ESCALATED] ${item.title}`,
                            description: `Reminder for ${item.user_name} was unacknowledged for over 60 minutes.`,
                            sourceType: item.source_type,
                            sourceId: item.source_id,
                            deepLinkUrl: item.deep_link_url,
                            originalUserId: item.user_id,
                            originalUserName: item.user_name,
                            timestamp: new Date().toISOString()
                        });
                    }
                }
            }
            // Per-tenant throttled sweeps so Tenant 1 never suppresses Tenant 2
            const nowMs = Date.now();
            const tidKey = tenant?.id || 0;
            const stamps = tenantSweepTimestamps.get(tidKey) || { last60s: 0, last5m: 0, last1h: 0, lastStats: 0 };
            const due60s = nowMs - stamps.last60s >= 60 * 1000;
            const due5m = nowMs - stamps.last5m >= 5 * 60 * 1000;
            const due1h = nowMs - stamps.last1h >= 60 * 60 * 1000;
            const dueStats = nowMs - stamps.lastStats >= 5 * 60 * 1000;

            if (due1h) {
                stamps.last1h = nowMs;
                await runKbStaleContentScan(io, true);
            }
            if (due60s) {
                stamps.last60s = nowMs;
                await runTicketSlaSweep(io, true);
                await runWorkflowSlaSweep(io, true);
                await runScheduledReportsSweep(io, true);
                await runMailSyncAndRetentionSweep(io, true);
                await runMeetingLifecycleSweep(io, true);
            }
            if (due5m) {
                stamps.last5m = nowMs;
                await runDocumentGovernanceSweep(io, true);
            }
            if (tenant?.id && dueStats) {
                stamps.lastStats = nowMs;
                await refreshTenantStatsSnapshot(tenant.id);
            }
            tenantSweepTimestamps.set(tidKey, stamps);
        } catch (err) {
            if (err.code === 'ER_NO_SUCH_TABLE') {
                return; // Suppress logs while tables are being established
            }
            console.error(`[ReminderDaemon] Error${tenant ? ` (${tenant.slug})` : ""} in processing cycle:`, err.message);
        }
    };

    const processTick = async () => {
        if (!isMultiTenantDbEnabled()) {
            return runSingleTenantTick(null);
        }
        try {
            const tenants = await getActiveMasterTenants();
            for (const tenant of tenants) {
                await runWithTenant(tenant, () => runSingleTenantTick(tenant)).catch((err) => {
                    console.warn(`[ReminderDaemon] Skipping tenant ${tenant.slug}:`, err.message);
                });
            }
        } catch (err) {
            console.error("[ReminderDaemon] Failed listing active tenants:", err.message);
        }
    };

    // Run immediately on launch, then every 15 seconds for precision alerting
    processTick();
    daemonInterval = setInterval(processTick, 15000);
};

const stopReminderDaemon = () => {
    if (daemonInterval) {
        clearInterval(daemonInterval);
        daemonInterval = null;
    }
};

module.exports = {
    startReminderDaemon,
    stopReminderDaemon
};
