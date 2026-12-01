import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RSVP_BADGE = {
    accepted: { label: "Accepted", cls: "bg-emerald-100 text-emerald-700" },
    tentative: { label: "Tentative", cls: "bg-amber-100 text-amber-700" },
    declined: { label: "Declined", cls: "bg-rose-100 text-rose-700" }
};

/**
 * ParticipantMultiSelect
 * Searchable multi-select dropdown for calendar event participants (internal users + optional external email invites).
 */
export default function ParticipantMultiSelect({
    users = [],
    attendees = [],
    onChange = () => {},
    companies = [],
    departments = [],
    currentUserId = null,
    placeholder = "Search and add participants...",
    disabled = false,
    loadingUsers = false,
    allowExternalEmails = true
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCompany, setSelectedCompany] = useState("");
    const [selectedDepartment, setSelectedDepartment] = useState("");
    const [popoverStyle, setPopoverStyle] = useState(null);

    const containerRef = useRef(null);
    const triggerRef = useRef(null);
    const dropdownRef = useRef(null);
    const searchInputRef = useRef(null);

    const updatePopoverPosition = useCallback(() => {
        if (!triggerRef.current) return;
        const rect = triggerRef.current.getBoundingClientRect();
        const estimatedHeight = 360;
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

        const maxHeight = Math.max(
            200,
            Math.min(380, (openUpward ? spaceAbove : spaceBelow) - 16)
        );

        setPopoverStyle({
            position: "fixed",
            left: Math.max(8, rect.left),
            width: Math.min(rect.width, window.innerWidth - 16),
            top: openUpward ? undefined : rect.bottom + 6,
            bottom: openUpward ? window.innerHeight - rect.top + 6 : undefined,
            maxHeight,
            zIndex: 70
        });
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        updatePopoverPosition();

        const handleReposition = () => updatePopoverPosition();
        window.addEventListener("resize", handleReposition);
        window.addEventListener("scroll", handleReposition, true);

        const focusTimer = setTimeout(() => {
            searchInputRef.current?.focus();
        }, 40);

        return () => {
            clearTimeout(focusTimer);
            window.removeEventListener("resize", handleReposition);
            window.removeEventListener("scroll", handleReposition, true);
        };
    }, [isOpen, updatePopoverPosition, attendees.length]);

    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (e) => {
            const insideTrigger = containerRef.current?.contains(e.target);
            const insideDropdown = dropdownRef.current?.contains(e.target);
            if (!insideTrigger && !insideDropdown) {
                setIsOpen(false);
            }
        };

        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setIsOpen(false);
            }
        };

        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen]);

    const usersById = useMemo(() => {
        const map = new Map();
        users.forEach((u) => map.set(Number(u.id), u));
        return map;
    }, [users]);

    const selectedUserIdSet = useMemo(() => {
        return new Set(
            (attendees || [])
                .map((a) => (a.user_id ? Number(a.user_id) : null))
                .filter(Boolean)
        );
    }, [attendees]);

    const organizerUserIdSet = useMemo(() => {
        return new Set(
            (attendees || [])
                .filter((a) => a.is_organizer && a.user_id)
                .map((a) => Number(a.user_id))
        );
    }, [attendees]);

    const availableCompanies = useMemo(() => {
        if (companies && companies.length > 0) {
            return companies.map((c) => (typeof c === "string" ? c : c.name)).filter(Boolean);
        }
        const set = new Set();
        users.forEach((u) => {
            if (u.company_name) set.add(u.company_name);
        });
        return Array.from(set);
    }, [companies, users]);

    const availableDepartments = useMemo(() => {
        if (departments && departments.length > 0) {
            return departments
                .map((d) => (typeof d === "string" ? d : d.department_name || d.name))
                .filter(Boolean);
        }
        const set = new Set();
        users.forEach((u) => {
            if (u.department_name) set.add(u.department_name);
        });
        return Array.from(set);
    }, [departments, users]);

    const filteredUsers = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return users.filter((u) => {
            if (q) {
                const name = (u.name || "").toLowerCase();
                const username = (u.username || "").toLowerCase();
                const email = (u.email || "").toLowerCase();
                const dept = (u.department_name || "").toLowerCase();
                const comp = (u.company_name || "").toLowerCase();
                if (
                    !name.includes(q) &&
                    !username.includes(q) &&
                    !email.includes(q) &&
                    !dept.includes(q) &&
                    !comp.includes(q)
                ) {
                    return false;
                }
            }

            if (selectedCompany) {
                if ((u.company_name || "").toLowerCase() !== selectedCompany.toLowerCase()) {
                    return false;
                }
            }

            if (selectedDepartment) {
                if ((u.department_name || "").toLowerCase() !== selectedDepartment.toLowerCase()) {
                    return false;
                }
            }

            return true;
        });
    }, [users, searchQuery, selectedCompany, selectedDepartment]);

    const trimmedQuery = searchQuery.trim();
    const canInviteExternalEmail = useMemo(() => {
        if (!allowExternalEmails || !EMAIL_REGEX.test(trimmedQuery)) return false;
        const lower = trimmedQuery.toLowerCase();
        const matchesUser = users.some((u) => (u.email || "").toLowerCase() === lower);
        const alreadyGuest = (attendees || []).some(
            (a) => !a.user_id && (a.guest_email || "").toLowerCase() === lower
        );
        return !matchesUser && !alreadyGuest;
    }, [allowExternalEmails, trimmedQuery, users, attendees]);

    const handleToggleUser = (u) => {
        const uid = Number(u.id);
        if (organizerUserIdSet.has(uid)) return;

        if (selectedUserIdSet.has(uid)) {
            onChange((attendees || []).filter((a) => Number(a.user_id) !== uid));
        } else {
            onChange([
                ...(attendees || []),
                {
                    user_id: uid,
                    user_name: u.name,
                    user_email: u.email,
                    guest_name: u.name,
                    guest_email: u.email,
                    is_organizer: false,
                    rsvp_status: "needs_action"
                }
            ]);
        }
    };

    const handleAddExternalGuest = () => {
        if (!canInviteExternalEmail) return;
        const email = trimmedQuery;
        onChange([
            ...(attendees || []),
            {
                user_id: null,
                guest_email: email,
                guest_name: email,
                is_organizer: false,
                rsvp_status: "needs_action"
            }
        ]);
        setSearchQuery("");
    };

    const handleRemoveAttendee = (e, idx) => {
        e.stopPropagation();
        const target = attendees[idx];
        if (target?.is_organizer) return;
        onChange(attendees.filter((_, i) => i !== idx));
    };

    const handleClearOptional = () => {
        onChange((attendees || []).filter((a) => a.is_organizer));
    };

    const selectableFilteredUsers = useMemo(
        () => filteredUsers.filter((u) => !organizerUserIdSet.has(Number(u.id))),
        [filteredUsers, organizerUserIdSet]
    );

    const isAllFilteredSelected =
        selectableFilteredUsers.length > 0 &&
        selectableFilteredUsers.every((u) => selectedUserIdSet.has(Number(u.id)));

    const handleSelectAllFiltered = () => {
        const existingIds = new Set(selectedUserIdSet);
        const additions = selectableFilteredUsers
            .filter((u) => !existingIds.has(Number(u.id)))
            .map((u) => ({
                user_id: Number(u.id),
                user_name: u.name,
                user_email: u.email,
                guest_name: u.name,
                guest_email: u.email,
                is_organizer: false,
                rsvp_status: "needs_action"
            }));
        onChange([...(attendees || []), ...additions]);
    };

    const handleDeselectAllFiltered = () => {
        const filteredIds = new Set(selectableFilteredUsers.map((u) => Number(u.id)));
        onChange(
            (attendees || []).filter(
                (a) => a.is_organizer || !a.user_id || !filteredIds.has(Number(a.user_id))
            )
        );
    };

    const optionalCount = (attendees || []).filter((a) => !a.is_organizer).length;
    const hasActiveFilters = Boolean(searchQuery.trim() || selectedCompany || selectedDepartment);

    const handleResetFilters = () => {
        setSearchQuery("");
        setSelectedCompany("");
        setSelectedDepartment("");
    };

    const getAttendeeDisplay = (att) => {
        const matched = att.user_id ? usersById.get(Number(att.user_id)) : null;
        return (
            att.user_name ||
            matched?.name ||
            att.guest_name ||
            att.user_email ||
            att.guest_email ||
            (att.user_id ? `User #${att.user_id}` : "Guest")
        );
    };

    return (
        <div className="relative w-full space-y-1.5" ref={containerRef}>
            {/* Top helper row */}
            {!disabled && optionalCount > 0 && (
                <div className="flex items-center justify-end">
                    <button
                        type="button"
                        onClick={handleClearOptional}
                        className="text-[11px] text-slate-400 hover:text-rose-500 font-semibold cursor-pointer transition-colors"
                    >
                        Clear Participants ({optionalCount})
                    </button>
                </div>
            )}

            {/* Trigger & Selected Participant Chips */}
            <div
                ref={triggerRef}
                onClick={() => !disabled && setIsOpen((prev) => !prev)}
                className={`w-full min-h-[42px] px-3 py-1.5 rounded-xl text-left transition-all flex items-center justify-between gap-2 shadow-2xs ${
                    disabled
                        ? "bg-slate-100 border border-slate-200 cursor-default"
                        : `bg-white cursor-pointer border ${
                              isOpen
                                  ? "border-[#2878C7] ring-2 ring-blue-500/20 shadow-sm"
                                  : "border-slate-200 hover:border-slate-300"
                          }`
                }`}
            >
                {(attendees || []).length === 0 ? (
                    <span className="text-xs text-slate-400 select-none">{placeholder}</span>
                ) : (
                    <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0 py-0.5">
                        {attendees.map((att, idx) => {
                            const display = getAttendeeDisplay(att);
                            const isOrg = Boolean(att.is_organizer);
                            const isExternal = !att.user_id;
                            const rsvpInfo = !isOrg ? RSVP_BADGE[att.rsvp_status] : null;

                            return (
                                <span
                                    key={att.user_id ? `u-${att.user_id}` : `g-${att.guest_email || idx}`}
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-xs font-semibold border shadow-2xs ${
                                        isOrg
                                            ? "bg-slate-100 border-slate-200 text-slate-700"
                                            : isExternal
                                            ? "bg-violet-50 border-violet-200/80 text-violet-800"
                                            : "bg-blue-50 border-blue-200/80 text-blue-800"
                                    }`}
                                >
                                    <span
                                        className={`w-4 h-4 rounded-full text-white flex items-center justify-center text-[9px] font-bold shrink-0 ${
                                            isOrg
                                                ? "bg-slate-600"
                                                : isExternal
                                                ? "bg-violet-600"
                                                : "bg-[#17365D]"
                                        }`}
                                    >
                                        {isExternal ? (
                                            <i className="fa-regular fa-envelope text-[8px]"></i>
                                        ) : (
                                            display[0].toUpperCase()
                                        )}
                                    </span>
                                    <span className="truncate max-w-[140px]">{display}</span>
                                    {isOrg && (
                                        <span className="text-[9px] px-1 bg-blue-100 text-blue-700 font-bold rounded-xs">
                                            Host
                                        </span>
                                    )}
                                    {rsvpInfo && (
                                        <span className={`text-[9px] px-1 rounded-xs font-bold ${rsvpInfo.cls}`}>
                                            {rsvpInfo.label}
                                        </span>
                                    )}
                                    {!disabled && !isOrg && (
                                        <button
                                            type="button"
                                            onClick={(e) => handleRemoveAttendee(e, idx)}
                                            className="text-slate-400 hover:text-rose-600 hover:bg-white/70 rounded p-0.5 transition-colors cursor-pointer"
                                            title={`Remove ${display}`}
                                        >
                                            <i className="fa-solid fa-xmark text-[10px]"></i>
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </div>
                )}

                {!disabled && (
                    <div className="flex items-center gap-1.5 text-slate-400 shrink-0">
                        <span className="text-[11px] font-semibold text-slate-400">
                            {attendees.length > 0 ? `${attendees.length}` : ""}
                        </span>
                        <i
                            className={`fa-solid fa-chevron-down text-xs transition-transform duration-150 ${
                                isOpen ? "rotate-180 text-blue-600" : ""
                            }`}
                        ></i>
                    </div>
                )}
            </div>

            {/* Dropdown Popover (Portal to avoid modal overflow clipping) */}
            {isOpen &&
                popoverStyle &&
                createPortal(
                    <div
                        ref={dropdownRef}
                        style={popoverStyle}
                        className="bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in duration-150"
                    >
                        {/* Search & Filters */}
                        <div className="p-3 bg-slate-50 border-b border-slate-200/80 space-y-2 shrink-0">
                            <div className="relative">
                                <i className="fa-solid fa-magnifying-glass text-xs text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    placeholder="Search participants by name, email, or department..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && canInviteExternalEmail) {
                                            e.preventDefault();
                                            handleAddExternalGuest();
                                        }
                                    }}
                                    className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 shadow-2xs"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery("")}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                                    >
                                        <i className="fa-solid fa-xmark text-xs"></i>
                                    </button>
                                )}
                            </div>

                            {(availableCompanies.length > 1 || availableDepartments.length > 0) && (
                                <div className="grid grid-cols-2 gap-2">
                                    {availableCompanies.length > 1 && (
                                        <select
                                            value={selectedCompany}
                                            onChange={(e) => setSelectedCompany(e.target.value)}
                                            className="w-full text-[11px] font-medium px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer truncate"
                                        >
                                            <option value="">All Companies</option>
                                            {availableCompanies.map((c, idx) => (
                                                <option key={idx} value={c}>
                                                    {c}
                                                </option>
                                            ))}
                                        </select>
                                    )}

                                    {availableDepartments.length > 0 && (
                                        <select
                                            value={selectedDepartment}
                                            onChange={(e) => setSelectedDepartment(e.target.value)}
                                            className={`w-full text-[11px] font-medium px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer truncate ${
                                                availableCompanies.length <= 1 ? "col-span-2" : ""
                                            }`}
                                        >
                                            <option value="">All Departments</option>
                                            {availableDepartments.map((d, idx) => (
                                                <option key={idx} value={d}>
                                                    {d}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            )}

                            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                                <div className="flex items-center gap-1.5">
                                    <span>
                                        {filteredUsers.length} participant{filteredUsers.length === 1 ? "" : "s"}
                                    </span>
                                    {hasActiveFilters && (
                                        <button
                                            type="button"
                                            onClick={handleResetFilters}
                                            className="text-blue-600 hover:underline font-semibold cursor-pointer ml-1"
                                        >
                                            Reset
                                        </button>
                                    )}
                                </div>

                                {selectableFilteredUsers.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={
                                            isAllFilteredSelected
                                                ? handleDeselectAllFiltered
                                                : handleSelectAllFiltered
                                        }
                                        className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                                    >
                                        {isAllFilteredSelected ? "Deselect Filtered" : "Select All Filtered"}
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* External Email Invite Option */}
                        {canInviteExternalEmail && (
                            <button
                                type="button"
                                onClick={handleAddExternalGuest}
                                className="w-full px-3 py-2 bg-violet-50 hover:bg-violet-100 border-b border-violet-200/80 text-left flex items-center justify-between text-xs text-violet-900 font-semibold cursor-pointer transition-colors shrink-0"
                            >
                                <span className="flex items-center gap-2 truncate">
                                    <i className="fa-solid fa-user-plus text-violet-600"></i>
                                    <span className="truncate">Invite external email: {trimmedQuery}</span>
                                </span>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-violet-600 shrink-0 ml-2">
                                    Add Guest
                                </span>
                            </button>
                        )}

                        {/* Users List */}
                        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-1">
                            {loadingUsers ? (
                                <div className="py-6 text-center text-xs text-slate-400">
                                    <i className="fa-solid fa-circle-notch fa-spin text-blue-500 mr-1.5"></i>
                                    Loading team directory...
                                </div>
                            ) : filteredUsers.length === 0 ? (
                                <div className="py-6 text-center text-xs text-slate-400">
                                    <i className="fa-solid fa-user-xmark text-lg text-slate-300 block mb-1.5"></i>
                                    {canInviteExternalEmail
                                        ? "No matching team member. Click above to invite as external guest."
                                        : "No participants found matching your search."}
                                </div>
                            ) : (
                                filteredUsers.map((u) => {
                                    const uid = Number(u.id);
                                    const isOrg =
                                        organizerUserIdSet.has(uid) ||
                                        (currentUserId && uid === Number(currentUserId) && organizerUserIdSet.has(uid));
                                    const isSelected = selectedUserIdSet.has(uid) || isOrg;

                                    return (
                                        <div
                                            key={u.id}
                                            onClick={() => handleToggleUser(u)}
                                            className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors ${
                                                isOrg
                                                    ? "bg-slate-50 text-slate-500 cursor-not-allowed"
                                                    : isSelected
                                                    ? "bg-blue-50/80 text-blue-950 font-medium cursor-pointer"
                                                    : "hover:bg-slate-50 text-slate-700 cursor-pointer"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div
                                                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                                                        isSelected
                                                            ? isOrg
                                                                ? "bg-slate-400 border-slate-400 text-white"
                                                                : "bg-[#17365D] border-[#17365D] text-white"
                                                            : "border-slate-300 bg-white"
                                                    }`}
                                                >
                                                    {isSelected && <i className="fa-solid fa-check text-[9px]"></i>}
                                                </div>

                                                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#17365D] to-[#2878C7] text-white flex items-center justify-center font-bold text-[11px] shrink-0 shadow-2xs">
                                                    {(u.name || "U")[0].toUpperCase()}
                                                </div>

                                                <div className="flex flex-col min-w-0">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="font-bold text-slate-800 truncate">
                                                            {u.name}
                                                        </span>
                                                        {u.role && (
                                                            <span className="text-[10px] text-slate-400 capitalize">
                                                                ({u.role})
                                                            </span>
                                                        )}
                                                    </div>
                                                    {u.email && (
                                                        <span className="text-[10px] text-slate-400 truncate">
                                                            {u.email}
                                                        </span>
                                                    )}
                                                    {(u.company_name || u.department_name) && (
                                                        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5 flex-wrap">
                                                            {u.company_name && (
                                                                <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200/80">
                                                                    <i className="fa-solid fa-building text-[8px] mr-1 text-slate-400"></i>
                                                                    {u.company_name}
                                                                </span>
                                                            )}
                                                            {u.department_name && (
                                                                <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200/60">
                                                                    <i className="fa-solid fa-sitemap text-[8px] mr-1 text-blue-400"></i>
                                                                    {u.department_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            {isOrg ? (
                                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider shrink-0 ml-2">
                                                    Host
                                                </span>
                                            ) : (
                                                isSelected && (
                                                    <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider shrink-0 ml-2">
                                                        Added
                                                    </span>
                                                )
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Footer */}
                        <div className="p-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs shrink-0">
                            <span className="text-[11px] text-slate-500">
                                {attendees.length} participant{attendees.length === 1 ? "" : "s"} selected
                            </span>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="px-3 py-1 bg-[#17365D] hover:bg-[#102642] text-white text-[11px] font-bold rounded-lg shadow-2xs cursor-pointer transition-colors"
                            >
                                Done
                            </button>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
}
