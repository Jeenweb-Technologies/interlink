import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import toast from "react-hot-toast";
import { registerOrganization } from "../api/authApi";
import jwlogo from "../assets/jwLogo.jpeg";

export default function RegisterOrg() {
    const navigate = useNavigate();
    const [form, setForm] = useState({
        orgName: "",
        companyName: "",
        name: "",
        email: "",
        mob_no: "",
        password: "",
        confirmPassword: ""
    });
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const handleChange = (e) => {
        setForm({ ...form, [e.target.name]: e.target.value });
    };

    const handleRegister = async (e) => {
        e.preventDefault();

        if (!form.orgName.trim() || !form.name.trim() || !form.email.trim() || !form.password) {
            toast.error("Please fill in all required fields.");
            return;
        }

        if (form.password.length < 6) {
            toast.error("Password must be at least 6 characters long.");
            return;
        }

        if (form.password !== form.confirmPassword) {
            toast.error("Passwords do not match.");
            return;
        }

        setLoading(true);
        try {
            const payload = {
                orgName: form.orgName.trim(),
                companyName: form.companyName.trim() || `${form.orgName.trim()} Main`,
                name: form.name.trim(),
                email: form.email.trim(),
                mob_no: form.mob_no.trim() || null,
                password: form.password
            };

            const response = await registerOrganization(payload);

            if (response.data.success) {
                toast.success(response.data.message || "Registration submitted!");

                if (response.data.status === "PENDING_APPROVAL") {
                    navigate("/org-pending", {
                        state: {
                            orgName: form.orgName.trim(),
                            email: form.email.trim()
                        }
                    });
                    return;
                }

                // If token returned, log them in automatically
                if (response.data.token && response.data.user) {
                    localStorage.setItem("user", JSON.stringify(response.data.user));
                    localStorage.setItem("token", response.data.token);
                    sessionStorage.setItem("loginTime", new Date().toLocaleTimeString());
                    window.dispatchEvent(new Event("auth-change"));
                    navigate("/user/home");
                } else {
                    navigate("/");
                }
            } else {
                toast.error(response.data.message || "Registration failed.");
            }
        } catch (error) {
            console.error("Registration error:", error);
            toast.error(
                error.response?.data?.message ||
                (error.code === "ERR_NETWORK" ? "Cannot connect to server. Check backend." : error.message) ||
                "Registration failed."
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen w-full flex flex-col justify-between bg-gradient-to-br from-[#f8fbff] via-[#eef5ff] to-[#e4efff] font-sans antialiased text-slate-800 relative overflow-hidden">
            {/* Soft Ambient Sky Glows */}
            <div className="absolute -top-32 -right-24 w-[520px] h-[520px] rounded-full bg-blue-200/35 blur-[120px] pointer-events-none" />
            <div className="absolute top-1/3 -left-32 w-[420px] h-[420px] rounded-full bg-sky-200/30 blur-[110px] pointer-events-none" />

            {/* Bottom Layered Wave Decoration */}
            <div className="absolute inset-x-0 bottom-0 pointer-events-none select-none z-0 overflow-hidden leading-none">
                <svg
                    viewBox="0 0 1440 260"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-full h-36 sm:h-48 md:h-56 object-cover"
                    preserveAspectRatio="none"
                >
                    <path
                        d="M0 135C220 90 420 185 720 145C1020 105 1240 45 1440 95V260H0V135Z"
                        fill="url(#regWaveBack)"
                        fillOpacity="0.45"
                    />
                    <path
                        d="M0 175C280 215 540 120 840 155C1100 185 1290 130 1440 150V260H0V175Z"
                        fill="url(#regWaveFront)"
                        fillOpacity="0.65"
                    />
                    <defs>
                        <linearGradient id="regWaveBack" x1="0" y1="90" x2="1440" y2="260" gradientUnits="userSpaceOnUse">
                            <stop stopColor="#bfdbfe" />
                            <stop offset="1" stopColor="#c7d2fe" />
                        </linearGradient>
                        <linearGradient id="regWaveFront" x1="0" y1="130" x2="1440" y2="260" gradientUnits="userSpaceOnUse">
                            <stop stopColor="#93c5fd" />
                            <stop offset="0.5" stopColor="#bfdbfe" />
                            <stop offset="1" stopColor="#a5b4fc" />
                        </linearGradient>
                    </defs>
                </svg>
            </div>

            {/* Top Navigation Strip */}
            <header className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 pt-6 sm:pt-8 flex items-center justify-between">
                <Link to="/" className="flex items-center gap-2.5 select-none">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#0056cf] to-[#0284c7] flex items-center justify-center shadow-md shadow-blue-600/25">
                        <svg viewBox="0 0 36 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-5 h-5">
                            <path
                                d="M18 12 C14 6 6 6 6 12 C6 18 14 18 18 12 C22 6 30 6 30 12 C30 18 22 18 18 12 Z"
                                stroke="#ffffff"
                                strokeWidth="3.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                            <circle cx="18" cy="12" r="1.5" fill="#bae6fd" />
                        </svg>
                    </div>
                    <span className="text-xl font-black tracking-tight text-slate-900">
                        inter<span className="text-[#0066e6]">link</span>
                    </span>
                </Link>

                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/80 backdrop-blur-md border border-slate-200/80 shadow-xs text-xs font-medium text-slate-600">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>System Operational</span>
                </div>
            </header>

            {/* Main Centered Content */}
            <main className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 py-8 flex flex-col lg:flex-row items-center justify-between gap-10 lg:gap-14 my-auto">
                {/* Left Column: Minimal Brand & Onboarding Intro */}
                <div className="w-full lg:w-5/12 max-w-md flex flex-col items-start space-y-6">
                    {/* Conversational Greeting Pills */}
                    <div className="flex flex-col items-start gap-2.5">
                        <div className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/70 shadow-xs text-xs sm:text-sm text-slate-700 font-medium">
                            Launch your workspace in minutes 🚀
                        </div>
                        <div className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/70 shadow-xs text-xs sm:text-sm text-slate-600 font-medium">
                            One organization, multiple companies &amp; teams.
                        </div>
                        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-100/80 border border-blue-200/80 text-xs sm:text-sm text-[#1a56b3] font-semibold">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 shrink-0">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                            <span>Multi-tenant enterprise workspace ready.</span>
                        </div>
                    </div>

                    {/* Hero Brand Wordmark */}
                    <div className="space-y-3 pt-1">
                        <div className="text-[11px] font-bold uppercase tracking-[0.28em] text-slate-400">
                            The
                        </div>
                        <h1 className="text-5xl sm:text-6xl font-black tracking-tight text-slate-900 leading-none">
                            inter<span className="text-[#0066e6]">link</span>
                        </h1>
                        <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-slate-400">
                            Enterprise Workspace
                        </div>
                        <p className="text-sm text-slate-500 leading-relaxed max-w-sm pt-2">
                            Register your organization and primary administrator account to manage subsidiaries, projects, messaging, and teams under one roof.
                        </p>
                    </div>
                </div>

                {/* Right Column: Clean White Registration Card */}
                <div className="w-full lg:w-7/12 flex justify-center lg:justify-end">
                    <div className="w-full max-w-[490px] bg-white/95 backdrop-blur-xl rounded-[28px] p-6 sm:p-8 shadow-[0_24px_60px_-15px_rgba(15,45,95,0.12)] border border-white">
                        <div className="mb-5">
                            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                                Register Organization
                            </h2>
                            <p className="text-xs text-slate-400 mt-1">
                                Create your parent organization and primary workspace
                            </p>
                        </div>

                        <form onSubmit={handleRegister} className="space-y-3.5">
                            {/* Organization & Company Setup */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Organization Name <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        name="orgName"
                                        value={form.orgName}
                                        onChange={handleChange}
                                        required
                                        autoFocus
                                        placeholder="e.g. Acme Group"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Primary Company Name
                                    </label>
                                    <input
                                        type="text"
                                        name="companyName"
                                        value={form.companyName}
                                        onChange={handleChange}
                                        placeholder="e.g. Acme Tech (optional)"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>
                            </div>

                            {/* Admin Full Name & Mobile */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Admin Full Name <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        name="name"
                                        value={form.name}
                                        onChange={handleChange}
                                        required
                                        placeholder="John Doe"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Phone / Mobile
                                    </label>
                                    <input
                                        type="tel"
                                        name="mob_no"
                                        value={form.mob_no}
                                        onChange={handleChange}
                                        placeholder="+91 98244 00000"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>
                            </div>

                            {/* Work Email */}
                            <div className="space-y-1">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    Work Email Address <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="email"
                                    name="email"
                                    value={form.email}
                                    onChange={handleChange}
                                    required
                                    placeholder="admin@acmegroup.com"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                />
                            </div>

                            {/* Passwords */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Password <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        name="password"
                                        value={form.password}
                                        onChange={handleChange}
                                        required
                                        placeholder="Min. 6 characters"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        Confirm Password <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        name="confirmPassword"
                                        value={form.confirmPassword}
                                        onChange={handleChange}
                                        required
                                        placeholder="Repeat password"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-xs sm:text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>
                            </div>

                            {/* Show Password Toggle */}
                            <div className="flex items-center justify-between pt-0.5">
                                <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-500 select-none">
                                    <input
                                        type="checkbox"
                                        checked={showPassword}
                                        onChange={() => setShowPassword(!showPassword)}
                                        className="rounded border-slate-300 text-[#0066e6] focus:ring-[#0066e6]"
                                    />
                                    <span>Show password</span>
                                </label>
                            </div>

                            {/* Submit Button */}
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full py-2.5 mt-1 rounded-xl text-white text-sm font-semibold transition-all duration-200 bg-gradient-to-r from-[#0056cf] to-[#0284c7] hover:from-[#004ab5] hover:to-[#0273b0] shadow-lg shadow-blue-600/25 hover:shadow-blue-600/35 focus:outline-none focus:ring-2 focus:ring-[#0066e6] focus:ring-offset-2 disabled:opacity-70 disabled:cursor-not-allowed flex justify-center items-center gap-2 cursor-pointer"
                            >
                                {loading ? (
                                    <>
                                        <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                        </svg>
                                        <span>Creating Workspace...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Create Organization &amp; Workspace</span>
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                        </svg>
                                    </>
                                )}
                            </button>
                        </form>

                        {/* Sign In Link */}
                        <div className="mt-4 text-center">
                            <span className="text-[11px] text-slate-400">
                                Already have an organization?{" "}
                                <Link to="/" className="text-[#0066e6] hover:underline font-semibold">
                                    Sign In here
                                </Link>
                            </span>
                        </div>

                        {/* Card Security Footer */}
                        <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">Protected by Hardware Auth</span>
                            <span className="font-semibold text-[#0066e6]">Enterprise Edition</span>
                        </div>
                    </div>
                </div>
            </main>

            {/* Bottom Footer Bar */}
            <footer className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 pb-5 pt-2 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-600">
                <div className="flex items-center gap-2">
                    <span className="text-slate-500">Powered by</span>
                    <img src={jwlogo} alt="Jeenweb" className="h-6 w-auto rounded bg-white/90 px-1.5 py-0.5 shadow-2xs" />
                </div>
                <div className="flex items-center gap-2 text-slate-500">
                    <span>
                        Helpdesk:{" "}
                        <a href="tel:9824466017" className="font-medium text-slate-700 hover:text-[#0066e6]">
                            +91 98244 66017
                        </a>
                    </span>
                    <span className="text-slate-300">&bull;</span>
                    <a href="mailto:info@jeenweb.com" className="font-medium text-slate-700 hover:text-[#0066e6]">
                        info@jeenweb.com
                    </a>
                </div>
            </footer>
        </div>
    );
}
