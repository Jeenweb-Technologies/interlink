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
    getAllDepartmentChatPermissions,
    saveDepartmentChatPermission,
    getChatReports,
    moderateChatReport
} from "../../api/chatApi";
import { getDepartments } from "../../api/departmentApi";

export default function ChatSettingsMaster() {
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const [activeCompanyId, setActiveCompanyId] = useState(
        () => localStorage.getItem("active_company_id") || user.company_id || "1"
    );
    useEffect(() => {
        const syncCompany = () => {
            const nextId = localStorage.getItem("active_company_id") || user.company_id || "1";
            setActiveCompanyId((prev) => (String(prev) !== String(nextId) ? nextId : prev));
        };
        window.addEventListener("storage", syncCompany);
        window.addEventListener("user-profile-synced", syncCompany);
        return () => {
            window.removeEventListener("storage", syncCompany);
            window.removeEventListener("user-profile-synced", syncCompany);
        };
    }, [user.company_id]);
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
        allow_chat_export: true,
        allow_message_editing: true,
        allow_message_deletion: true
    });

    // Tab 2: User Type Permissions
    const [userTypePerms, setUserTypePerms] = useState([]);
    const [dirtyUserTypeIds, setDirtyUserTypeIds] = useState({});
    const [savingPermId, setSavingPermId] = useState(null);
    const [savingAllPerms, setSavingAllPerms] = useState(false);

    // Tab 3: Department Chat Rules & Cross-Dept Matrix
    const [deptPerms, setDeptPerms] = useState([]);
    const [editDeptModalRow, setEditDeptModalRow] = useState(null);
    const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
    const [savingDeptRule, setSavingDeptRule] = useState(false);
    const [deptFormData, setDeptFormData] = useState({
        allow_internal_chat: true,
        cross_dept_scope: "NONE",
        allowed_department_ids: [],
        can_send_messages: null,
        can_direct_chat: null,
        can_create_group: null,
        can_create_broadcast: null,
        can_send_files: null,
        can_download_files: null
    });

    // Tab 4: User Department Communication Scope & Individual Overrides
    const [userScopes, setUserScopes] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [editModalUser, setEditModalUser] = useState(null);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [savingScope, setSavingScope] = useState(false);

    // Tab 5: Moderation & Reported Messages
    const [reports, setReports] = useState([]);
    const [reportStatusFilter, setReportStatusFilter] = useState("ALL");
    const [moderatingReportId, setModeratingReportId] = useState(null);

    // Edit Modal Scope Form State (null = Inherit from User Type / Dept Rule)
    const [scopeFormData, setScopeFormData] = useState({
        chat_scope: "INHERIT_DEPT",
        allowed_department_ids: [],
        can_send_messages: null,
        can_direct_chat: null,
        can_create_group: null,
        can_create_broadcast: null,
        can_send_files: null,
        can_download_files: null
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
            const [settingsRes, permsRes, deptPermsRes, userScopesRes, deptRes, reportsRes] = await Promise.all([
                getChatSettings().catch(err => { console.error("Error loading chat settings:", err); return null; }),
                getChatUserTypePermissions().catch(err => { console.error("Error loading chat perms:", err); return null; }),
                getAllDepartmentChatPermissions().catch(err => { console.error("Error loading dept chat rules:", err); return null; }),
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
                setDirtyUserTypeIds({});
            }

            if (deptPermsRes?.data?.success && Array.isArray(deptPermsRes.data.departments)) {
                setDeptPerms(deptPermsRes.data.departments);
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
                const cur = field === "can_send_messages" || field === "can_download_files"
                    ? p[field] !== false
                    : Boolean(p[field]);
                return { ...p, [field]: !cur };
            }
            return p;
        }));
        setDirtyUserTypeIds(prev => ({ ...prev, [userTypeId]: true }));
    };

    const handleSaveUserTypePerm = async (perm) => {
        setSavingPermId(perm.user_type_id);
        try {
            const res = await saveChatUserTypePermission(perm.user_type_id, {
                can_send_messages: perm.can_send_messages !== false,
                can_direct_chat: perm.can_direct_chat,
                can_create_group: perm.can_create_group,
                can_create_broadcast: perm.can_create_broadcast,
                can_send_files: perm.can_send_files,
                can_download_files: perm.can_download_files !== false
            });
            if (res.data?.success) {
                toast.success(`Permissions updated for ${perm.type_name}`);
                setDirtyUserTypeIds(prev => {
                    const next = { ...prev };
                    delete next[perm.user_type_id];
                    return next;
                });
                const refreshedUsers = await getAllUserChatPermissions().catch(() => null);
                if (refreshedUsers?.data?.success && Array.isArray(refreshedUsers.data.users)) {
                    setUserScopes(refreshedUsers.data.users);
                }
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save role permission");
        } finally {
            setSavingPermId(null);
        }
    };

    const dirtyUserTypeCount = useMemo(() => Object.keys(dirtyUserTypeIds).length, [dirtyUserTypeIds]);

    const handleSaveAllUserTypePerms = async () => {
        const targets = userTypePerms.filter(p => dirtyUserTypeIds[p.user_type_id]);
        if (targets.length === 0) return;
        setSavingAllPerms(true);
        try {
            await Promise.all(
                targets.map(perm =>
                    saveChatUserTypePermission(perm.user_type_id, {
                        can_send_messages: perm.can_send_messages !== false,
                        can_direct_chat: perm.can_direct_chat,
                        can_create_group: perm.can_create_group,
                        can_create_broadcast: perm.can_create_broadcast,
                        can_send_files: perm.can_send_files,
                        can_download_files: perm.can_download_files !== false
                    })
                )
            );
            setDirtyUserTypeIds({});
            const refreshedUsers = await getAllUserChatPermissions().catch(() => null);
            if (refreshedUsers?.data?.success && Array.isArray(refreshedUsers.data.users)) {
                setUserScopes(refreshedUsers.data.users);
            }
            toast.success(`Saved ${targets.length} user role permission${targets.length === 1 ? "" : "s"}`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save some role permissions");
        } finally {
            setSavingAllPerms(false);
        }
    };

    const handleOpenEditDeptRule = (d) => {
        const normOv = (v) => (v === null || v === undefined ? null : Boolean(v));
        setEditDeptModalRow(d);
        setDeptFormData({
            allow_internal_chat: d.allow_internal_chat !== false,
            cross_dept_scope: d.cross_dept_scope || "NONE",
            allowed_department_ids: Array.isArray(d.allowed_department_ids) ? [...d.allowed_department_ids] : [],
            can_send_messages: normOv(d.can_send_messages),
            can_direct_chat: normOv(d.can_direct_chat),
            can_create_group: normOv(d.can_create_group),
            can_create_broadcast: normOv(d.can_create_broadcast),
            can_send_files: normOv(d.can_send_files),
            can_download_files: normOv(d.can_download_files)
        });
        setIsDeptModalOpen(true);
    };

    const handleToggleDeptTarget = (targetDeptId) => {
        setDeptFormData(prev => {
            const cur = prev.allowed_department_ids || [];
            const exists = cur.includes(targetDeptId);
            return {
                ...prev,
                allowed_department_ids: exists ? cur.filter(id => id !== targetDeptId) : [...cur, targetDeptId]
            };
        });
    };

    const handleSaveDeptRuleSubmit = async (e) => {
        e.preventDefault();
        if (!editDeptModalRow) return;
        setSavingDeptRule(true);
        try {
            const payload = {
                allow_internal_chat: deptFormData.allow_internal_chat,
                cross_dept_scope: deptFormData.cross_dept_scope,
                allowed_department_ids: deptFormData.cross_dept_scope === "SELECTED"
                    ? deptFormData.allowed_department_ids
                    : [],
                can_send_messages: deptFormData.can_send_messages,
                can_direct_chat: deptFormData.can_direct_chat,
                can_create_group: deptFormData.can_create_group,
                can_create_broadcast: deptFormData.can_create_broadcast,
                can_send_files: deptFormData.can_send_files,
                can_download_files: deptFormData.can_download_files
            };
            const res = await saveDepartmentChatPermission(editDeptModalRow.department_id, payload);
            if (res.data?.success) {
                toast.success(`Chat rules updated for ${editDeptModalRow.department_name}`);
                setIsDeptModalOpen(false);
                const [refreshedDept, refreshedUsers] = await Promise.all([
                    getAllDepartmentChatPermissions(),
                    getAllUserChatPermissions()
                ]);
                if (refreshedDept.data?.success && Array.isArray(refreshedDept.data.departments)) {
                    setDeptPerms(refreshedDept.data.departments);
                }
                if (refreshedUsers.data?.success && Array.isArray(refreshedUsers.data.users)) {
                    setUserScopes(refreshedUsers.data.users);
                }
            } else {
                toast.error(res.data?.message || "Failed to save department rules");
            }
        } catch (err) {
            console.error("Save department rule error:", err);
            toast.error(err.response?.data?.message || "Failed to save department rules");
        } finally {
            setSavingDeptRule(false);
        }
    };

    const handleOpenEditUserScope = (u) => {
        setEditModalUser(u);
        const normOverride = (ov) => (ov === null || ov === undefined ? null : Boolean(ov));
        setScopeFormData({
            chat_scope: u.chat_scope || "INHERIT_DEPT",
            allowed_department_ids: Array.isArray(u.allowed_department_ids) ? [...u.allowed_department_ids] : [],
            can_send_messages: normOverride(u.override_can_send_messages),
            can_direct_chat: normOverride(u.override_can_direct_chat),
            can_create_group: normOverride(u.override_can_create_group),
            can_create_broadcast: normOverride(u.override_can_create_broadcast),
            can_send_files: normOverride(u.override_can_send_files),
            can_download_files: normOverride(u.override_can_download_files)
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
                can_send_messages: scopeFormData.can_send_messages,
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
            render: (row) => {
                const isDirty = Boolean(dirtyUserTypeIds[row.user_type_id]);
                const masterBlocked = row.master_chat_read === false || row.master_chat_write === false;
                return (
                    <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold text-xs shrink-0 ${
                            row.can_send_messages === false || masterBlocked
                                ? "bg-rose-50 border-rose-200 text-rose-600"
                                : "bg-[#f0f7ff] border-[#bcdbff] text-[#0056cf]"
                        }`}>
                            <i className={`fa-solid ${row.can_send_messages === false || masterBlocked ? "fa-comment-slash" : "fa-user-shield"}`}></i>
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-800 text-sm">{row.type_name}</span>
                                {isDirty && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[9px] font-bold uppercase">
                                        Unsaved
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                                <span>{row.user_count || 0} {row.user_count === 1 ? "user" : "users"}</span>
                                {masterBlocked && (
                                    <span className="text-amber-700 font-semibold">
                                        &bull; {row.master_chat_read === false ? "Chat Disabled in User Type Master" : "Read-Only in User Type Master"}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                );
            }
        },
        {
            key: "can_send_messages",
            label: "Send Messages (Write)",
            render: (row) => {
                const canWrite = row.can_send_messages !== false;
                return (
                    <div className="flex items-center gap-2">
                        <ToggleSwitch
                            checked={canWrite}
                            onChange={() => handleTogglePerm(row.user_type_id, "can_send_messages")}
                            ariaLabel={`Send messages for ${row.type_name}`}
                        />
                        <span className={`text-xs font-semibold ${canWrite ? "text-emerald-700" : "text-rose-600"}`}>
                            {canWrite ? "Allowed" : "Read-Only"}
                        </span>
                    </div>
                );
            }
        },
        {
            key: "can_direct_chat",
            label: "1-on-1 Direct",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <ToggleSwitch
                        checked={row.can_direct_chat}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_direct_chat")}
                        ariaLabel={`Direct chat for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_direct_chat ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_direct_chat ? "Allowed" : "Blocked"}
                    </span>
                </div>
            )
        },
        {
            key: "can_create_group",
            label: "Create Groups",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <ToggleSwitch
                        checked={row.can_create_group}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_create_group")}
                        ariaLabel={`Create groups for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_create_group ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_create_group ? "Allowed" : "Blocked"}
                    </span>
                </div>
            )
        },
        {
            key: "can_create_broadcast",
            label: "Broadcasts",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <ToggleSwitch
                        checked={row.can_create_broadcast}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_create_broadcast")}
                        ariaLabel={`Create broadcasts for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_create_broadcast ? "text-emerald-700" : "text-slate-400"}`}>
                        {row.can_create_broadcast ? "Allowed" : "Blocked"}
                    </span>
                </div>
            )
        },
        {
            key: "can_send_files",
            label: "Share Files",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <ToggleSwitch
                        checked={row.can_send_files}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_send_files")}
                        ariaLabel={`Share files for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_send_files ? "text-emerald-700" : "text-rose-600"}`}>
                        {row.can_send_files ? "Allowed" : "Blocked"}
                    </span>
                </div>
            )
        },
        {
            key: "can_download_files",
            label: "Download Files",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <ToggleSwitch
                        checked={row.can_download_files !== false}
                        onChange={() => handleTogglePerm(row.user_type_id, "can_download_files")}
                        ariaLabel={`Download files for ${row.type_name}`}
                    />
                    <span className={`text-xs font-semibold ${row.can_download_files !== false ? "text-emerald-700" : "text-rose-600"}`}>
                        {row.can_download_files !== false ? "Allowed" : "Blocked"}
                    </span>
                </div>
            )
        },
        {
            key: "actions",
            label: "Actions",
            render: (row) => {
                const isDirty = Boolean(dirtyUserTypeIds[row.user_type_id]);
                return (
                    <button
                        onClick={() => handleSaveUserTypePerm(row)}
                        disabled={savingPermId === row.user_type_id}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                            isDirty
                                ? "bg-[#0056cf] hover:bg-[#0040a1] text-white shadow-sm"
                                : "bg-slate-100 hover:bg-[#0056cf] text-slate-700 hover:text-white border border-slate-200 hover:border-[#0056cf]"
                        }`}
                    >
                        {savingPermId === row.user_type_id ? (
                            <i className="fa-solid fa-spinner fa-spin"></i>
                        ) : (
                            <i className="fa-solid fa-check"></i>
                        )}
                        <span>{isDirty ? "Save" : "Saved"}</span>
                    </button>
                );
            }
        }
    ], [savingPermId, dirtyUserTypeIds]);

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
                        <span className="text-[11px] text-slate-400">
                            @{row.username || "user"}{row.type_name ? ` • ${row.type_name}` : ""}
                        </span>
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
                const scope = row.chat_scope || "INHERIT_DEPT";
                const isRoleAdmin = ["admin", "super admin", "super_admin", "developer"].includes(String(row.role || "").toLowerCase());
                if (scope === "COMPANY_WIDE") {
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <i className="fa-solid fa-globe text-[10px]"></i>
                            {isRoleAdmin ? "Company-Wide (Admin)" : "Company-Wide"}
                        </span>
                    );
                }
                if (scope === "INHERIT_DEPT") {
                    const deptCross = row.dept_cross_dept_scope || "NONE";
                    const crossCnt = Array.isArray(row.dept_allowed_department_ids) ? row.dept_allowed_department_ids.length : 0;
                    const label = deptCross === "ALL"
                        ? "Inherits Dept (All Depts)"
                        : deptCross === "SELECTED"
                        ? `Inherits Dept (+${crossCnt})`
                        : row.dept_allow_internal_chat === false
                        ? "Inherits Dept (Blocked)"
                        : "Inherits Dept Rule";
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            <i className="fa-solid fa-sitemap text-[10px]"></i>
                            {label}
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
                const scope = row.chat_scope || "INHERIT_DEPT";
                if (scope === "COMPANY_WIDE") {
                    return <span className="text-xs text-emerald-600 font-medium">All Departments (Entire Company)</span>;
                }
                if (scope === "INHERIT_DEPT") {
                    if (!row.department_id) {
                        return <span className="text-xs text-amber-600 font-medium">Blocked (No department assigned)</span>;
                    }
                    const deptCross = row.dept_cross_dept_scope || "NONE";
                    const crossIds = Array.isArray(row.dept_allowed_department_ids) ? row.dept_allowed_department_ids : [];
                    if (deptCross === "ALL") {
                        return <span className="text-xs text-emerald-600 font-medium">All Departments (via {row.department_name})</span>;
                    }
                    if (deptCross === "SELECTED" && crossIds.length > 0) {
                        return (
                            <div className="flex flex-wrap gap-1">
                                {crossIds.map(id => (
                                    <span key={id} className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-medium border border-indigo-200">
                                        {departmentMap[id] || `Dept #${id}`}
                                    </span>
                                ))}
                            </div>
                        );
                    }
                    return (
                        <span className={`text-xs ${row.dept_allow_internal_chat === false ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                            {row.dept_allow_internal_chat === false
                                ? `Internal chat disabled in ${row.department_name || "dept"}`
                                : `Within ${row.department_name || "own department"} only`}
                        </span>
                    );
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
            key: "effective_caps",
            label: "Effective Permissions",
            render: (row) => {
                const caps = [
                    { key: "can_send_messages", ovKey: "override_can_send_messages", label: "Write", blockedLabel: "Read-Only" },
                    { key: "can_direct_chat", ovKey: "override_can_direct_chat", label: "DM" },
                    { key: "can_create_group", ovKey: "override_can_create_group", label: "Group" },
                    { key: "can_create_broadcast", ovKey: "override_can_create_broadcast", label: "Broadcast" },
                    { key: "can_send_files", ovKey: "override_can_send_files", label: "Share" },
                    { key: "can_download_files", ovKey: "override_can_download_files", label: "Download" }
                ];
                const hasCustom = caps.some(c => row[c.ovKey] !== null && row[c.ovKey] !== undefined);
                return (
                    <div className="flex flex-wrap items-center gap-1 max-w-[250px]">
                        {caps.map(c => {
                            const allowed = Boolean(row[c.key]);
                            const isOv = row[c.ovKey] !== null && row[c.ovKey] !== undefined;
                            return (
                                <span
                                    key={c.key}
                                    title={`${c.label}: ${allowed ? "Allowed" : (c.blockedLabel || "Blocked")} (${isOv ? "User Override" : "Inherited from Role/Dept"})`}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                        allowed
                                            ? isOv
                                                ? "bg-blue-50 text-[#0056cf] border-blue-200"
                                                : "bg-emerald-50/70 text-emerald-700 border-emerald-200"
                                            : "bg-rose-50 text-rose-600 border-rose-200 line-through"
                                    }`}
                                >
                                    {c.label}
                                </span>
                            );
                        })}
                        {hasCustom && (
                            <span className="text-[9px] font-bold uppercase tracking-wide text-[#0056cf]">Custom</span>
                        )}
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
                    <span>Configure</span>
                </button>
            )
        }
    ], [departmentMap]);

    // Columns for Department-Level Chat Rules Matrix
    const deptRuleColumns = useMemo(() => [
        {
            key: "department_name",
            label: "Department",
            render: (row) => (
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#f0f7ff] border border-[#bcdbff] text-[#0056cf] flex items-center justify-center font-bold text-xs shrink-0">
                        <i className="fa-solid fa-building"></i>
                    </div>
                    <div>
                        <span className="font-bold text-slate-800 text-sm block leading-snug">{row.department_name}</span>
                        <span className="text-[11px] text-slate-400">
                            {row.member_count || 0} {row.member_count === 1 ? "member" : "members"}
                            {row.head_of_department ? ` • Head: ${row.head_of_department}` : ""}
                        </span>
                    </div>
                </div>
            )
        },
        {
            key: "allow_internal_chat",
            label: "Within Own Dept",
            render: (row) => (
                row.allow_internal_chat !== false ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <i className="fa-solid fa-check text-[10px]"></i>
                        Allowed
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                        <i className="fa-solid fa-ban text-[10px]"></i>
                        Blocked
                    </span>
                )
            )
        },
        {
            key: "cross_dept_scope",
            label: "Cross-Department Chat",
            render: (row) => {
                const scope = row.cross_dept_scope || "NONE";
                const targets = Array.isArray(row.allowed_department_ids) ? row.allowed_department_ids : [];
                if (scope === "ALL") {
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <i className="fa-solid fa-globe text-[10px]"></i>
                            All Departments
                        </span>
                    );
                }
                if (scope === "SELECTED") {
                    return (
                        <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#f0f7ff] text-[#0056cf] border border-[#bcdbff]">
                                <i className="fa-solid fa-network-wired text-[10px]"></i>
                                Selected ({targets.length})
                            </span>
                            {targets.length > 0 && (
                                <div className="flex flex-wrap gap-1 max-w-xs">
                                    {targets.map(id => (
                                        <span key={id} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium border border-slate-200">
                                            {departmentMap[id] || `Dept #${id}`}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                }
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                        <i className="fa-solid fa-lock text-[10px] text-slate-400"></i>
                        Own Dept Only (None)
                    </span>
                );
            }
        },
        {
            key: "dept_caps",
            label: "Dept Feature Overrides",
            render: (row) => {
                const items = [
                    { key: "can_send_messages", label: "Write" },
                    { key: "can_direct_chat", label: "DM" },
                    { key: "can_create_group", label: "Group" },
                    { key: "can_create_broadcast", label: "Broadcast" },
                    { key: "can_send_files", label: "Share" },
                    { key: "can_download_files", label: "Download" }
                ];
                const overridden = items.filter(i => row[i.key] !== null && row[i.key] !== undefined);
                if (overridden.length === 0) {
                    return <span className="text-xs text-slate-400 italic">Inherits User Type Roles</span>;
                }
                return (
                    <div className="flex flex-wrap gap-1 max-w-[240px]">
                        {overridden.map(i => (
                            <span
                                key={i.key}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                    row[i.key]
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                        : "bg-rose-50 text-rose-600 border-rose-200 line-through"
                                }`}
                            >
                                {i.label}: {row[i.key] ? "Allow" : "Block"}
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
                    onClick={() => handleOpenEditDeptRule(row)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0056cf] bg-[#f0f7ff] border border-[#bcdbff] hover:bg-blue-100/70 transition-colors cursor-pointer"
                >
                    <i className="fa-solid fa-sliders"></i>
                    <span>Configure Dept</span>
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
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
                <div className="flex items-start sm:items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-[#f0f7ff] border border-[#bcdbff] text-[#0056cf] flex items-center justify-center text-lg shrink-0">
                        <i className="fa-solid fa-sliders"></i>
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h1 className="text-xl sm:text-2xl font-bold text-[#17365D] tracking-tight">
                                Chat Settings Master
                            </h1>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#f0f7ff] text-[#0056cf] border border-[#bcdbff]">
                                <i className="fa-solid fa-building text-[10px]"></i>
                                {activeCompanyName}
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                            Configure workspace messaging policies, role defaults, department chat rules, individual read-only locks, and moderation.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                    <span className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 font-semibold">
                        <i className="fa-solid fa-layer-group text-[#2878C7] mr-1.5"></i>
                        Precedence: Global &rarr; User Type &rarr; Dept &rarr; User
                    </span>
                </div>
            </div>

            {/* Standard Nav Tabs matching AdminDashboard & User Type Master */}
            <div className="border-b border-slate-200 bg-white rounded-t-xl px-4 sm:px-6 pt-3 shadow-2xs">
                <nav className="-mb-px flex space-x-6 sm:space-x-8 overflow-x-auto">
                    <button
                        type="button"
                        onClick={() => setActiveTab("policies")}
                        className={`whitespace-nowrap pb-3.5 px-1 border-b-2 font-semibold text-sm transition-colors cursor-pointer flex items-center gap-2 ${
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
                        className={`whitespace-nowrap pb-3.5 px-1 border-b-2 font-semibold text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "user_types"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-user-shield text-xs"></i>
                        <span>User Type Permissions</span>
                        {dirtyUserTypeCount > 0 && (
                            <span className="bg-amber-100 text-amber-800 border border-amber-200 py-0.5 px-2 rounded-full text-[11px] font-bold">
                                {dirtyUserTypeCount}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab("dept_rules")}
                        className={`whitespace-nowrap pb-3.5 px-1 border-b-2 font-semibold text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "dept_rules"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-building-lock text-xs"></i>
                        <span>Department Rules</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab("user_scopes")}
                        className={`whitespace-nowrap pb-3.5 px-1 border-b-2 font-semibold text-sm transition-colors cursor-pointer flex items-center gap-2 ${
                            activeTab === "user_scopes"
                                ? "border-[#0056cf] text-[#0056cf]"
                                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                        }`}
                    >
                        <i className="fa-solid fa-building-user text-xs"></i>
                        <span>User Permissions</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab("moderation")}
                        className={`whitespace-nowrap pb-3.5 px-1 border-b-2 font-semibold text-sm transition-colors cursor-pointer flex items-center gap-2 ${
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
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                        <div>
                            <h2 className="text-base font-bold text-[#17365D]">Global Workspace Policies — {activeCompanyName}</h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Workspace-wide controls apply across all roles and departments in {activeCompanyName}.
                            </p>
                        </div>
                    </div>

                    <form onSubmit={handleSaveSettings} className="space-y-6">
                        <div className="space-y-3">
                            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                <i className="fa-solid fa-comments text-[#2878C7]"></i>
                                <span>Messaging &amp; Channels</span>
                            </h3>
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
                        </div>

                        <div className="flex justify-end pt-4 border-t border-slate-100">
                            <button
                                type="submit"
                                disabled={savingSettings}
                                className={`py-2.5 px-7 rounded-[9px] border-none text-white font-bold text-sm transition-all duration-200 ${savingSettings ? "bg-slate-400 cursor-not-allowed" : "bg-[#0056cf] hover:bg-[#0040a1] cursor-pointer shadow-sm"}`}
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
                <div className="flex-1 flex flex-col mb-8 space-y-3">
                    <div className="px-4 py-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                        <span>
                            <i className="fa-solid fa-circle-info text-[#0056cf] mr-1.5"></i>
                            Toggle <strong>Send Messages (Write)</strong> off to set a User Type to <strong>Read-Only</strong> (can view chats, blocked from sending). Remember to click <strong>Save</strong> after toggling.
                        </span>
                    </div>
                    <DataTable
                        tableId="chat_user_types_matrix_v2"
                        title={`Role & User Type Permissions — ${activeCompanyName}`}
                        data={userTypePerms}
                        columns={permColumns}
                        loading={loading}
                        searchPlaceholder="Filter user roles..."
                        actionButton={
                            dirtyUserTypeCount > 0 ? (
                                <button
                                    type="button"
                                    onClick={handleSaveAllUserTypePerms}
                                    disabled={savingAllPerms}
                                    className="px-4 py-2 rounded-lg text-xs font-bold bg-[#0056cf] hover:bg-[#0040a1] text-white shadow-sm transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                                >
                                    {savingAllPerms ? (
                                        <i className="fa-solid fa-spinner fa-spin"></i>
                                    ) : (
                                        <i className="fa-solid fa-floppy-disk"></i>
                                    )}
                                    <span>Save All Changes ({dirtyUserTypeCount})</span>
                                </button>
                            ) : null
                        }
                    />
                </div>
            )}

            {/* Tab 3: Department Chat Rules & Cross-Department Communication Matrix */}
            {activeTab === "dept_rules" && (
                <div className="flex-1 flex flex-col mb-8">
                    <DataTable
                        tableId="chat_department_rules"
                        title={`Department Chat Rules & Cross-Dept Matrix — ${activeCompanyName}`}
                        data={deptPerms}
                        columns={deptRuleColumns}
                        loading={loading}
                        searchPlaceholder="Search department by name or head..."
                    />
                </div>
            )}

            {/* Tab 4: User Chat & Department Communication Scope */}
            {activeTab === "user_scopes" && (
                <div className="flex-1 flex flex-col mb-8">
                    <DataTable
                        tableId="chat_user_department_scopes"
                        title={`User Permissions & Overrides — ${activeCompanyName}`}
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
                        <form onSubmit={handleSaveUserScopeSubmit} className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
                            <div>
                                <label className="block text-xs font-bold text-slate-800 mb-2">Department Communication Scope</label>
                                <div className="space-y-2">
                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            scopeFormData.chat_scope === "INHERIT_DEPT"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="chat_scope"
                                            value="INHERIT_DEPT"
                                            checked={scopeFormData.chat_scope === "INHERIT_DEPT"}
                                            onChange={() => setScopeFormData({ ...scopeFormData, chat_scope: "INHERIT_DEPT" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">Inherit Department Rule (Recommended)</span>
                                            <span className="text-[11px] text-slate-500">
                                                {editModalUser.department_id
                                                    ? `Automatically follows the rules configured for ${editModalUser.department_name} in the Department Rules tab.`
                                                    : "No department assigned — assign a department in User Master or override below."}
                                            </span>
                                        </div>
                                    </label>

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
                                            <span className="text-xs font-bold text-slate-800 block">Department Only (Restrict)</span>
                                            <span className="text-[11px] text-slate-500">
                                                {editModalUser.department_id
                                                    ? `Restrict strictly to members in their own assigned department (${editModalUser.department_name}).`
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
                                                const isOwnDept = Array.isArray(editModalUser.department_ids) && editModalUser.department_ids.length > 0
                                                    ? editModalUser.department_ids.includes(dept.id)
                                                    : dept.id === editModalUser.department_id;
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

                            {/* Additional Chat Capabilities (Inherit Role vs Override) */}
                            <div className="space-y-2.5 border-t border-slate-100 pt-3">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-800">Individual Capability Overrides</label>
                                        <span className="text-[11px] text-slate-500">
                                            Inherit uses {editModalUser.type_name ? `${editModalUser.type_name} role` : "role"} defaults, or force Allow/Block for this user.
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setScopeFormData(prev => ({
                                            ...prev,
                                            can_send_messages: null,
                                            can_direct_chat: null,
                                            can_create_group: null,
                                            can_create_broadcast: null,
                                            can_send_files: null,
                                            can_download_files: null
                                        }))}
                                        className="text-[11px] font-semibold text-[#0056cf] hover:underline shrink-0 cursor-pointer"
                                    >
                                        Reset to Inherit
                                    </button>
                                </div>
                                <div className="space-y-2">
                                    {[
                                        { field: "can_send_messages", roleField: "role_can_send_messages", label: "Send Messages (Block = Read-Only)", blockLabel: "Block Chat" },
                                        { field: "can_direct_chat", roleField: "role_can_direct_chat", label: "1-on-1 Direct Chat" },
                                        { field: "can_create_group", roleField: "role_can_create_group", label: "Create Groups" },
                                        { field: "can_create_broadcast", roleField: "role_can_create_broadcast", label: "Create Broadcasts" },
                                        { field: "can_send_files", roleField: "role_can_send_files", label: "Share Attachments" },
                                        { field: "can_download_files", roleField: "role_can_download_files", label: "Download Files" }
                                    ].map(item => {
                                        const curVal = scopeFormData[item.field];
                                        const roleAllows = Boolean(editModalUser[item.roleField]);
                                        return (
                                            <div key={item.field} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-white">
                                                <div>
                                                    <span className="text-xs font-semibold text-slate-800 block">{item.label}</span>
                                                    <span className="text-[10px] text-slate-400">
                                                        Role default: <strong className={roleAllows ? "text-emerald-600" : "text-rose-600"}>{roleAllows ? "Allow" : "Block"}</strong>
                                                    </span>
                                                </div>
                                                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => setScopeFormData({ ...scopeFormData, [item.field]: null })}
                                                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                                            curVal === null || curVal === undefined
                                                                ? "bg-white text-slate-800 shadow-2xs"
                                                                : "text-slate-500 hover:text-slate-700"
                                                        }`}
                                                    >
                                                        Inherit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setScopeFormData({ ...scopeFormData, [item.field]: true })}
                                                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                                            curVal === true
                                                                ? "bg-emerald-600 text-white shadow-2xs"
                                                                : "text-slate-500 hover:text-emerald-700"
                                                        }`}
                                                    >
                                                        Allow
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setScopeFormData({ ...scopeFormData, [item.field]: false })}
                                                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                                            curVal === false
                                                                ? "bg-rose-600 text-white shadow-2xs"
                                                                : "text-slate-500 hover:text-rose-700"
                                                        }`}
                                                    >
                                                        Block
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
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

            {/* Edit Department Chat Rules Modal */}
            {isDeptModalOpen && editDeptModalRow && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs overflow-y-auto">
                    <div className="bg-white rounded-xl shadow-xl w-full max-w-lg border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-8">
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">Configure Department Chat Rules</h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {editDeptModalRow.department_name} &bull; {editDeptModalRow.member_count || 0} members
                                </p>
                            </div>
                            <button
                                onClick={() => setIsDeptModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 transition-colors p-1 cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark text-base"></i>
                            </button>
                        </div>

                        <form onSubmit={handleSaveDeptRuleSubmit} className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
                            {/* Within Own Department Toggle */}
                            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40 flex items-center justify-between gap-4">
                                <div>
                                    <span className="text-xs font-bold text-slate-800 block">Allow Chat Within {editDeptModalRow.department_name}</span>
                                    <span className="text-[11px] text-slate-500">
                                        Control whether members of this department can direct-chat teammates in the same department.
                                    </span>
                                </div>
                                <ToggleSwitch
                                    checked={deptFormData.allow_internal_chat !== false}
                                    onChange={(val) => setDeptFormData({ ...deptFormData, allow_internal_chat: val })}
                                    ariaLabel="Allow chat within own department"
                                />
                            </div>

                            {/* Cross-Department Reach */}
                            <div>
                                <label className="block text-xs font-bold text-slate-800 mb-2">Cross-Department Messaging Access</label>
                                <div className="space-y-2">
                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            deptFormData.cross_dept_scope === "NONE"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="dept_cross_scope"
                                            value="NONE"
                                            checked={deptFormData.cross_dept_scope === "NONE"}
                                            onChange={() => setDeptFormData({ ...deptFormData, cross_dept_scope: "NONE" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">No Cross-Department Chat (Own Dept Only)</span>
                                            <span className="text-[11px] text-slate-500">Members cannot direct-message colleagues in other departments.</span>
                                        </div>
                                    </label>

                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            deptFormData.cross_dept_scope === "SELECTED"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="dept_cross_scope"
                                            value="SELECTED"
                                            checked={deptFormData.cross_dept_scope === "SELECTED"}
                                            onChange={() => setDeptFormData({ ...deptFormData, cross_dept_scope: "SELECTED" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">Specific Authorized Departments</span>
                                            <span className="text-[11px] text-slate-500">Select which other departments this team is allowed to chat with.</span>
                                        </div>
                                    </label>

                                    <label
                                        className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                            deptFormData.cross_dept_scope === "ALL"
                                                ? "border-[#0056cf] bg-[#f0f7ff]"
                                                : "border-slate-200 hover:bg-slate-50"
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="dept_cross_scope"
                                            value="ALL"
                                            checked={deptFormData.cross_dept_scope === "ALL"}
                                            onChange={() => setDeptFormData({ ...deptFormData, cross_dept_scope: "ALL" })}
                                            className="mt-0.5 text-[#0056cf] focus:ring-[#0056cf]"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">All Departments</span>
                                            <span className="text-[11px] text-slate-500">Members of {editDeptModalRow.department_name} can chat across every department.</span>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            {deptFormData.cross_dept_scope === "SELECTED" && (
                                <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/20 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="text-xs font-bold text-slate-800">
                                            Allowed Target Departments ({deptFormData.allowed_department_ids.length} selected)
                                        </label>
                                        <div className="flex items-center gap-2 text-[11px]">
                                            <button
                                                type="button"
                                                onClick={() => setDeptFormData(prev => ({
                                                    ...prev,
                                                    allowed_department_ids: deptPerms
                                                        .filter(d => d.department_id !== editDeptModalRow.department_id)
                                                        .map(d => d.department_id)
                                                }))}
                                                className="font-semibold text-[#0056cf] hover:underline cursor-pointer"
                                            >
                                                Select All
                                            </button>
                                            <span className="text-slate-300">|</span>
                                            <button
                                                type="button"
                                                onClick={() => setDeptFormData(prev => ({ ...prev, allowed_department_ids: [] }))}
                                                className="font-semibold text-slate-500 hover:underline cursor-pointer"
                                            >
                                                Clear
                                            </button>
                                        </div>
                                    </div>
                                    <div className="max-h-44 overflow-y-auto space-y-1 pr-1 divide-y divide-slate-100">
                                        {deptPerms.filter(d => d.department_id !== editDeptModalRow.department_id).map(d => {
                                            const checked = deptFormData.allowed_department_ids.includes(d.department_id);
                                            return (
                                                <label key={d.department_id} className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-white cursor-pointer text-xs">
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => handleToggleDeptTarget(d.department_id)}
                                                            className="w-3.5 h-3.5 rounded text-[#0056cf] border-slate-300 focus:ring-[#0056cf]"
                                                        />
                                                        <span className="font-medium text-slate-800">{d.department_name}</span>
                                                    </div>
                                                    <span className="text-[10px] text-slate-400">{d.member_count || 0} members</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Department Feature Overrides */}
                            <div className="space-y-2 border-t border-slate-100 pt-3">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <label className="block text-xs font-bold text-slate-800">Department Feature Overrides</label>
                                        <span className="text-[11px] text-slate-500">Inherit uses each user&apos;s User Type role, or override for this department.</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setDeptFormData(prev => ({
                                            ...prev,
                                            can_send_messages: null,
                                            can_direct_chat: null,
                                            can_create_group: null,
                                            can_create_broadcast: null,
                                            can_send_files: null,
                                            can_download_files: null
                                        }))}
                                        className="text-[11px] font-semibold text-[#0056cf] hover:underline shrink-0 cursor-pointer"
                                    >
                                        Reset to Inherit
                                    </button>
                                </div>
                                <div className="space-y-2">
                                    {[
                                        { field: "can_send_messages", label: "Send Messages (Block = Read-Only)" },
                                        { field: "can_direct_chat", label: "1-on-1 Direct Chat" },
                                        { field: "can_create_group", label: "Create Groups" },
                                        { field: "can_create_broadcast", label: "Create Broadcasts" },
                                        { field: "can_send_files", label: "Share Attachments" },
                                        { field: "can_download_files", label: "Download Files" }
                                    ].map(item => {
                                        const val = deptFormData[item.field];
                                        return (
                                            <div key={item.field} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-white">
                                                <span className="text-xs font-semibold text-slate-800">{item.label}</span>
                                                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeptFormData({ ...deptFormData, [item.field]: null })}
                                                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                                            val === null || val === undefined ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500 hover:text-slate-700"
                                                        }`}
                                                    >
                                                        Inherit
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeptFormData({ ...deptFormData, [item.field]: true })}
                                                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                                            val === true ? "bg-emerald-600 text-white shadow-2xs" : "text-slate-500 hover:text-emerald-700"
                                                        }`}
                                                    >
                                                        Allow
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeptFormData({ ...deptFormData, [item.field]: false })}
                                                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                                            val === false ? "bg-rose-600 text-white shadow-2xs" : "text-slate-500 hover:text-rose-700"
                                                        }`}
                                                    >
                                                        Block
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsDeptModalOpen(false)}
                                    className="py-2 px-5 rounded-[9px] border-[1.5px] border-slate-300 text-slate-600 bg-white font-semibold text-xs cursor-pointer transition-colors duration-150 hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingDeptRule}
                                    className={`py-2 px-6 rounded-[9px] border-none text-white font-bold text-xs transition-all duration-200 ${savingDeptRule ? "bg-slate-400 cursor-not-allowed" : "cursor-pointer"}`}
                                    style={{
                                        background: savingDeptRule ? undefined : "linear-gradient(135deg,#0056cf,#0040a1)",
                                        boxShadow: savingDeptRule ? "none" : "0 2px 8px rgba(0, 86, 207,0.35)"
                                    }}
                                >
                                    {savingDeptRule ? "Saving…" : "Save Dept Rules"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
