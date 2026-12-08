export const PROCESS_TYPE_META = {
    EXPENSE_CLAIM: {
        key: "EXPENSE_CLAIM",
        label: "Expense Claims",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200"
    },
    TIMESHEET: {
        key: "TIMESHEET",
        label: "Timesheets",
        badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200"
    },
    DOCUMENT_REVIEW: {
        key: "DOCUMENT_REVIEW",
        label: "Document Review",
        badgeClass: "bg-sky-50 text-sky-700 border-sky-200"
    },
    ACCESS_REQUEST: {
        key: "ACCESS_REQUEST",
        label: "Access Requests",
        badgeClass: "bg-amber-50 text-amber-700 border-amber-200"
    },
    ADMIN_REQUEST: {
        key: "ADMIN_REQUEST",
        label: "Admin Requests",
        badgeClass: "bg-purple-50 text-purple-700 border-purple-200"
    }
};

export const STATUS_BADGE_MAP = {
    IN_PROGRESS: "bg-blue-50 text-[#2878C7] border-blue-200",
    ACTIVE: "bg-blue-50 text-[#2878C7] border-blue-200",
    PENDING: "bg-slate-100 text-[#5B6573] border-[#E2E8F0]",
    APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    PUBLISHED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    DRAFT: "bg-slate-100 text-[#5B6573] border-[#E2E8F0]",
    DEPRECATED: "bg-amber-50 text-amber-700 border-amber-200",
    CHANGES_REQUESTED: "bg-amber-50 text-amber-700 border-amber-200",
    ESCALATED: "bg-rose-50 text-rose-700 border-rose-200",
    REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
    REASSIGNED: "bg-indigo-50 text-indigo-700 border-indigo-200",
    CANCELLED: "bg-slate-100 text-slate-500 border-slate-200",
    SKIPPED_SOD: "bg-orange-50 text-orange-700 border-orange-200"
};

export const STATUS_LABEL_MAP = {
    IN_PROGRESS: "Pending Review",
    ACTIVE: "Current Stage",
    PENDING: "Queued",
    APPROVED: "Approved",
    COMPLETED: "Completed",
    PUBLISHED: "Active",
    DRAFT: "Draft",
    DEPRECATED: "Previous Version",
    CHANGES_REQUESTED: "Needs Changes",
    ESCALATED: "Overdue",
    REJECTED: "Rejected",
    REASSIGNED: "Transferred",
    CANCELLED: "Cancelled",
    SKIPPED_SOD: "Skipped (Conflict)"
};

export const APPROVER_SOURCE_LABEL_MAP = {
    REPORTING_MANAGER: "Reporting Manager",
    DEPARTMENT_HEAD: "Department Head",
    PROJECT_MANAGER: "Project Manager",
    FINANCE_REVIEWER: "Finance Reviewer",
    RESOURCE_OWNER: "Owner",
    USER_TYPE: "Role",
    ROLE: "Role",
    SPECIFIC_USER: "Assigned Person",
    ADMIN_USER: "Company Admin"
};

export const isWorkflowAdminUser = () => {
    try {
        const user = JSON.parse(localStorage.getItem("user") || "{}");
        const role = String(user?.role || "").toLowerCase();
        return role === "admin" || role === "super admin" || role === "super_admin";
    } catch {
        return false;
    }
};

export const getCurrentWorkflowUserId = () => {
    try {
        const user = JSON.parse(localStorage.getItem("user") || "{}");
        return Number(user?.id || 0);
    } catch {
        return 0;
    }
};

export const getSourceEntityRoute = (sourceEntityType, sourceEntityId) => {
    if (!sourceEntityId) return null;
    switch (sourceEntityType) {
        case "expense_claim":
            return { path: `/expenses/${sourceEntityId}`, label: "View Expense" };
        case "document":
            return { path: `/documents/${sourceEntityId}/view`, label: "View Document" };
        case "timesheet":
            return { path: "/timesheets", label: "Open Timesheets" };
        case "doc_access_request":
            return { path: "/documents/access-requests", label: "View Access Request" };
        default:
            return null;
    }
};

export const APPROVER_TYPE_OPTIONS = [
    { value: "REPORTING_MANAGER", label: "Reporting Manager" },
    { value: "DEPARTMENT_HEAD", label: "Department Head" },
    { value: "PROJECT_MANAGER", label: "Project Manager" },
    { value: "FINANCE_REVIEWER", label: "Finance Reviewer" },
    { value: "RESOURCE_OWNER", label: "Resource / Document Owner" },
    { value: "USER_TYPE", label: "User Role / Type" },
    { value: "SPECIFIC_USER", label: "Specific User" },
    { value: "ADMIN_USER", label: "Company Administrator" }
];
