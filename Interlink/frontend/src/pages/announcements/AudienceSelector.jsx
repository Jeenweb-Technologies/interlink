import React, { useState, useMemo } from "react";

export default function AudienceSelector({
    targetType = "company",
    onChangeType,
    targetIds = [],
    onChangeIds,
    departments = [],
    teams = [],
    users = []
}) {
    const [searchTerm, setSearchTerm] = useState("");

    // Ensure targetIds is an array of numbers
    const selectedIds = useMemo(() => {
        if (!Array.isArray(targetIds)) return [];
        return targetIds.map(Number);
    }, [targetIds]);

    const handleToggleId = (id) => {
        const numId = Number(id);
        if (selectedIds.includes(numId)) {
            onChangeIds(selectedIds.filter((item) => item !== numId));
        } else {
            onChangeIds([...selectedIds, numId]);
        }
    };

    const handleSelectAll = (allIds) => {
        onChangeIds(allIds.map(Number));
    };

    const handleClearAll = () => {
        onChangeIds([]);
    };

    // Filtered lists
    const filteredDepts = useMemo(() => {
        if (!searchTerm) return departments;
        return departments.filter(d => (d.name || "").toLowerCase().includes(searchTerm.toLowerCase()));
    }, [departments, searchTerm]);

    const filteredTeams = useMemo(() => {
        if (!searchTerm) return teams;
        return teams.filter(t => (t.name || "").toLowerCase().includes(searchTerm.toLowerCase()));
    }, [teams, searchTerm]);

    const filteredUsers = useMemo(() => {
        if (!searchTerm) return users;
        const term = searchTerm.toLowerCase();
        return users.filter(u =>
            (u.name || "").toLowerCase().includes(term) ||
            (u.email || "").toLowerCase().includes(term) ||
            (u.department_name || "").toLowerCase().includes(term)
        );
    }, [users, searchTerm]);

    // Calculate approximate audience count
    const estimatedAudienceCount = useMemo(() => {
        if (targetType === "company") {
            return users.length || "All active members";
        }
        if (targetType === "department") {
            if (selectedIds.length === 0) return 0;
            // Sum user counts for selected departments
            const sum = departments
                .filter(d => selectedIds.includes(Number(d.id)))
                .reduce((acc, curr) => acc + (Number(curr.user_count) || 0), 0);
            return sum;
        }
        if (targetType === "team") {
            if (selectedIds.length === 0) return 0;
            const sum = teams
                .filter(t => selectedIds.includes(Number(t.id)))
                .reduce((acc, curr) => acc + (Number(curr.user_count) || 0), 0);
            return sum;
        }
        if (targetType === "users") {
            return selectedIds.length;
        }
        return 0;
    }, [targetType, selectedIds, departments, teams, users]);

    return (
        <div className="space-y-4">
            <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                    Target Audience <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            onChangeType("company");
                            onChangeIds([]);
                        }}
                        className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer ${
                            targetType === "company"
                                ? "bg-blue-50/80 border-[#0056cf] text-[#0056cf] shadow-sm font-semibold"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-building text-lg mb-1.5"></i>
                        <span className="text-xs font-medium">Entire Company</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            onChangeType("department");
                            onChangeIds([]);
                        }}
                        className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer ${
                            targetType === "department"
                                ? "bg-blue-50/80 border-[#0056cf] text-[#0056cf] shadow-sm font-semibold"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-sitemap text-lg mb-1.5"></i>
                        <span className="text-xs font-medium">Departments</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            onChangeType("team");
                            onChangeIds([]);
                        }}
                        className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer ${
                            targetType === "team"
                                ? "bg-blue-50/80 border-[#0056cf] text-[#0056cf] shadow-sm font-semibold"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-users text-lg mb-1.5"></i>
                        <span className="text-xs font-medium">Teams & Roles</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            onChangeType("users");
                            onChangeIds([]);
                        }}
                        className={`flex flex-col items-center justify-center p-3 rounded-xl border text-center transition-all cursor-pointer ${
                            targetType === "users"
                                ? "bg-blue-50/80 border-[#0056cf] text-[#0056cf] shadow-sm font-semibold"
                                : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-user-check text-lg mb-1.5"></i>
                        <span className="text-xs font-medium">Specific Users</span>
                    </button>
                </div>
            </div>

            {/* Audience estimate badge */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-600">
                <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>
                        Estimated audience:{" "}
                        <strong className="text-slate-800 font-semibold">
                            {typeof estimatedAudienceCount === "number" ? `${estimatedAudienceCount} members` : estimatedAudienceCount}
                        </strong>
                    </span>
                </div>
                {targetType !== "company" && selectedIds.length > 0 && (
                    <span className="text-slate-500">
                        {selectedIds.length} {targetType === "department" ? "department(s)" : targetType === "team" ? "team(s)" : "user(s)"} selected
                    </span>
                )}
            </div>

            {/* Department Selector */}
            {targetType === "department" && (
                <div className="border border-slate-200 rounded-xl p-3 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="relative flex-1">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                placeholder="Search departments..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                            />
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                            <button
                                type="button"
                                onClick={() => handleSelectAll(departments.map(d => d.id))}
                                className="px-2 py-1 text-[11px] font-medium text-[#0056cf] hover:bg-blue-50 rounded"
                            >
                                Select All
                            </button>
                            <button
                                type="button"
                                onClick={handleClearAll}
                                className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 rounded"
                            >
                                Clear
                            </button>
                        </div>
                    </div>

                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                        {filteredDepts.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-4">No departments found.</p>
                        ) : (
                            filteredDepts.map(d => {
                                const isChecked = selectedIds.includes(Number(d.id));
                                return (
                                    <label
                                        key={d.id}
                                        className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                            isChecked
                                                ? "bg-blue-50/60 border-blue-200 text-slate-800 font-medium"
                                                : "bg-white border-slate-100 text-slate-600 hover:bg-slate-50"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => handleToggleId(d.id)}
                                                className="w-3.5 h-3.5 text-[#0056cf] rounded border-slate-300 focus:ring-0"
                                            />
                                            <span>{d.name}</span>
                                        </div>
                                        <span className="text-[11px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                                            {d.user_count || 0} members
                                        </span>
                                    </label>
                                );
                            })
                        )}
                    </div>
                </div>
            )}

            {/* Teams Selector */}
            {targetType === "team" && (
                <div className="border border-slate-200 rounded-xl p-3 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="relative flex-1">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                placeholder="Search teams / roles..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                            />
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                            <button
                                type="button"
                                onClick={() => handleSelectAll(teams.map(t => t.id))}
                                className="px-2 py-1 text-[11px] font-medium text-[#0056cf] hover:bg-blue-50 rounded"
                            >
                                Select All
                            </button>
                            <button
                                type="button"
                                onClick={handleClearAll}
                                className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 rounded"
                            >
                                Clear
                            </button>
                        </div>
                    </div>

                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                        {filteredTeams.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-4">No teams or roles found.</p>
                        ) : (
                            filteredTeams.map(t => {
                                const isChecked = selectedIds.includes(Number(t.id));
                                return (
                                    <label
                                        key={t.id}
                                        className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                            isChecked
                                                ? "bg-blue-50/60 border-blue-200 text-slate-800 font-medium"
                                                : "bg-white border-slate-100 text-slate-600 hover:bg-slate-50"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => handleToggleId(t.id)}
                                                className="w-3.5 h-3.5 text-[#0056cf] rounded border-slate-300 focus:ring-0"
                                            />
                                            <span>{t.name}</span>
                                        </div>
                                        <span className="text-[11px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                                            {t.user_count || 0} members
                                        </span>
                                    </label>
                                );
                            })
                        )}
                    </div>
                </div>
            )}

            {/* Selected Specific Users Selector */}
            {targetType === "users" && (
                <div className="border border-slate-200 rounded-xl p-3 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <div className="relative flex-1">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                placeholder="Search by name, email, department..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                            />
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                            <button
                                type="button"
                                onClick={() => handleSelectAll(users.map(u => u.id))}
                                className="px-2 py-1 text-[11px] font-medium text-[#0056cf] hover:bg-blue-50 rounded"
                            >
                                Select All
                            </button>
                            <button
                                type="button"
                                onClick={handleClearAll}
                                className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 rounded"
                            >
                                Clear
                            </button>
                        </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {filteredUsers.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-4">No matching users found.</p>
                        ) : (
                            filteredUsers.map(u => {
                                const isChecked = selectedIds.includes(Number(u.id));
                                return (
                                    <label
                                        key={u.id}
                                        className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                            isChecked
                                                ? "bg-blue-50/60 border-blue-200 text-slate-800"
                                                : "bg-white border-slate-100 text-slate-600 hover:bg-slate-50"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => handleToggleId(u.id)}
                                                className="w-3.5 h-3.5 text-[#0056cf] rounded border-slate-300 focus:ring-0 shrink-0"
                                            />
                                            <div className="w-6 h-6 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center font-bold text-[10px] shrink-0">
                                                {(u.name || "U").charAt(0).toUpperCase()}
                                            </div>
                                            <div className="truncate">
                                                <div className="font-medium text-slate-800 truncate">{u.name}</div>
                                                <div className="text-[11px] text-slate-400 truncate">{u.email}</div>
                                            </div>
                                        </div>
                                        {u.department_name && (
                                            <span className="text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full shrink-0 ml-2">
                                                {u.department_name}
                                            </span>
                                        )}
                                    </label>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
