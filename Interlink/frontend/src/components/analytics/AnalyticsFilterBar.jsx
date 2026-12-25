const STATUS_OPTIONS_BY_DASHBOARD = {
    work: [],
    projects: ["planning", "active", "on_hold", "completed", "archived", "cancelled"],
    tasks: ["backlog", "todo", "in_progress", "in_review", "done", "cancelled", "blocked"],
    tickets: ["open", "in_progress", "pending_requester", "escalated", "resolved", "closed", "merged"],
    documents: ["scanning", "active", "pending_approval", "rejected", "archived", "quarantined"],
    time: ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED"],
    expenses: ["DRAFT", "SUBMITTED", "IN_REVIEW", "CLARIFICATION_REQUESTED", "FINANCE_REVIEW", "APPROVED", "REIMBURSEMENT_PROCESSING", "PAID", "REJECTED"],
    performance: ["NOT_STARTED", "SELF_IN_PROGRESS", "SELF_SUBMITTED", "MANAGER_IN_PROGRESS", "RELEASED"]
};

export default function AnalyticsFilterBar({
    dashboardKey,
    filters,
    onChange,
    onReset,
    permittedFilters = [],
    options = {}
}) {
    const canFilter = (key) => permittedFilters.includes(key);
    const teamOptions = dashboardKey === "documents" ? (options.docTeams || []) : (options.teams || []);
    const statusOptions = STATUS_OPTIONS_BY_DASHBOARD[dashboardKey] || [];

    const update = (key, val) => {
        onChange({ ...filters, [key]: val });
    };

    const hasActive = Object.values(filters).some(Boolean);

    return (
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6573]">
                    Permitted Filters
                </span>
                {hasActive && (
                    <button
                        type="button"
                        onClick={onReset}
                        className="text-xs font-semibold org-accent-text hover:underline cursor-pointer"
                    >
                        Reset Filters
                    </button>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                {canFilter("date_from") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">From Date</label>
                        <input
                            type="date"
                            value={filters.date_from || ""}
                            onChange={(e) => update("date_from", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        />
                    </div>
                )}

                {canFilter("date_to") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">To Date</label>
                        <input
                            type="date"
                            value={filters.date_to || ""}
                            onChange={(e) => update("date_to", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        />
                    </div>
                )}

                {canFilter("department_id") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Department</label>
                        <select
                            value={filters.department_id || ""}
                            onChange={(e) => update("department_id", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Permitted Departments</option>
                            {(options.departments || []).map((d) => (
                                <option key={d.id} value={d.id}>{d.department_name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {canFilter("team_id") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Team</label>
                        <select
                            value={filters.team_id || ""}
                            onChange={(e) => update("team_id", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Permitted Teams</option>
                            {teamOptions.map((t) => (
                                <option key={t.id} value={t.id}>{t.name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {canFilter("employee_id") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Employee</label>
                        <select
                            value={filters.employee_id || ""}
                            onChange={(e) => update("employee_id", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Permitted Employees</option>
                            {(options.employees || []).map((u) => (
                                <option key={u.id} value={u.id}>{u.name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {canFilter("project_id") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Project</label>
                        <select
                            value={filters.project_id || ""}
                            onChange={(e) => update("project_id", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Permitted Projects</option>
                            {(options.projects || []).map((p) => (
                                <option key={p.id} value={p.id}>{p.code ? `${p.code} — ${p.name}` : p.name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {canFilter("status") && statusOptions.length > 0 && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Status</label>
                        <select
                            value={filters.status || ""}
                            onChange={(e) => update("status", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Statuses</option>
                            {statusOptions.map((st) => (
                                <option key={st} value={st}>{st.replace(/_/g, " ")}</option>
                            ))}
                        </select>
                    </div>
                )}

                {canFilter("label_id") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Label</label>
                        <select
                            value={filters.label_id || ""}
                            onChange={(e) => update("label_id", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Labels</option>
                            {(options.labels || []).map((l) => (
                                <option key={l.id} value={l.id}>{l.name}</option>
                            ))}
                        </select>
                    </div>
                )}

                {canFilter("priority") && (
                    <div>
                        <label className="block text-[10px] font-semibold text-[#5B6573] mb-1">Priority</label>
                        <select
                            value={filters.priority || ""}
                            onChange={(e) => update("priority", e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg bg-white text-[#17212F]"
                        >
                            <option value="">All Priorities</option>
                            {(options.priorities || []).map((pr) => (
                                <option key={pr} value={pr} className="capitalize">{pr}</option>
                            ))}
                        </select>
                    </div>
                )}
            </div>
        </div>
    );
}
