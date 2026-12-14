import { useState, useEffect, useCallback } from "react";
import { createUserByAdmin, getAllUsers, updateUserByAdmin } from "../../../api/authApi";
import { getUserTypes } from "../../../api/userTypeMasterApi";
import { getDepartments } from "../../../api/departmentApi";
import { getCompanies } from "../../../api/companyApi";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import toast from "react-hot-toast";

const buildInitialForm = () => ({
    name: "",
    username: "",
    email: "",
    password: "",
    designation: "",
    employeeCode: "",
    managerId: "",
    userTypeId: "",
    departmentIds: [],
    departmentId: "",
    mobNo: "",
    dateOfJoin: "",
    deviceVerificationRequired: true,
    active: true,
    role: "user"
});

export default function CreateUser() {
    const navigate = useNavigate();
    const { id } = useParams();
    const location = useLocation();
    const isEditMode = Boolean(id);

    const [userTypes, setUserTypes] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [managers, setManagers] = useState([]);
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const activeCompanyId = localStorage.getItem("active_company_id") || user.company_id || "1";
    const activeCompanyName = user.companies?.find(c => String(c.id) === String(activeCompanyId))?.name || "Active Workspace";

    const [selectedCompanyIds, setSelectedCompanyIds] = useState([String(activeCompanyId)]);
    const [loadingCompanies, setLoadingCompanies] = useState(true);
    const [loadingUser, setLoadingUser] = useState(isEditMode);
    const [editingUserName, setEditingUserName] = useState("");

    const [newUserForm, setNewUserForm] = useState(buildInitialForm);
    const [creatingUser, setCreatingUser] = useState(false);

    const applyUserToForm = useCallback((u) => {
        if (!u) return;
        const assignedCompIds = (u.allowed_companies && u.allowed_companies.length > 0)
            ? u.allowed_companies.map((c) => String(c.id))
            : [String(u.company_id || activeCompanyId)];

        const assignedDeptIds = (u.departments && u.departments.length > 0)
            ? u.departments.map((d) => String(d.id))
            : (u.department_ids && u.department_ids.length > 0)
                ? u.department_ids.map(String)
                : (u.department_id ? [String(u.department_id)] : []);

        setEditingUserName(u.name || "");
        setSelectedCompanyIds(assignedCompIds);
        setNewUserForm({
            name: u.name || "",
            username: u.username || "",
            email: u.email || "",
            password: "",
            designation: u.designation || "",
            employeeCode: u.employee_code || "",
            managerId: u.manager_id ? String(u.manager_id) : "",
            userTypeId: u.user_type_id ? String(u.user_type_id) : "",
            departmentIds: assignedDeptIds,
            departmentId: assignedDeptIds[0] || "",
            mobNo: u.mob_no || "",
            dateOfJoin: u.date_of_join ? String(u.date_of_join).slice(0, 10) : "",
            deviceVerificationRequired: !(
                u.device_verification_required === 0 ||
                u.device_verification_required === false ||
                u.device_verification_required === "0" ||
                u.device_verification_required === "false"
            ),
            active: u.active !== undefined ? Boolean(u.active) : true,
            role: u.role || "user"
        });
    }, [activeCompanyId]);

    const loadUserTypes = async () => {
        try {
            const res = await getUserTypes();
            setUserTypes(res.data.data || []);
        } catch (error) {
            console.error("Error loading user types:", error);
            toast.error("Failed to load user type options.");
        }
    };

    const loadDepartments = async () => {
        try {
            const res = await getDepartments(false, activeCompanyId);
            if (res.data?.success && Array.isArray(res.data.departments)) {
                setDepartments(res.data.departments);
            }
        } catch (error) {
            console.error("Error loading departments:", error);
        }
    };

    const loadCompanies = async () => {
        setLoadingCompanies(true);
        try {
            const res = await getCompanies({ scope: "all" });
            if (res.data?.success && Array.isArray(res.data.companies)) {
                setCompanies(res.data.companies);
                const activeStr = String(activeCompanyId);
                setSelectedCompanyIds(prev => prev.length > 0 ? prev : [activeStr]);
            }
        } catch (error) {
            console.error("Error loading companies for user creation:", error);
        } finally {
            setLoadingCompanies(false);
        }
    };

    useEffect(() => {
        loadUserTypes();
        loadDepartments();
        loadCompanies();

        const stateUser = location.state?.user;
        if (isEditMode && stateUser && Number(stateUser.id) === Number(id)) {
            applyUserToForm(stateUser);
            setLoadingUser(false);
        } else if (!isEditMode) {
            setEditingUserName("");
            setNewUserForm(buildInitialForm());
            setSelectedCompanyIds([String(activeCompanyId)]);
            setLoadingUser(false);
        } else {
            setLoadingUser(true);
        }

        getAllUsers(isEditMode)
            .then((res) => {
                if (res.data?.success && Array.isArray(res.data.users)) {
                    const allUsers = res.data.users;
                    setManagers(
                        allUsers.filter((u) => u.active && (!isEditMode || Number(u.id) !== Number(id)))
                    );
                    if (isEditMode) {
                        const targetUser = allUsers.find((u) => Number(u.id) === Number(id));
                        if (targetUser) {
                            applyUserToForm(targetUser);
                        } else if (!stateUser || Number(stateUser.id) !== Number(id)) {
                            toast.error("User not found");
                            navigate("/admin/dashboard");
                        }
                    }
                }
            })
            .catch(() => {
                if (isEditMode && (!stateUser || Number(stateUser.id) !== Number(id))) {
                    toast.error("Failed to load user details");
                }
            })
            .finally(() => {
                setLoadingUser(false);
            });
    }, [activeCompanyId, id, isEditMode, applyUserToForm, navigate, location.state]);

    const handleToggleCompany = (companyId) => {
        const idStr = String(companyId);
        setSelectedCompanyIds((prev) => {
            if (prev.includes(idStr)) {
                if (prev.length === 1) {
                    toast.error("User must have access to at least one company.");
                    return prev;
                }
                return prev.filter((id) => id !== idStr);
            } else {
                return [...prev, idStr];
            }
        });
    };

    const handleToggleDepartment = (deptId) => {
        const idStr = String(deptId);
        setNewUserForm((prev) => {
            const exists = prev.departmentIds.includes(idStr);
            const updated = exists
                ? prev.departmentIds.filter((id) => id !== idStr)
                : [...prev.departmentIds, idStr];
            return {
                ...prev,
                departmentIds: updated,
                departmentId: updated[0] || ""
            };
        });
    };

    const handleCreateUser = async (e) => {
        e.preventDefault();
        if (selectedCompanyIds.length === 0) {
            toast.error("Please select at least one company for user access.");
            return;
        }
        const cleanMobNo = String(newUserForm.mobNo || "").trim();
        if (isEditMode) {
            if (cleanMobNo && !/^\d{10}$/.test(cleanMobNo)) {
                toast.error("Mobile number must be exactly 10 digits");
                return;
            }
        } else if (!/^\d{10}$/.test(cleanMobNo)) {
            toast.error("Mobile number must be exactly 10 digits");
            return;
        }

        setCreatingUser(true);
        try {
            if (isEditMode) {
                const payload = {
                    name: newUserForm.name.trim(),
                    username: newUserForm.username.trim(),
                    email: newUserForm.email.trim(),
                    mobNo: cleanMobNo || null,
                    designation: newUserForm.designation ? newUserForm.designation.trim() : null,
                    employeeCode: newUserForm.employeeCode ? newUserForm.employeeCode.trim() : null,
                    managerId: newUserForm.managerId ? parseInt(newUserForm.managerId, 10) : null,
                    departmentIds: newUserForm.departmentIds.map((deptId) => parseInt(deptId, 10)),
                    departmentId: newUserForm.departmentIds[0] ? parseInt(newUserForm.departmentIds[0], 10) : null,
                    userTypeId: newUserForm.userTypeId ? parseInt(newUserForm.userTypeId, 10) : null,
                    role: newUserForm.role,
                    active: newUserForm.active,
                    dateOfJoin: newUserForm.dateOfJoin || null,
                    deviceVerificationRequired: newUserForm.deviceVerificationRequired,
                    companyIds: selectedCompanyIds.map((compId) => parseInt(compId, 10))
                };
                if (newUserForm.password && newUserForm.password.trim().length > 0) {
                    payload.password = newUserForm.password.trim();
                }

                const res = await updateUserByAdmin(id, payload);
                if (res.data?.success) {
                    toast.success("User updated successfully");
                    navigate("/admin/dashboard");
                } else {
                    toast.error(res.data?.message || "Failed to update user");
                }
            } else {
                await createUserByAdmin({
                    ...newUserForm,
                    mobNo: cleanMobNo,
                    designation: newUserForm.designation ? newUserForm.designation.trim() : null,
                    employeeCode: newUserForm.employeeCode ? newUserForm.employeeCode.trim() : null,
                    managerId: newUserForm.managerId ? parseInt(newUserForm.managerId, 10) : null,
                    departmentIds: newUserForm.departmentIds.map((deptId) => parseInt(deptId, 10)),
                    departmentId: newUserForm.departmentIds[0] ? parseInt(newUserForm.departmentIds[0], 10) : null,
                    companyId: activeCompanyId,
                    companyIds: selectedCompanyIds.map((compId) => parseInt(compId, 10))
                });
                toast.success("User created successfully with assigned company access");
                setNewUserForm(buildInitialForm());
                setTimeout(() => {
                    navigate("/admin/dashboard");
                }, 1000);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || (isEditMode ? "Failed to update user" : "Failed to create user"));
        } finally {
            setCreatingUser(false);
        }
    };

    return (
        <div className="w-full max-w-5xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 bg-[#F6F8FB] min-h-full">
                <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <div className="flex flex-wrap items-center gap-3">
                            <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                                {isEditMode ? "Edit User" : "Create New User"}
                            </h1>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[#2878C7] text-xs font-semibold">
                                <i className="fa-solid fa-building text-[10px]"></i>
                                {activeCompanyName}
                            </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[#5B6573] mt-1">
                            {isEditMode
                                ? `Modify profile details, department allocation, and workspace access${editingUserName ? ` for ${editingUserName}` : ""}.`
                                : "Configure user credentials and assign company workspace access across your organization."}
                        </p>
                    </div>
                    <button
                        onClick={() => navigate("/admin/dashboard")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-semibold text-xs shadow-2xs transition-colors cursor-pointer self-start sm:self-auto"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
                        </svg>
                        Back to User list
                    </button>
                </div>

                <div className="bg-white p-6 sm:p-8 rounded-2xl shadow-xs border border-slate-200/80">
                    {loadingUser ? (
                        <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-3">
                            <i className="fa-solid fa-circle-notch fa-spin text-2xl text-[#0056cf]"></i>
                            <span className="text-sm font-medium">Loading user details...</span>
                        </div>
                    ) : (
                    <form onSubmit={handleCreateUser} className="space-y-6">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
                                <input
                                    type="text"
                                    required
                                    value={newUserForm.name}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder="Enter Full Name"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Username</label>
                                <input
                                    type="text"
                                    required
                                    value={newUserForm.username}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder="Enter Username"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={newUserForm.email}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder="Enter Email Address"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    {isEditMode ? (
                                        <>
                                            Reset Password <span className="text-xs font-normal text-slate-400">(leave blank to keep current)</span>
                                        </>
                                    ) : (
                                        "Password"
                                    )}
                                </label>
                                <input
                                    type="password"
                                    required={!isEditMode}
                                    value={newUserForm.password}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder={isEditMode ? "••••••••" : "Enter Password"}
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">User Type</label>
                                <select
                                    value={newUserForm.userTypeId}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, userTypeId: e.target.value })}
                                    className="block w-full px-3 py-2 border border-slate-300 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                >
                                    <option value="">Select user type</option>
                                    {userTypes.map((type) => (
                                        <option key={type.id} value={type.id}>
                                            {type.type_name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Designation</label>
                                <input
                                    type="text"
                                    value={newUserForm.designation}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, designation: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder="e.g. Senior Software Engineer"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Employee Code</label>
                                <input
                                    type="text"
                                    value={newUserForm.employeeCode}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, employeeCode: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder="e.g. EMP-1042"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Reporting Manager</label>
                                <select
                                    value={newUserForm.managerId}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, managerId: e.target.value })}
                                    className="block w-full px-3 py-2 border border-slate-300 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                >
                                    <option value="">No Reporting Manager</option>
                                    {managers.map((m) => (
                                        <option key={m.id} value={m.id}>
                                            {m.name} {m.designation ? `(${m.designation})` : ""}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">User Group (Role)</label>
                                <select
                                    value={newUserForm.role}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })}
                                    className="block w-full px-3 py-2 border border-slate-300 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                >
                                    <option value="user">User</option>
                                    <option value="admin">Admin</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Mobile Number</label>
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    required={!isEditMode}
                                    maxLength={10}
                                    pattern="[0-9]{10}"
                                    title="Enter a valid 10-digit mobile number"
                                    value={newUserForm.mobNo}
                                    onChange={(e) =>
                                        setNewUserForm({
                                            ...newUserForm,
                                            mobNo: e.target.value.replace(/\D/g, "").slice(0, 10)
                                        })
                                    }
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                    placeholder={isEditMode ? "Optional (10 digits)" : "Enter 10-digit mobile number"}
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Date of Join</label>
                                <input
                                    type="date"
                                    value={newUserForm.dateOfJoin}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, dateOfJoin: e.target.value })}
                                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                />
                            </div>

                            {/* Department Multiple Selection Field */}
                            <div className="sm:col-span-2">
                                <div className="flex items-center justify-between mb-2">
                                    <label className="block text-sm font-medium text-slate-700">
                                        Departments <span className="text-xs font-normal text-slate-400">(Multiple Selection)</span>
                                    </label>
                                    <span className="text-xs font-semibold px-2.5 py-0.5 bg-blue-50 text-blue-700 rounded-full border border-blue-200">
                                        {newUserForm.departmentIds.length} {newUserForm.departmentIds.length === 1 ? "department" : "departments"} selected
                                    </span>
                                </div>
                                {departments.length === 0 ? (
                                    <p className="text-xs text-slate-400 italic py-2">No departments available.</p>
                                ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-48 overflow-y-auto p-3 border border-slate-200 rounded-lg bg-slate-50/50">
                                        {departments.map((dept) => {
                                            const isChecked = newUserForm.departmentIds.includes(String(dept.id));
                                            return (
                                                <label
                                                    key={dept.id}
                                                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${
                                                        isChecked
                                                            ? "bg-blue-50 border-blue-400 text-blue-900 font-medium shadow-xs"
                                                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                                    }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isChecked}
                                                        onChange={() => handleToggleDepartment(dept.id)}
                                                        className="w-4 h-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-500"
                                                    />
                                                    <span className="truncate">{dept.department_name}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-6 pt-2">
                            <div className="flex items-center gap-3">
                                <input
                                    id="deviceVerification"
                                    type="checkbox"
                                    checked={newUserForm.deviceVerificationRequired}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, deviceVerificationRequired: e.target.checked })}
                                    className="h-4 w-4 text-[#0056cf] border-slate-300 rounded focus:ring-[#0056cf]"
                                />
                                <label htmlFor="deviceVerification" className="text-sm font-medium text-slate-700">
                                    Require device verification for this user
                                </label>
                            </div>
                            {isEditMode && (
                                <div className="flex items-center gap-3">
                                    <input
                                        id="userAccountActive"
                                        type="checkbox"
                                        checked={newUserForm.active}
                                        onChange={(e) => setNewUserForm({ ...newUserForm, active: e.target.checked })}
                                        className="h-4 w-4 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500"
                                    />
                                    <label htmlFor="userAccountActive" className="text-sm font-medium text-slate-700">
                                        User account is active
                                    </label>
                                </div>
                            )}
                        </div>

                        {/* Company Workspace Access Checkbox Section */}
                        <div className="pt-4 border-t border-slate-200">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                                <div>
                                    <label className="block text-sm font-bold text-slate-800">
                                        Company Workspace Access <span className="text-rose-500">*</span>
                                    </label>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Select the companies this user can access and switch between. By default, the user has access to the current company only.
                                    </p>
                                </div>
                                <span className="inline-flex items-center gap-1.5 self-start sm:self-auto text-xs font-semibold px-2.5 py-1 bg-slate-100 text-slate-600 rounded-md">
                                    <i className="fa-solid fa-building text-[10px] text-blue-500"></i>
                                    <span>{selectedCompanyIds.length} of {companies.length} selected</span>
                                </span>
                            </div>

                            {loadingCompanies ? (
                                <div className="flex items-center gap-2 text-xs text-slate-400 py-3">
                                    <i className="fa-solid fa-circle-notch fa-spin text-blue-500"></i>
                                    <span>Loading available companies...</span>
                                </div>
                            ) : companies.length === 0 ? (
                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
                                    No other companies found in this organization. The user will be assigned to {activeCompanyName}.
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {companies.map((comp) => {
                                        const isSelected = selectedCompanyIds.includes(String(comp.id));
                                        const isCurrent = String(comp.id) === String(activeCompanyId);

                                        return (
                                            <div
                                                key={comp.id}
                                                onClick={() => handleToggleCompany(comp.id)}
                                                className={`flex items-start gap-3 p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
                                                    isSelected
                                                        ? "bg-blue-50/70 border-blue-300 shadow-2xs"
                                                        : "bg-slate-50 border-slate-200 hover:border-slate-300 hover:bg-slate-100/60"
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={() => {}}
                                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer pointer-events-none"
                                                />
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="text-xs font-bold text-slate-800 truncate">
                                                            {comp.name}
                                                        </span>
                                                        {isCurrent && (
                                                            <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.2 bg-blue-100 text-blue-700 rounded border border-blue-200">
                                                                Current
                                                            </span>
                                                        )}
                                                    </div>
                                                    {comp.email ? (
                                                        <p className="text-[11px] text-slate-400 truncate mt-0.5">{comp.email}</p>
                                                    ) : (
                                                        <p className="text-[11px] text-slate-400 truncate mt-0.5">ID: #{comp.id}</p>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                        <div className="pt-4 flex flex-col sm:flex-row gap-3">
                            {isEditMode && (
                                <button
                                    type="button"
                                    onClick={() => navigate("/admin/dashboard")}
                                    className="sm:w-40 flex justify-center py-2.5 px-4 border border-slate-300 rounded-lg text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                            )}
                            <button
                                type="submit"
                                disabled={creatingUser}
                                className="flex-1 flex justify-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-semibold text-white bg-[#0056cf] hover:bg-[#0040a1] focus:ring-2 focus:ring-offset-2 focus:ring-[#0056cf] disabled:opacity-50 transition-colors cursor-pointer"
                            >
                                {creatingUser
                                    ? (isEditMode ? "Saving..." : "Creating...")
                                    : (isEditMode ? "Save User Changes" : "Create User Account")}
                            </button>
                        </div>
                    </form>
                    )}
                </div>
        </div>
    );
}

