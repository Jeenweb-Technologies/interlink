import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { getMyProfile, updateProfile, changePassword } from "../api/authApi";

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
        return {};
    }
};

const formatDateOnly = (val) => {
    if (!val) return "—";
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString();
};

export default function Profile() {
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [savingProfile, setSavingProfile] = useState(false);
    const [savingPassword, setSavingPassword] = useState(false);
    const [mobileError, setMobileError] = useState("");

    const [profileData, setProfileData] = useState(() => readStoredUser());
    const [form, setForm] = useState(() => {
        const u = readStoredUser();
        return {
            name: u.name || "",
            email: u.email || "",
            mob_no: u.mob_no || ""
        };
    });

    const [passwordForm, setPasswordForm] = useState({
        currentPassword: "",
        newPassword: "",
        confirmPassword: ""
    });
    const [showPasswords, setShowPasswords] = useState({
        current: false,
        next: false,
        confirm: false
    });

    const [userTypeName, setUserTypeName] = useState(null);

    useEffect(() => {
        let active = true;

        getMyProfile()
            .then((res) => {
                if (!active || !res.data?.success) return;
                const { profile, permissions, device } = res.data;
                if (profile) {
                    setProfileData(profile);
                    setForm({
                        name: profile.name || "",
                        email: profile.email || "",
                        mob_no: profile.mob_no || ""
                    });
                }
                if (permissions?.userTypeName) {
                    setUserTypeName(permissions.userTypeName);
                }
                try {
                    const latest = readStoredUser();
                    localStorage.setItem(
                        "user",
                        JSON.stringify({
                            ...latest,
                            name: profile?.name ?? latest.name,
                            email: profile?.email ?? latest.email,
                            mob_no: profile?.mob_no ?? latest.mob_no,
                            device_id: device?.device_id ?? null,
                            device_status: device?.device_status ?? null
                        })
                    );
                    window.dispatchEvent(new Event("user-profile-synced"));
                } catch {
                    // Ignore localStorage sync errors
                }
            })
            .catch((error) => {
                if (!active) return;
                console.error("Failed to load profile:", error);
                toast.error(error.response?.data?.message || "Failed to load profile details");
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, []);

    const handleUpdateProfile = async (e) => {
        e.preventDefault();
        const cleanMobile = String(form.mob_no || "").trim();
        if (!/^\d{10}$/.test(cleanMobile)) {
            const msg = "Mobile number must be exactly 10 digits";
            setMobileError(msg);
            toast.error(msg);
            return;
        }
        setMobileError("");
        setSavingProfile(true);
        try {
            const response = await updateProfile({ ...form, mob_no: cleanMobile });
            const updated = response.data?.user || {};
            const latest = readStoredUser();
            const mergedUser = {
                ...latest,
                name: updated.name ?? form.name,
                email: updated.email ?? form.email,
                mob_no: updated.mob_no ?? form.mob_no
            };
            localStorage.setItem("user", JSON.stringify(mergedUser));
            setProfileData((prev) => ({
                ...prev,
                name: mergedUser.name,
                email: mergedUser.email,
                mob_no: mergedUser.mob_no
            }));
            window.dispatchEvent(new Event("user-profile-synced"));
            toast.success("Profile updated successfully");
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to update profile");
        } finally {
            setSavingProfile(false);
        }
    };

    const handleChangePassword = async (e) => {
        e.preventDefault();
        if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
            toast.error("Please fill in all password fields");
            return;
        }
        if (passwordForm.newPassword.length < 6) {
            toast.error("New password must be at least 6 characters long");
            return;
        }
        if (passwordForm.newPassword !== passwordForm.confirmPassword) {
            toast.error("New password and confirmation do not match");
            return;
        }
        if (passwordForm.currentPassword === passwordForm.newPassword) {
            toast.error("New password must be different from your current password");
            return;
        }

        setSavingPassword(true);
        try {
            const res = await changePassword(passwordForm);
            toast.success(res.data?.message || "Password updated successfully");
            setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to update password");
        } finally {
            setSavingPassword(false);
        }
    };

    const roleRaw = String(profileData?.role || "").toLowerCase();
    const isDeveloper = roleRaw === "developer" || roleRaw === "super_admin" || roleRaw === "super admin";
    const dashboardPath = isDeveloper ? "/developer" : "/user/home";

    const initials = (profileData?.name || profileData?.username || "U")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join("");

    return (
        <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
            {/* Top Header & Identity Summary */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="flex items-start sm:items-center gap-4">
                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 text-white font-bold text-xl flex items-center justify-center shadow-sm shrink-0">
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-2xl font-bold text-slate-900 truncate">
                                    {profileData?.name || "Your Profile"}
                                </h1>
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 capitalize">
                                    {profileData?.role || "user"}
                                </span>
                                {(userTypeName || profileData?.user_type_name) && (
                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                        {userTypeName || profileData?.user_type_name}
                                    </span>
                                )}
                            </div>
                            <p className="text-sm text-slate-500 mt-1">
                                @{profileData?.username || "—"}
                                {profileData?.designation ? ` · ${profileData.designation}` : ""}
                                {profileData?.department_name ? ` · ${profileData.department_name}` : ""}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
                                {profileData?.organization_name && (
                                    <span className="inline-flex items-center gap-1.5">
                                        <i className="fa-solid fa-building text-slate-400"></i>
                                        {profileData.organization_name}
                                    </span>
                                )}
                                {profileData?.company_name && (
                                    <span className="inline-flex items-center gap-1.5">
                                        <i className="fa-solid fa-briefcase text-slate-400"></i>
                                        {profileData.company_name}
                                    </span>
                                )}
                                {profileData?.employee_code && (
                                    <span className="inline-flex items-center gap-1.5 font-mono">
                                        <i className="fa-solid fa-id-badge text-slate-400"></i>
                                        {profileData.employee_code}
                                    </span>
                                )}
                                {profileData?.date_of_join && (
                                    <span className="inline-flex items-center gap-1.5">
                                        <i className="fa-solid fa-calendar-check text-slate-400"></i>
                                        Joined {formatDateOnly(profileData.date_of_join)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                        <button
                            type="button"
                            onClick={() => navigate(dashboardPath)}
                            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                        >
                            <i className="fa-solid fa-arrow-left text-xs"></i>
                            <span>Back to Dashboard</span>
                        </button>
                    </div>
                </div>

                {loading && (
                    <div className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-400 flex items-center gap-2">
                        <i className="fa-solid fa-spinner fa-spin text-blue-500"></i>
                        <span>Syncing account and credential details...</span>
                    </div>
                )}
            </div>

            {/* Row 1: Personal Details + Credentials (Password Change) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* 1. Personal Details */}
                <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-7 flex flex-col">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center">
                            <i className="fa-solid fa-user-pen"></i>
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">Personal Details</h2>
                            <p className="text-xs text-slate-500">Update your contact details and account information.</p>
                        </div>
                    </div>

                    <form onSubmit={handleUpdateProfile} className="space-y-4 flex-1 flex flex-col">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                                    Username
                                </label>
                                <input
                                    type="text"
                                    value={profileData?.username || ""}
                                    disabled
                                    className="block w-full px-3 py-2 border border-slate-200 bg-slate-50 text-slate-500 rounded-lg text-sm cursor-not-allowed"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                                    Reporting Manager
                                </label>
                                <input
                                    type="text"
                                    value={profileData?.manager_name || "Not Assigned"}
                                    disabled
                                    className="block w-full px-3 py-2 border border-slate-200 bg-slate-50 text-slate-500 rounded-lg text-sm cursor-not-allowed"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="name">
                                Full Name
                            </label>
                            <input
                                id="name"
                                type="text"
                                required
                                value={form.name}
                                onChange={(e) => setForm({ ...form, name: e.target.value })}
                                className="block w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0056cf] focus:border-[#0056cf] text-sm transition-colors"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="email">
                                Email Address
                            </label>
                            <input
                                id="email"
                                type="email"
                                required
                                value={form.email}
                                onChange={(e) => setForm({ ...form, email: e.target.value })}
                                className="block w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0056cf] focus:border-[#0056cf] text-sm transition-colors"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="mob_no">
                                Mobile Number
                            </label>
                            <input
                                id="mob_no"
                                type="tel"
                                inputMode="numeric"
                                required
                                maxLength={10}
                                pattern="[0-9]{10}"
                                title="Enter a valid 10-digit mobile number"
                                value={form.mob_no}
                                onChange={(e) => {
                                    const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 10);
                                    setForm({ ...form, mob_no: digitsOnly });
                                    if (mobileError && /^\d{10}$/.test(digitsOnly)) {
                                        setMobileError("");
                                    }
                                }}
                                placeholder="Enter 10-digit mobile number"
                                className={`block w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 text-sm transition-colors ${
                                    mobileError
                                        ? "border-rose-400 focus:ring-rose-500 focus:border-rose-500"
                                        : "border-slate-300 focus:ring-[#0056cf] focus:border-[#0056cf]"
                                }`}
                            />
                            {mobileError ? (
                                <p className="mt-1 text-xs text-rose-600">{mobileError}</p>
                            ) : (
                                <p className="mt-1 text-xs text-slate-400">Digits only, exactly 10 digits.</p>
                            )}
                        </div>

                        <div className="pt-3 mt-auto flex justify-end">
                            <button
                                type="submit"
                                disabled={savingProfile}
                                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0056cf] rounded-xl hover:bg-[#0040a1] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#0056cf] transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
                            >
                                {savingProfile ? "Saving..." : "Save Changes"}
                            </button>
                        </div>
                    </form>
                </section>

                {/* 2. Credentials & Security (Password Change) */}
                <section className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-7 flex flex-col">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center">
                            <i className="fa-solid fa-key"></i>
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">Credentials &amp; Password</h2>
                            <p className="text-xs text-slate-500">Change your account password to keep your session secure.</p>
                        </div>
                    </div>

                    <form onSubmit={handleChangePassword} className="space-y-4 flex-1 flex flex-col">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="currentPassword">
                                Current Password
                            </label>
                            <div className="relative">
                                <input
                                    id="currentPassword"
                                    type={showPasswords.current ? "text" : "password"}
                                    required
                                    value={passwordForm.currentPassword}
                                    onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                                    placeholder="Enter current password"
                                    className="block w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0056cf] focus:border-[#0056cf] text-sm transition-colors"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPasswords((p) => ({ ...p, current: !p.current }))}
                                    className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                                    aria-label={showPasswords.current ? "Hide current password" : "Show current password"}
                                >
                                    <i className={`fa-solid ${showPasswords.current ? "fa-eye-slash" : "fa-eye"} text-xs`}></i>
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="newPassword">
                                New Password
                            </label>
                            <div className="relative">
                                <input
                                    id="newPassword"
                                    type={showPasswords.next ? "text" : "password"}
                                    required
                                    minLength={6}
                                    value={passwordForm.newPassword}
                                    onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                                    placeholder="Minimum 6 characters"
                                    className="block w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0056cf] focus:border-[#0056cf] text-sm transition-colors"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPasswords((p) => ({ ...p, next: !p.next }))}
                                    className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                                    aria-label={showPasswords.next ? "Hide new password" : "Show new password"}
                                >
                                    <i className={`fa-solid ${showPasswords.next ? "fa-eye-slash" : "fa-eye"} text-xs`}></i>
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="confirmPassword">
                                Confirm New Password
                            </label>
                            <div className="relative">
                                <input
                                    id="confirmPassword"
                                    type={showPasswords.confirm ? "text" : "password"}
                                    required
                                    minLength={6}
                                    value={passwordForm.confirmPassword}
                                    onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                                    placeholder="Re-enter new password"
                                    className="block w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0056cf] focus:border-[#0056cf] text-sm transition-colors"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPasswords((p) => ({ ...p, confirm: !p.confirm }))}
                                    className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                                    aria-label={showPasswords.confirm ? "Hide confirm password" : "Show confirm password"}
                                >
                                    <i className={`fa-solid ${showPasswords.confirm ? "fa-eye-slash" : "fa-eye"} text-xs`}></i>
                                </button>
                            </div>
                        </div>

                        <div className="pt-3 mt-auto flex justify-end">
                            <button
                                type="submit"
                                disabled={savingPassword}
                                className="px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-slate-900 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
                            >
                                {savingPassword ? "Updating..." : "Update Password"}
                            </button>
                        </div>
                    </form>
                </section>
            </div>
        </div>
    );
}
