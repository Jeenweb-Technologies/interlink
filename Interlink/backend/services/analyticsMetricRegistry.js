/**
 * Single source of truth for Reporting & Analytics metric definitions, formulas,
 * inclusion/exclusion rules, and data freshness metadata.
 */

const DASHBOARD_KEYS = Object.freeze([
    "work",
    "projects",
    "tasks",
    "tickets",
    "documents",
    "time",
    "expenses",
    "performance"
]);

const METRIC_DEFINITIONS = Object.freeze({
    // Projects
    project_milestone_status: {
        key: "project_milestone_status",
        domain: "projects",
        label: "Project Milestone Status",
        unit: "count",
        formula: "COUNT(project_milestones) grouped by status (pending, achieved, delayed)",
        inclusions: "Milestones belonging to permitted, non-deleted projects (projects.deleted_at IS NULL).",
        exclusions: "Soft-deleted projects and private/restricted projects where viewer is not a member or admin."
    },
    project_status_summary: {
        key: "project_status_summary",
        domain: "projects",
        label: "Project Portfolio Status",
        unit: "count",
        formula: "COUNT(projects) grouped by status (planning, active, on_hold, completed, archived, cancelled)",
        inclusions: "Permitted non-deleted projects in active organization/company.",
        exclusions: "Soft-deleted projects (projects.deleted_at IS NOT NULL)."
    },

    // Tasks
    task_completion_rate: {
        key: "task_completion_rate",
        domain: "tasks",
        label: "Task Completion Rate",
        unit: "%",
        formula: "(COUNT(tasks WHERE status = 'done') / NULLIF(COUNT(tasks WHERE status <> 'cancelled'), 0)) * 100",
        inclusions: "Non-deleted tasks within permitted scope.",
        exclusions: "Cancelled tasks (status = 'cancelled') and soft-deleted tasks (deleted_at IS NOT NULL)."
    },
    overdue_tasks_count: {
        key: "overdue_tasks_count",
        domain: "tasks",
        label: "Overdue Tasks",
        unit: "count",
        formula: "COUNT(tasks WHERE status NOT IN ('done', 'cancelled') AND due_date < NOW())",
        inclusions: "Open/in-progress/blocked tasks whose due_date has passed.",
        exclusions: "Completed ('done'), cancelled, or soft-deleted tasks, and tasks without a due_date."
    },
    workload_by_assignee: {
        key: "workload_by_assignee",
        domain: "tasks",
        label: "Assignee Workload",
        unit: "tasks / hours",
        formula: "Per permitted assignee: COUNT(active tasks), SUM(estimated_hours), SUM(actual_hours)",
        inclusions: "Active tasks (status NOT IN ('done', 'cancelled')) joined via task_assignees.",
        exclusions: "Completed, cancelled, and soft-deleted tasks."
    },

    // Tickets
    ticket_volume: {
        key: "ticket_volume",
        domain: "tickets",
        label: "Ticket Volume",
        unit: "count",
        formula: "COUNT(tickets) broken down into active (open, in_progress, pending_requester, escalated) and resolved_closed (resolved, closed)",
        inclusions: "Non-deleted tickets in permitted queues/scope.",
        exclusions: "Soft-deleted tickets (deleted_at IS NOT NULL)."
    },
    avg_first_response_mins: {
        key: "avg_first_response_mins",
        domain: "tickets",
        label: "Avg First Response Time",
        unit: "minutes",
        formula: "AVG(TIMESTAMPDIFF(MINUTE, created_at, first_response_at))",
        inclusions: "Non-deleted tickets where first_response_at IS NOT NULL.",
        exclusions: "Tickets awaiting first agent response."
    },
    avg_resolution_mins: {
        key: "avg_resolution_mins",
        domain: "tickets",
        label: "Avg Resolution Time",
        unit: "minutes",
        formula: "AVG(GREATEST(0, TIMESTAMPDIFF(MINUTE, created_at, resolved_at) - ROUND(sla_paused_seconds / 60)))",
        inclusions: "Non-deleted tickets where resolved_at IS NOT NULL; deducts paused SLA time.",
        exclusions: "Unresolved tickets."
    },
    sla_compliance_pct: {
        key: "sla_compliance_pct",
        domain: "tickets",
        label: "SLA Compliance",
        unit: "%",
        formula: "(COUNT(tickets WHERE first_response_breached = 0 AND resolution_breached = 0) / NULLIF(COUNT(tickets), 0)) * 100",
        inclusions: "All non-deleted tickets matching active filters.",
        exclusions: "Soft-deleted tickets."
    },

    // Documents
    document_storage_bytes: {
        key: "document_storage_bytes",
        domain: "documents",
        label: "Document Storage",
        unit: "bytes",
        formula: "COALESCE(SUM(document_versions.size_bytes), 0) on current_version_id vs SUM(doc_spaces.quota_bytes)",
        inclusions: "Active/archived documents (deleted_at IS NULL) across permitted doc_spaces.",
        exclusions: "Soft-deleted documents (deleted_at IS NOT NULL)."
    },
    classification_breakdown: {
        key: "classification_breakdown",
        domain: "documents",
        label: "Document Classification Distribution",
        unit: "count / bytes",
        formula: "COUNT(DISTINCT documents.id) and SUM(current_version.size_bytes) grouped by classification_key",
        inclusions: "Permitted non-deleted documents.",
        exclusions: "Soft-deleted documents."
    },
    access_events_count: {
        key: "access_events_count",
        domain: "documents",
        label: "Document Access Events",
        unit: "count",
        formula: "COUNT(doc_audit_logs.id) grouped by action (view_granted, view_denied, download_attempt, download_completed, download_denied) and outcome",
        inclusions: "Audit log events for permitted scope (requires document_audit permission for event drilldown).",
        exclusions: "System non-access events."
    },
    pending_reviews_count: {
        key: "pending_reviews_count",
        domain: "documents",
        label: "Pending Document Reviews",
        unit: "count",
        formula: "COUNT(doc_approval_workflows.id WHERE status = 'pending')",
        inclusions: "Active pending approval workflows for non-deleted documents in permitted scope.",
        exclusions: "Completed, rejected, or cancelled workflows."
    },

    // Time (Attendance & Timesheets)
    attendance_exceptions_count: {
        key: "attendance_exceptions_count",
        domain: "time",
        label: "Attendance Exceptions",
        unit: "count",
        formula: "COUNT(attendance_daily_summaries WHERE late_minutes > 0 OR early_exit_minutes > 0 OR overtime_minutes > 0 OR status IN ('LATE','HALF_DAY','ABSENT') OR (first_clock_in IS NOT NULL AND last_clock_out IS NULL AND work_date < CURDATE()))",
        inclusions: "Daily summary records in permitted scope and date range.",
        exclusions: "Normal full-day on-time records without overtime or missing clock-out."
    },
    submitted_approved_hours: {
        key: "submitted_approved_hours",
        domain: "time",
        label: "Submitted vs Approved Hours",
        unit: "hours",
        formula: "SUM(timesheets.total_hours) grouped by timesheets.status (SUBMITTED, APPROVED, DRAFT, REJECTED)",
        inclusions: "Weekly timesheet headers overlapping the selected date range within permitted scope.",
        exclusions: "None."
    },
    project_time_allocation: {
        key: "project_time_allocation",
        domain: "time",
        label: "Project Time Allocation",
        unit: "hours",
        formula: "SUM(time_entries.duration_hours), billable vs non-billable, grouped by time_entries.project_id",
        inclusions: "Logged time_entries within date range and permitted employee/project scope.",
        exclusions: "Unlogged periods."
    },

    // Expenses
    expense_totals: {
        key: "expense_totals",
        domain: "expenses",
        label: "Expense Totals",
        unit: "base_currency",
        formula: "SUM(expense_claim_items.base_amount) in company base_currency for claimed, approved (APPROVED|REIMBURSEMENT_PROCESSING|PAID), paid (PAID), and rejected (REJECTED)",
        inclusions: "Non-deleted, non-cancelled claims converted to base_currency via fx_rate.",
        exclusions: "Soft-deleted claims (deleted_at IS NOT NULL) and CANCELLED claims."
    },
    approval_aging: {
        key: "approval_aging",
        domain: "expenses",
        label: "Expense Approval Aging",
        unit: "count / days",
        formula: "Pending claims (status IN ('SUBMITTED','IN_REVIEW','CLARIFICATION_REQUESTED','FINANCE_REVIEW')) bucketed by TIMESTAMPDIFF(DAY, COALESCE(submitted_at, created_at), NOW()): 0-2d, 3-7d, 8-14d, 15+d; plus AVG pending age days",
        inclusions: "Active pending claims awaiting manager or finance approval.",
        exclusions: "Draft, approved, paid, rejected, cancelled, or deleted claims."
    },
    reimbursement_status_breakdown: {
        key: "reimbursement_status_breakdown",
        domain: "expenses",
        label: "Reimbursement Status",
        unit: "count / base_currency",
        formula: "COUNT(expense_claims.id) and SUM(total_base_amount) grouped by reimbursement_status (UNPAID, SCHEDULED, PROCESSING, PAID, FAILED)",
        inclusions: "Non-deleted, non-cancelled claims within permitted scope.",
        exclusions: "Cancelled and soft-deleted claims."
    },

    // Performance
    cycle_completion_pct: {
        key: "cycle_completion_pct",
        domain: "performance",
        label: "Performance Cycle Completion",
        unit: "%",
        formula: "(COUNT(perf_reviews WHERE status = 'RELEASED') / NULLIF(COUNT(perf_reviews.id), 0)) * 100",
        inclusions: "Reviews in permitted scope; status breakdown across NOT_STARTED, SELF_IN_PROGRESS, SELF_SUBMITTED, MANAGER_IN_PROGRESS, RELEASED.",
        exclusions: "Draft cycles without assigned reviews."
    },
    goal_progress_avg: {
        key: "goal_progress_avg",
        domain: "performance",
        label: "Goal Progress",
        unit: "%",
        formula: "AVG(perf_goals.progress_pct) and counts by status (ON_TRACK, AT_RISK, BEHIND, COMPLETED)",
        inclusions: "Non-cancelled goals (status <> 'CANCELLED') in permitted scope.",
        exclusions: "Cancelled goals."
    }
});

const getMetricsForDashboard = (dashboardKey) => {
    if (dashboardKey === "work") {
        return Object.values(METRIC_DEFINITIONS);
    }
    return Object.values(METRIC_DEFINITIONS).filter((m) => m.domain === dashboardKey);
};

const buildFreshnessMetadata = () => {
    const nowIso = new Date().toISOString();
    return {
        mode: "REALTIME_QUERY",
        computed_at: nowIso,
        data_as_of: nowIso,
        note: "Computed live from operational tables at request time; excludes soft-deleted records."
    };
};

module.exports = {
    DASHBOARD_KEYS,
    METRIC_DEFINITIONS,
    getMetricsForDashboard,
    buildFreshnessMetadata
};
