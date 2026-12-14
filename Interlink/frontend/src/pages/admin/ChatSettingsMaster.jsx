import React, { useState, useEffect, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import DataTable from "../../components/DataTable";
import {
    getChatSettings,
    updateChatSettings,
    getChatUserTypePermissions,
    saveChatUserTypePermission,
    getAllUserChatPermissions,
    saveUserChatPermission,
    getChatReports,
    moderateChatReport
} from "../../api/chatApi";
import { getDepartments } from "../../api/departmentApi";

export default function ChatSettingsMaster() {
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const activeCompanyId = localStorage.getItem("active_company_id") || user.company_id || "1";
    const activeCompanyName = user.companies?.find(c => String(c.id) === String(activeCompanyId))?.name || "Active Workspace";

    // Branded Toggle Switch Helper
    const ToggleSwitch = ({ checked, onChange, disabled = false, ariaLabel = "toggle" }) => (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={() => !disabled && onChange(!checked)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0056cf] focus:ring-offset-2 ${
                checked ? "bg-[#0056cf]" : "bg-slate-200 hover:bg-slate-300"
            } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        >
            <span
                aria-hidden="true"
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    checked ? "translate-x-5" : "translate-x-0"
                }`}
            />
        </button>
    );

    const [loading, setLoading] = useState(true);
    const [savingSettings, setSavingSettings] = useState(false);
    const [activeTab, setActiveTab] = useState("policies");

    // Tab 1: Global Governance Policies
    const [settings, setSettings] = useState({
        allow_direct_messaging: true,
        allow_group_creation: "ALL",
        allow_broadcast_creation: "ADMIN_ONLY",
        allow_file_sharing: true,
        allow_file_downloads: true,
        max_file_size_mb: 25,
        cross_department_chat: true,
        read_receipts_enabled: true,
        typing_indicators_enabled: true,
        presence_enabled: true,
        chat_watermark_enabled: true,
        default_historic_access: "VISIBLE",
        message_retention_days: 0,
        legal_hold_enabled: false,
        allow_chat_export: false,
        allow_message_editing: true,
        allow_message_deletion: true
    });

    // Tab 2: User Type Permissions
    const [userTypePerms, setUserTypePerms] = useState([]);
    const [savingPermId, setSavingPermId] = useState(null);

    // Tab 3: User Department Communication Scope
    const [userScopes, setUserScopes] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [editModalUser, setEditModalUser] = useState(null);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [savingScope, setSavingScope] = useState(false);

    // Tab 4: Moderation & Reported Messages
    const [reports, setReports] = useState([]);
    const [reportStatusFilter, setReportStatusFilter] = useState("ALL");
    const [moderatingReportId, setModeratingReportId] = useState(null);

    // Edit Modal Scope Form State
    const [scopeFormData, setScopeFormData] = useState({
        chat_scope: "DEPARTMENT_ONLY",
        allowed_department_ids: [],
        can_direct_chat: true,
        can_create_group: true,
        can_create_broadcast: false,
        can_send_files: true,
        can_download_files: true
    });

    const loadReports = useCallback(async (status = reportStatusFilter) => {
        try {
            const res = await getChatReports(status);
            if (res.data?.success && Array.isArray(res.data.reports)) {
                setReports(res.data.reports);
            }
        } catch (err) {
            console.error("Error loading chat reports:", err);
        }
    }, [reportStatusFilter]);

    // Load initial master data
    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            const [settingsRes, permsRes, userScopesRes, deptRes, reportsRes] = await Promise.all([
                getChatSettings().catch(err => { console.error("Error loading chat settings:", err); return null; }),
                getChatUserTypePermissions().catch(err => { console.error("Error loading chat perms:", err); return null; }),
                getAllUserChatPermissions().catch(err => { console.error("Error loading user scopes:", err); return null; }),
                getDepartments(false, activeCompanyId).catch(err => { console.error("Error loading depts:", err); return null; }),
                getChatReports("ALL").catch(err => { console.error("Error loading reports:", err); return null; })
            ]);

            if (settingsRes?.data?.success && settingsRes.data.settings) {
                const s = settingsRes.data.settings;
                setSettings({
                    ...s,
                    allow_direct_messaging: Boolean(s.allow_direct_messaging),
                    allow_file_sharing: Boolean(s.allow_file_sharing),
                    allow_file_downloads: s.allow_file_downloads !== false && s.allow_file_downloads !== 0,
                    cross_department_chat: Boolean(s.cross_department_chat),
                    read_receipts_enabled: Boolean(s.read_receipts_enabled),
                    typing_indicators_enabled: Boolean(s.typing_indicators_enabled),
                    presence_enabled: s.presence_enabled !== false && s.presence_enabled !== 0,
                    chat_watermark_enabled: s.chat_watermark_enabled !== false && s.chat_watermark_enabled !== 0,
                    default_historic_access: s.default_historic_access || "VISIBLE",
                    message_retention_days: Number(s.message_retention_days || 0),
                    legal_hold_enabled: Boolean(s.legal_hold_enabled),
                    allow_chat_export: Boolean(s.allow_chat_export),
                    allow_message_editing: s.allow_message_editing !== false && s.allow_message_editing !== 0,
                    allow_message_deletion: s.allow_message_deletion !== false && s.allow_message_deletion !== 0
                });
            }

            if (permsRes?.data?.success && Array.isArray(permsRes.data.permissions)) {
                setUserTypePerms(permsRes.data.permissions);
            }

            if (userScopesRes?.data?.success && Array.isArray(userScopesRes.data.users)) {
                setUserScopes(userScopesRes.data.users);
            }

            if (deptRes?.data?.success && Array.isArray(deptRes.data.departments)) {
                setDepartments(deptRes.data.departments);
            }

            if (reportsRes?.data?.success && Array.isArray(reportsRes.data.reports)) {
                setReports(reportsRes.data.reports);
            }
        } catch (error) {
            console.error("Failed to load chat governance data:", error);
            toast.error("Failed to load chat settings");
        } finally {
            setLoading(false);
        }
    }, [activeCompanyId]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const handleSaveSettings = async (e) => {
        if (e) e.preventDefault();
        setSavingSettings(true);
        try {
            const res = await updateChatSettings(settings);
            if (res.data?.success) {
                toast.success("Chat policies updated successfully");
            } else {
                toast.error(res.data?.message || "Failed to update chat settings");
            }
        } catch (err) {
            console.error("Save chat settings error:", err);
            toast.error(err.response?.data?.message || "Failed to save chat settings");
        } finally {
            setSavingSettings(false);
        }
    };

    const handleTogglePerm = (userTypeId, field) => {
        setUserTypePerms(prev => prev.map(p => {
            if (p.user_type_id === userTypeId) {
                return { ...p, [field]: !p[field] };
            }
            return p;
        }));
    };

    const handleSaveUserTypePerm = async (perm) => {
        setSavingPermId(perm.user_type_id);
        try {
            const res = await saveChatUserTypePermission(perm.user_type_id, {
                can_direct_chat: perm.can_direct_chat,
                can_create_group: perm.can_create_group,
                can_create_broadcast: perm.can_create_broadcast,
                can_send_files: perm.can_send_files,
                can_download_files: perm.can_download_files !== false
            });
            if (res.data?.success) {
                toast.success(`Permissions updated for ${perm.type_name}`);
            }
        } catch (err) {
            toast.error("Failed to save role permission");
        } finally {
            setSavingPermId(null);
        }
    };

    const handleOpenEditUserScope = (u) => {
        setEditModalUser(u);
        setScopeFormData({
            chat_scope: u.chat_scope || "DEPARTMENT_ONLY",
            allowed_department_ids: Array.isArray(u.allowed_department_ids) ? [...u.allowed_department_ids] : [],
            can_direct_chat: u.can_direct_chat !== false,
            can_create_group: u.can_create_group !== false,
            can_create_broadcast: Boolean(u.can_create_broadcast),
            can_send_files: u.can_send_files !== false,
            can_download_files: u.can_download_files !== false
        });
        setIsEditModalOpen(true);
    };

    const handleToggleAllowedDepartment = (deptId) => {
        setScopeFormData(prev => {
            const current = prev.allowed_department_ids || [];
            const exists = current.includes(deptId);
            return {
                ...prev,
                allowed_department_ids: exists
                    ? current.filter(id => id !== deptId)
                    : [...current, deptId]
            };
        });
    };

    const handleSaveUserScopeSubmit = async (e) => {
        e.preventDefault();
        if (!editModalUser) return;
        setSavingScope(true);
        try {
            const payload = {
                chat_scope: scopeFormData.chat_scope,
                allowed_department_ids: scopeFormData.chat_scope === "MULTI_DEPARTMENT"
                    ? scopeFormData.allowed_department_ids
                    : null,
                can_direct_chat: scopeFormData.can_direct_chat,
                can_create_group: scopeFormData.can_create_group,
                can_create_broadcast: scopeFormData.can_create_broadcast,
                can_send_files: scopeFormData.can_send_files,
                can_download_files: scopeFormData.can_download_files
            };

            const res = await saveUserChatPermission(editModalUser.user_id, payload);
            if (res.data?.success) {
                toast.success(`Chat scope updated for ${editModalUser.name}`);
                setIsEditModalOpen(false);
                const refreshed = await getAllUserChatPermissions();
                if (refreshed.data?.success && Array.isArray(refreshed.data.users)) {
                    setUserScopes(refreshed.data.users);
                }
            } else {
                toast.error(res.data?.message || "Failed to update user scope");
            }
        } catch (err) {
            console.error("Save user scope error:", err);
            toast.error(err.response?.data?.message || "Failed to save user chat permission");
        } finally {
            setSavingScope(false);
        }
    };

    const handleModerateReport = async (reportId, action) => {
        if (action === "DELETED" && !window.confirm("Delete the reported message and resolve this report?")) return;
        setModeratingReportId(reportId);
        try {
            const res = await moderateChatReport(reportId, action);
            if (res.data?.success) {
                toast.success(`Report marked as ${action}`);
                await loadReports(reportStatusFilter);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to moderate report");
        } finally {
            setModeratingReportId(null);
        }
    };

    const departmentMap = useMemo(() => {
        const map = {};
        departments.forEach(d => {
            map[d.id] = d.department_name;
        });
        return map;
    }, [departments]);

    const pendingReportsCount = useMemo(() => {
        return reports.filter(r => r.status === "PENDING").length;
    }, [reports]);

    const filteredReports = useMemo(() => {
        if (reportStatusFilter === "ALL") return reports;
        return reports.filter(r => r.status === reportStatusFilter);
    }, [reports, reportStatusFilter]);

    // Columns for User Type Permissions Table
    const permColumns = useMemo(() => [
        {
            key: "type_name",
            label: "User Role",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#f0f7ff] border border-[#bcdbff] text-[#0056cf] flex items-center justify-center font-bold text-xs shrink-0">
                        <i className="fa-solid fa-user-shield"></i>
                    </div>
                    <div>
                        <span className="font-bold text-slate-800 text-sm block">{row.type_name}</span>
                        <span className="text-[11px] text-slate-400">ID #{row.user_type_id}</span>
                    </div>
                </div>
            )
        },
        {
            key: "can_direct_chat",
            label: "1-on-1 Direct Chat",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <ToggleSwitch
                        checked={row.can_direct_chat}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_direct_chat")}
                        ariaLabel={`Direct chat for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_direct_chat ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_direct_chat ? "Allowed" : "Disabled"}
                    </span>
                </div>
            )
        },
        {
            key: "can_create_group",
            label: "Create Groups",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <ToggleSwitch
                        checked={row.can_create_group}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_create_group")}
                        ariaLabel={`Create groups for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_create_group ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_create_group ? "Allowed" : "Disabled"}
                    </span>
                </div>
            )
        },
        {
            key: "can_create_broadcast",
            label: "Create Broadcasts",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <ToggleSwitch
                        checked={row.can_create_broadcast}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_create_broadcast")}
                        ariaLabel={`Create broadcasts for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_create_broadcast ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_create_broadcast ? "Allowed" : "Disabled"}
                    </span>
                </div>
            )
        },
        {
            key: "can_send_files",
            label: "Attach Files",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <ToggleSwitch
                        checked={row.can_send_files}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_send_files")}
                        ariaLabel={`Attach files for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_send_files ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_send_files ? "Allowed" : "Disabled"}
                    </span>
                </div>
            )
        },
        {
            key: "can_download_files",
            label: "Download Files",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <ToggleSwitch
                        checked={row.can_download_files !== false}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_download_files")}
                        ariaLabel={`Download files for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_download_files !== false ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_download_files !== false ? "Allowed" : "Disabled"}
                    </span>
                </div>
            )
        },
        {
            key: "actions",
            label: "Actions",
            render: (row) => (
                <button
                    onClick={() => handleSaveUserTypePerm(row)}
                    disabled={savingPermId === row.user_type_id}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    style={{
                        background: "linear-gradient(135deg,#0056cf,#0040a1)",
                        boxShadow: "0 2px 6px rgba(0, 86, 207,0.28)"
                    }}
                >
                    {savingPermId === row.user_type_id ? (
                        <i className="fa-solid fa-spinner fa-spin"></i>
                    ) : (
                        <i className="fa-solid fa-check"></i>
                    )}
                    <span>Save</span>
                </button>
            )
        }
    ], [savingPermId]);

    // Columns for User Chat Scope & Department Cross-Communication Table
    const userScopeColumns = useMemo(() => [
        {
            key: "name",
            label: "User / Employee",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[#f0f7ff] text-[#0056cf] border border-[#bcdbff] flex items-center justify-center font-bold text-xs shrink-0">
                        {row.name ? row.name.charAt(0).toUpperCase() : "U"}
                    </div>
                    <div>
                        <span className="font-bold text-slate-800 text-sm block leading-snug">{row.name}</span>
                        <span className="text-[11px] text-slate-400">@{row.username || "user"}</span>
                    </div>
                </div>
            )
        },
        {
            key: "department_name",
            label: "Assigned Department",
            render: (row) => (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-medium">
                    <i className="fa-solid fa-building text-slate-400 text-[10px]"></i>
                    {row.department_name || <span className="text-slate-400 italic">None (Unassigned)</span>}
                </span>
            )
        },
        {
            key: "chat_scope",
            label: "Communication Scope",
            render: (row) => {
                const scope = row.chat_scope || "DEPARTMENT_ONLY";
                const isRoleAdmin = ["admin", "super admin", "super_admin", "developer"].includes(String(row.role || "").toLowerCase());
                if (scope === "COMPANY_WIDE") {
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <i className="fa-solid fa-globe text-[10px]"></i>
                            {isRoleAdmin ? "Company-Wide (Admin)" : "Company-Wide"}
                        </span>
                    );
                }
                if (scope === "MULTI_DEPARTMENT") {
                    const count = Array.isArray(row.allowed_department_ids) ? row.allowed_department_ids.length : 0;
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#f0f7ff] text-[#0056cf] border border-[#bcdbff]">
                            <i className="fa-solid fa-network-wired text-[10px]"></i>
                            Multi-Department ({count + (row.department_id ? 1 : 0)})
                        </span>
                    );
                }
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        <i className="fa-solid fa-lock text-[10px] text-slate-400"></i>
                        Department Only
                    </span>
                );
            }
        },
        {
            key: "allowed_departments",
            label: "Accessible Cross-Departments",
            render: (row) => {
                const scope = row.chat_scope || "DEPARTMENT_ONLY";
                if (scope === "COMPANY_WIDE") {
                    return <span className="text-xs text-emerald-600 font-medium">All Departments (Entire Company)</span>;
                }
                if (scope === "DEPARTMENT_ONLY") {
                    if (!row.department_id) {
                        return <span className="text-xs text-amber-600 font-medium">Blocked (No department assigned)</span>;
                    }
                    return <span className="text-xs text-slate-400">Restricted to {row.department_name || "own department"}</span>;
                }
                const ids = Array.isArray(row.allowed_department_ids) ? row.allowed_department_ids : [];
                if (ids.length === 0) {
                    return <span className="text-xs text-slate-400 italic">Own department only</span>;
                }
                return (
                    <div className="flex flex-wrap gap-1">
                        {ids.map(id => (
                            <span key={id} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium border border-slate-200">
                                {departmentMap[id] || `Dept #${id}`}
                            </span>
                        ))}
                    </div>
                );
            }
        },
        {
            key: "actions",
            label: "Actions",
            render: (row) => (
                <button
                    onClick={() => handleOpenEditUserScope(row)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0056cf] bg-[#f0f7ff] border border-[#bcdbff] hover:bg-blue-100/70 transition-colors cursor-pointer"
                >
                    <i className="fa-solid fa-sliders"></i>
                    <span>Configure Scope</span>
                </button>
            )
        }
    ], [departmentMap]);

    // Columns for Moderation Reports Table
    const reportColumns = useMemo(() => [
        {
            key: "created_at",
            label: "Reported At",
            render: (row) => (
                <span className="text-xs text-slate-600 font-medium">
                    {new Date(row.created_at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
                </span>
            )
        },
        {
            key: "channel_title",
            label: "Channel",
            render: (row) => (
                <span className="text-xs font-bold text-slate-800">
                    {row.channel_title || (row.channel_type === "DIRECT" ? "Direct Chat" : `Conv #${row.conversation_id}`)}
                </span>
            )
        },
        {
            key: "author_name",
            label: "Message Author",
            render: (row) => (
                <div>
                    <span className="text-xs font-bold text-slate-800 block">{row.author_name}</span>
                    <span className="text-[10px] text-slate-400">@{row.author_username}</span>
                </div>
            )
        },
        {
            key: "message_text",
            label: "Reported Content",
            render: (row) => (
                <div className="max-w-xs text-xs text-slate-700">
                    {row.message_is_deleted ? (
                        <span className="italic text-slate-400">Message deleted</span>
                    ) : (
                        <p className="line-clamp-2">{row.message_text || (row.file_name ? `📎 ${row.file_name}` : "—")}</p>
                    )}
                </div>
            )
        },
        {
            key: "reason",
            label: "Reason / Reporter",
            render: (row) => (
                <div className="max-w-xs">
                    <span className="text-xs font-semibold text-rose-700 block">{row.reason}</span>
                    <span className="text-[10px] text-slate-400">By {row.reporter_name}</span>
                </div>
            )
        },
        {
            key: "status",
            label: "Status",
            render: (row) => {
                const map = {
                    PENDING: "bg-amber-50 text-amber-700 border-amber-200",
                    REVIEWED: "bg-blue-50 text-[#0056cf] border-blue-200",
                    DISMISSED: "bg-slate-100 text-slate-600 border-slate-200",
                    DELETED: "bg-rose-50 text-rose-700 border-rose-200"
                };
                return (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${map[row.status] || map.PENDING}`}>
                        {row.status}
                    </span>
                );
            }
        },
        {
            key: "actions",
            label: "Moderation",
            sortable: false,
            render: (row) => (
                <div className="flex items-center gap-1.5">
                    {row.status === "PENDING" ? (
                        <>
                            <button
                                onClick={() => handleModerateReport(row.id, "DISMISSED")}
                                disabled={moderatingReportId === row.id}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 cursor-pointer"
                            >
                                Dismiss
                            </button>
                            <button
                                onClick={() => handleModerateReport(row.id, "DELETED")}
                                disabled={moderatingReportId === row.id}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer"
                            >
                                Delete Msg
                            </button>
                        </>
                    ) : (
                        <span className="text-[11px] text-slate-400">
                            {row.moderator_name ? `By ${row.moderator_name}` : "Resolved"}
                        </span>
                    )}
                </div>
            )
        }
    ], [moderatingReportId]);

    return (
        <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6 bg-[#F6F8FB] min-h-full">
            {/* Page Toolbar */}
            <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-50 border border-cyan-100 text-cyan-600 flex items-center justify-center text-base shadow-2xs shrink-0">
                    <i className="fa-solid fa-sliders"></i>
                </div>
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                        Chat Settings Master
                    </h1>
                    <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                        Configure corporate messaging policies, department communication scopes, and moderation for {activeCompanyName}.
                    </p>
                </div>
            </div>

            {/* Standard Nav Tabs matching AdminDashboard & User Type Master */}
            <div className="border-b border-slate-200">
                <nav className="-mb-px flex space-x-8 overflow-x-auto">
                    <button
                        type="button"
                        onClick={() => setActiveTab("policies")}
                        className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "policies"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-sliders text-xs"></i>
                        <span>Global Policies</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab("user_types")}
                        className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "user_types"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-user-shield text-xs"></i>
                        <span>User Type Permissions</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab("user_scopes")}
                        className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "user_scopes"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-building-user text-xs"></i>
                        <span>User Department Permissions</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab("moderation")}
                        className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "moderation"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-shield-halved text-xs"></i>
                        <span>Moderation &amp; Reports</span>
                        {pendingReportsCount > 0 && (
                            <span className="bg-orange-100 text-orange-600 py-0.5 px-2 rounded-full text-xs font-bold">
                                {pendingReportsCount}
                            </span>
                        )}
                    </button>
                </nav>
            </div>

            {/* Tab 1: Global Governance Policies */}
            {activeTab === "policies" && (
                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Chat Settings Master — {activeCompanyName}</h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Configure corporate messaging, attachment security, diagonal watermarks, presence, retention, and legal hold policies.
                            </p>
                        </div>
                    </div>

                    <form onSubmit={handleSaveSettings} className="space-y-5">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Allow Direct Messaging */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">1-on-1 Direct Messaging</h3>
                                    <p className="text-xs text-slate-500">Allow employees to initiate private direct conversations.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.allow_direct_messaging}
                                    onChange={(val) => setSettings({ ...settings, allow_direct_messaging: val })}
                                    ariaLabel="Toggle 1-on-1 Direct Messaging"
                                />
                            </div>

                            {/* Allow File Sharing */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">File &amp; Document Attachments</h3>
                                    <p className="text-xs text-slate-500">Permit sharing documents, images, and audio files in chat.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.allow_file_sharing}
                                    onChange={(val) => setSettings({ ...settings, allow_file_sharing: val })}
                                    ariaLabel="Toggle File & Document Attachments"
                                />
                            </div>

                            {/* Allow File Downloads */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">File &amp; Document Downloads</h3>
                                    <p className="text-xs text-slate-500">Permit downloading raw attachments. When disabled, users get controlled in-app preview only.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.allow_file_downloads !== false}
                                    onChange={(val) => setSettings({ ...settings, allow_file_downloads: val })}
                                    ariaLabel="Toggle File & Document Downloads"
                                />
                            </div>

                            {/* Dynamic Diagonal Chat & Preview Watermark */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                        <i className="fa-solid fa-shield-halved text-[#0056cf]"></i>
                                        <span>Anti-Leak Diagonal Watermark</span>
                                    </h3>
                                    <p className="text-xs text-slate-500">Display diagonal viewer, device ID &amp; timestamp watermark inside chat threads and previews.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.chat_watermark_enabled !== false}
                                    onChange={(val) => setSettings({ ...settings, chat_watermark_enabled: val })}
                                    ariaLabel="Toggle Anti-Leak Diagonal Watermark"
                                />
                            </div>

                            {/* Live Online Presence Indicators */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">Live Presence Indicators</h3>
                                    <p className="text-xs text-slate-500">Show online/offline status dots across chat threads and user picker.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.presence_enabled !== false}
                                    onChange={(val) => setSettings({ ...settings, presence_enabled: val })}
                                    ariaLabel="Toggle Live Presence Indicators"
                                />
                            </div>

                            {/* Read Receipts */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">Read Receipts &amp; Double Checks</h3>
                                    <p className="text-xs text-slate-500">Show read status checkmarks when recipients read sent messages.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.read_receipts_enabled}
                                    onChange={(val) => setSettings({ ...settings, read_receipts_enabled: val })}
                                    ariaLabel="Toggle Read Receipts"
                                />
                            </div>

                            {/* Typing Indicators */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">Typing Indicators</h3>
                                    <p className="text-xs text-slate-500">Show live &ldquo;typing...&rdquo; activity in active chats.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.typing_indicators_enabled}
                                    onChange={(val) => setSettings({ ...settings, typing_indicators_enabled: val })}
                                    ariaLabel="Toggle Typing Indicators"
                                />
                            </div>

                            {/* Group Creation Policy */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
                                <label className="block text-xs font-bold text-slate-800">Group Creation Policy</label>
                                <p className="text-xs text-slate-500">Who is authorized to create project and team group channels.</p>
                                <div className="pt-1">
                                    <select
                                        value={settings.allow_group_creation}
                                        onChange={(e) => setSettings({ ...settings, allow_group_creation: e.target.value })}
                                        className="w-full text-xs rounded-lg border border-slate-300 bg-white py-2 px-3 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#0056cf] focus:border-[#0056cf]"
                                    >
                                        <option value="ALL">All Active Employees</option>
                                        <option value="ADMIN_ONLY">Administrators Only</option>
                                        <option value="DISABLED">Completely Disabled</option>
                                    </select>
                                </div>
                            </div>

                            {/* Broadcast Creation Policy */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
                                <label className="block text-xs font-bold text-slate-800">Broadcast Channel Creation</label>
                                <p className="text-xs text-slate-500">Who is authorized to launch corporate-wide broadcast channels.</p>
                                <div className="pt-1">
                                    <select
                                        value={settings.allow_broadcast_creation}
                                        onChange={(e) => setSettings({ ...settings, allow_broadcast_creation: e.target.value })}
                                        className="w-full text-xs rounded-lg border border-slate-300 bg-white py-2 px-3 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#0056cf] focus:border-[#0056cf]"
                                    >
                                        <option value="ADMIN_ONLY">Administrators Only (Recommended)</option>
                                        <option value="ALL">All Active Employees</option>
                                        <option value="DISABLED">Completely Disabled</option>
                                    </select>
                                </div>
                            </div>

                            {/* Default Historic Access on Removal */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
                                <label className="block text-xs font-bold text-slate-800">Default Removed Member Historic Access</label>
                                <p className="text-xs text-slate-500">Controls whether users removed from a group can still read pre-removal messages.</p>
                                <div className="pt-1">
                                    <select
                                        value={settings.default_historic_access || "VISIBLE"}
                                        onChange={(e) => setSettings({ ...settings, default_historic_access: e.target.value })}
                                        className="w-full text-xs rounded-lg border border-slate-300 bg-white py-2 px-3 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#0056cf] focus:border-[#0056cf]"
                                    >
                                        <option value="VISIBLE">Keep Pre-Removal Messages Readable (Default)</option>
                                        <option value="HIDDEN">Revoke All Historic Access Immediately</option>
                                    </select>
                                </div>
                            </div>

                            {/* Max File Size */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
                                <label className="block text-xs font-bold text-slate-800">Maximum Attachment Size (MB)</label>
                                <p className="text-xs text-slate-500">Limit individual file upload size per message (1–100 MB).</p>
                                <div className="pt-1">
                                    <input
                                        type="number"
                                        min="1"
                                        max="100"
                                        value={settings.max_file_size_mb}
                                        onChange={(e) => setSettings({ ...settings, max_file_size_mb: parseInt(e.target.value, 10) || 10 })}
                                        className="w-full text-xs rounded-lg border border-slate-300 bg-white py-2 px-3 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#0056cf] focus:border-[#0056cf]"
                                    />
                                </div>
                            </div>

                            {/* Message Retention Policy */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5">
                                <label className="block text-xs font-bold text-slate-800">Message Retention (Days)</label>
                                <p className="text-xs text-slate-500">Hide/expire messages older than N days (0 = retain indefinitely).</p>
                                <div className="pt-1">
                                    <input
                                        type="number"
                                        min="0"
                                        max="3650"
                                        value={settings.message_retention_days}
                                        onChange={(e) => setSettings({ ...settings, message_retention_days: parseInt(e.target.value, 10) || 0 })}
                                        className="w-full text-xs rounded-lg border border-slate-300 bg-white py-2 px-3 text-slate-700 focus:outline-none focus:ring-1 focus:ring-[#0056cf] focus:border-[#0056cf]"
                                    />
                                </div>
                            </div>

                            {/* Legal Hold Override */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                        <i className="fa-solid fa-scale-balanced text-amber-600"></i>
                                        <span>Corporate Legal Hold</span>
                                    </h3>
                                    <p className="text-xs text-slate-500">Freezes message edits, deletions &amp; retention expiry for compliance.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.legal_hold_enabled}
                                    onChange={(val) => setSettings({ ...settings, legal_hold_enabled: val })}
                                    ariaLabel="Toggle Corporate Legal Hold"
                                />
                            </div>

                            {/* Compliance Chat History Export */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                        <i className="fa-solid fa-file-export text-[#0056cf]"></i>
                                        <span>Allow Chat History Export (CSV/JSON)</span>
                                    </h3>
                                    <p className="text-xs text-slate-500">Permit authorized participants to export conversation logs for audit &amp; compliance.</p>
                                </div>
                                <ToggleSwitch
                                    checked={Boolean(settings.allow_chat_export)}
                                    onChange={(val) => setSettings({ ...settings, allow_chat_export: val })}
                                    ariaLabel="Toggle Allow Chat History Export"
                                />
                            </div>

                            {/* Message Editing Policy */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">Allow Message Editing</h3>
                                    <p className="text-xs text-slate-500">Permit senders to edit message text with visible (edited) badge.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.allow_message_editing}
                                    onChange={(val) => setSettings({ ...settings, allow_message_editing: val })}
                                    ariaLabel="Toggle Allow Message Editing"
                                />
                            </div>

                            {/* Message Deletion Policy */}
                            <div className="p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors flex items-center justify-between gap-4">
                                <div className="space-y-0.5">
                                    <h3 className="text-xs font-bold text-slate-800">Allow Message Deletion</h3>
                                    <p className="text-xs text-slate-500">Permit senders and group admins to soft-delete messages.</p>
                                </div>
                                <ToggleSwitch
                                    checked={settings.allow_message_deletion}
                                    onChange={(val) => setSettings({ ...settings, allow_message_deletion: val })}
                                    ariaLabel="Toggle Allow Message Deletion"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end pt-4 border-t border-slate-100">
                            <button
                                type="submit"
                                disabled={savingSettings}
                                className={`py-2.5 px-7 rounded-[9px] border-none text-white font-bold text-sm transition-all duration-200 ${savingSettings ? "bg-slate-400 cursor-not-allowed" : "cursor-pointer"}`}
                                style={{
                                    background: savingSettings ? undefined : "linear-gradient(135deg,#0056cf,#0040a1)",
                                    boxShadow: savingSettings ? "none" : "0 2px 8px rgba(0, 86, 207,0.35)"
                                }}
                            >
                                {savingSettings ? (
                                    <span className="flex items-center gap-2">
                                        <i className="fa-solid fa-spinner fa-spin"></i>
                                        <span>Saving Policies...</span>
                                    </span>
                                ) : (
                                    <span className="flex items-center gap-2">
                                        <i className="fa-solid fa-check"></i>
                                        <span>Save Global Policies</span>
                                    </span>
                                )}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Tab 2: User Type Permissions Matrix */}
            {activeTab === "user_types" && (
                <div className="flex-1 flex flex-col mb-8">
                    <DataTable
                        tableId="chat_user_types_matrix"
                        title={`Role & User Type Permissions — ${activeCompanyName}`}
                        data={userTypePerms}
                        columns={permColumns}
                        loading={loading}
                        searchPlaceholder="Filter user roles..."
                    />
                </div>
            )}

            {/* Tab 3: User Chat & Department Communication Scope */}
            {activeTab === "user_scopes" && (
                <div className="flex-1 flex flex-col mb-8">
                    <DataTable
                        tableId="chat_user_department_scopes"
                        title={`User Department Permissions — ${activeCompanyName}`}
                        data={userScopes}
                        columns={userScopeColumns}
                        loading={loading}
                        searchPlaceholder="Search employee by name, username or department..."
                    />
                </div>
            )}

            {/* Tab 4: Moderation & Reported Messages Queue */}
            {activeTab === "moderation" && (
                <div className="flex-1 flex flex-col mb-8">
                    <DataTable
                        tableId="chat_moderation_reports"
                        title={`Moderation & Reported Messages — ${activeCompanyName}`}
                        data={filteredReports}
                        columns={reportColumns}
                        loading={loading}
                        searchPlaceholder="Search reported messages, reason, or author..."
                        toggleActions={
                            <div className="flex items-center gap-1.5 text-xs">
                                {["ALL", "PENDING", "DELETED", "DISMISSED"].map(st => (
                                    <button
                                        key={st}
                                        type="button"
                                        onClick={() => setReportStatusFilter(st)}
                                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                                            reportStatusFilter === st
                                                ? "bg-[#0056cf] text-white"
                                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                        }`}
                                    >
                                        {st}
                                    </button>
                                ))}
                            </div>
                        }
                    />
                </div>
            )}

            {/* Edit User Scope Modal */}
            {isEditModalOpen && editModalUser && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto">
                    <div className="bg-white rounded-xl shadow-xl w-full max-w-lg border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-8">
                        {/* Modal Header */}
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">Configure User Chat Permissions</h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {editModalUser.name} (@{editModalUser.username}) &bull; Dept: {editModalUser.department_name || "Unassigned"}
                                </p>
                            </div>
                            <button
                                onClick={() => setIsEditModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 transition-colors p-1 cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark text-base"></i>
                            </button>
                        </div>

                        {/* Modal Body */}
                        <form onSubmit={handleSaveUserScopeSubmit} className="p-6 space-y-5">
                            <div>
                                <label className="block text-xs font-bold text-slate-800 mb-2">Department Communication Scope</label>
                                <div className="space-y-2">
                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            scopeFormData.chat_scope === "DEPARTMENT_ONLY"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="chat_scope"
                                            value="DEPARTMENT_ONLY"
                                            checked={scopeFormData.chat_scope === "DEPARTMENT_ONLY"}
                                            onChange={() => setScopeFormData({ ...scopeFormData, chat_scope: "DEPARTMENT_ONLY" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">Department Only (Default)</span>
                                            <span className="text-[11px] text-slate-500">
                                                {editModalUser.department_id
                                                    ? `Can only chat with members in their own assigned department (${editModalUser.department_name}).`
                                                    : "User has no assigned department — direct messaging with others is blocked under Department Only."}
                                            </span>
                                        </div>
                                    </label>

                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            scopeFormData.chat_scope === "MULTI_DEPARTMENT"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="chat_scope"
                                            value="MULTI_DEPARTMENT"
                                            checked={scopeFormData.chat_scope === "MULTI_DEPARTMENT"}
                                            onChange={() => setScopeFormData({ ...scopeFormData, chat_scope: "MULTI_DEPARTMENT" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">Multi-Department (Designated Cross-Chat)</span>
                                            <span className="text-[11px] text-slate-500">
                                                Can chat with their own department plus specific authorized departments.
                                            </span>
                                        </div>
                                    </label>

                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            scopeFormData.chat_scope === "COMPANY_WIDE"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="chat_scope"
                                            value="COMPANY_WIDE"
                                            checked={scopeFormData.chat_scope === "COMPANY_WIDE"}
                                            onChange={() => setScopeFormData({ ...scopeFormData, chat_scope: "COMPANY_WIDE" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">Company-Wide (All Departments)</span>
                                            <span className="text-[11px] text-slate-500">
                                                Full communication clearance with every member and department in the company.
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            {scopeFormData.chat_scope === "MULTI_DEPARTMENT" && (
                                <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/20 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-bold text-slate-800">
                                            Authorized Cross-Departments ({scopeFormData.allowed_department_ids.length} selected)
                                        </label>
                                        <span className="text-[11px] text-slate-500">Own department is always accessible</span>
                                    </div>

                                    {departments.length === 0 ? (
                                        <p className="text-xs text-slate-400 italic">No departments available in this company.</p>
                                    ) : (
                                        <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 divide-y divide-slate-100">
                                            {departments.map(dept => {
                                                const isOwnDept = dept.id === editModalUser.department_id;
                                                const isChecked = isOwnDept || scopeFormData.allowed_department_ids.includes(dept.id);

                                                return (
                                                    <label
                                                        key={dept.id}
                                                        className={`flex items-center justify-between py-1.5 px-2 rounded cursor-pointer text-xs select-none ${
                                                            isOwnDept ? "bg-slate-100/70 opacity-70" : "hover:bg-white"
                                                        }`}
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="checkbox"
                                                                checked={isChecked}
                                                                disabled={isOwnDept}
                                                                onChange={() => handleToggleAllowedDepartment(dept.id)}
                                                                className="w-3.5 h-3.5 rounded text-[#0056cf] border-slate-300 focus:ring-[#0056cf]"
                                                            />
                                                            <span className="font-medium text-slate-800">{dept.department_name}</span>
                                                        </div>
                                                        {isOwnDept ? (
                                                            <span className="text-[10px] text-slate-400 font-mono">(User's Dept)</span>
                                                        ) : (
                                                            <span className="text-[10px] text-slate-400 font-mono">#{dept.id}</span>
                                                        )}
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Additional Chat Capabilities */}
                            <div className="space-y-2 border-t border-slate-100 pt-3">
                                <label className="block text-xs font-bold text-slate-800">Feature Access for this User</label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white">
                                        <span className="text-xs font-medium text-slate-700">1-on-1 Direct Chat</span>
                                        <ToggleSwitch
                                            checked={scopeFormData.can_direct_chat}
                                            onChange={(val) => setScopeFormData({ ...scopeFormData, can_direct_chat: val })}
                                            ariaLabel="1-on-1 Direct Chat"
                                        />
                                    </div>

                                    <div className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white">
                                        <span className="text-xs font-medium text-slate-700">Create Groups</span>
                                        <ToggleSwitch
                                            checked={scopeFormData.can_create_group}
                                            onChange={(val) => setScopeFormData({ ...scopeFormData, can_create_group: val })}
                                            ariaLabel="Create Groups"
                                        />
                                    </div>

                                    <div className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white">
                                        <span className="text-xs font-medium text-slate-700">Create Broadcasts</span>
                                        <ToggleSwitch
                                            checked={scopeFormData.can_create_broadcast}
                                            onChange={(val) => setScopeFormData({ ...scopeFormData, can_create_broadcast: val })}
                                            ariaLabel="Create Broadcasts"
                                        />
                                    </div>

                                    <div className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white">
                                        <span className="text-xs font-medium text-slate-700">Send Attachments</span>
                                        <ToggleSwitch
                                            checked={scopeFormData.can_send_files}
                                            onChange={(val) => setScopeFormData({ ...scopeFormData, can_send_files: val })}
                                            ariaLabel="Send Attachments"
                                        />
                                    </div>

                                    <div className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white">
                                        <span className="text-xs font-medium text-slate-700">Download Files</span>
                                        <ToggleSwitch
                                            checked={scopeFormData.can_download_files !== false}
                                            onChange={(val) => setScopeFormData({ ...scopeFormData, can_download_files: val })}
                                            ariaLabel="Download Files"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Modal Actions */}
                            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsEditModalOpen(false)}
                                    className="py-2 px-5 rounded-[9px] border-[1.5px] border-slate-300 text-slate-600 bg-white font-semibold text-xs cursor-pointer transition-colors duration-150 hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingScope}
                                    className={`py-2 px-6 rounded-[9px] border-none text-white font-bold text-xs transition-all duration-200 ${savingScope ? "bg-slate-400 cursor-not-allowed" : "cursor-pointer"}`}
                                    style={{
                                        background: savingScope ? undefined : "linear-gradient(135deg,#0056cf,#0040a1)",
                                        boxShadow: savingScope ? "none" : "0 2px 8px rgba(0, 86, 207,0.35)"
                                    }}
                                >
                                    {savingScope ? "Saving…" : "Save Permissions"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
