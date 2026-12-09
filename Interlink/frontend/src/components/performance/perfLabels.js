export const GOAL_TYPE_LABELS = {
    OBJECTIVE: "Main Goal",
    KEY_RESULT: "Sub-Goal",
    KPI_TARGET: "Metric Target"
};

export const GOAL_STATUS_LABELS = {
    DRAFT: "Draft",
    ON_TRACK: "On Track",
    AT_RISK: "Needs Attention",
    BEHIND: "Behind Schedule",
    COMPLETED: "Completed",
    CANCELLED: "Cancelled"
};

export const REVIEW_STATUS_LABELS = {
    NOT_STARTED: "Not Started",
    SELF_IN_PROGRESS: "Draft Saved",
    SELF_SUBMITTED: "Waiting for Manager",
    MANAGER_IN_PROGRESS: "Manager Reviewing",
    RELEASED: "Published"
};

export const CYCLE_STATUS_LABELS = {
    DRAFT: "Draft",
    ACTIVE: "Open",
    RELEASED: "Published",
    ARCHIVED: "Archived"
};

export const KPI_DIRECTION_LABELS = {
    HIGHER_IS_BETTER: "Higher is better",
    LOWER_IS_BETTER: "Lower is better",
    TARGET_RANGE: "Stay on target"
};

export const SKILL_LEVELS = [
    { level: 1, short: "1 · Beginner", label: "Beginner" },
    { level: 2, short: "2 · Developing", label: "Developing" },
    { level: 3, short: "3 · Independent", label: "Independent" },
    { level: 4, short: "4 · Advanced", label: "Advanced" },
    { level: 5, short: "5 · Expert", label: "Expert" }
];

export const ANONYMITY_LABELS = {
    ANONYMOUS_TO_SUBJECT: "Anonymous (Name hidden from colleague)",
    DOUBLE_BLIND_AGGREGATE: "Strictly Confidential (Hidden from colleague & manager)",
    NAMED: "Named (Your name is shown)"
};

export const DISCLOSURE_LABELS = {
    IMMEDIATE_ON_SUBMIT: "Right after peer submits",
    ON_MANAGER_RELEASE: "When manager publishes review",
    AFTER_CYCLE_LOCK: "After review cycle closes"
};

export const RETENTION_ACTION_LABELS = {
    ARCHIVE_READONLY: "Keep as read-only archive",
    ANONYMIZE_COMMENTS: "Remove names & comments",
    PURGE_SENSITIVE_NOTES: "Delete private manager notes"
};

export const formatLabel = (map, key, fallback = "—") => {
    if (!key) return fallback;
    return map[key] || String(key).replace(/_/g, " ");
};
