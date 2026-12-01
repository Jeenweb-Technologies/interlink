import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import toast from "react-hot-toast";
import { loginUser } from "../api/authApi";
import { getDeviceId } from "../utils/device";
import jwlogo from "../assets/jwLogo.jpeg";

export default function Login() {
    const navigate = useNavigate();
    const [form, setForm] = useState({ username: "", password: "" });
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const handleLogin = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            const deviceId = await getDeviceId();
            const cleanUsername = form.username.trim();
            const response = await loginUser({ ...form, username: cleanUsername, deviceId });

            if (!response.data.success) {
                if (response.data.status === "DEVICE_REGISTRATION_REQUIRED") {
                    navigate("/device-registration", { state: { username: cleanUsername, password: form.password } });
                    return;
                }
                if (response.data.status === "PENDING_APPROVAL") {
                    navigate("/pending-approval");
                    return;
                }
                toast.error(response.data.message || "Login failed");
                return;
            }

            const user = response.data.user;
            const token = response.data.token;
            localStorage.setItem("user", JSON.stringify(user));
            localStorage.setItem("token", token);
            sessionStorage.setItem("loginTime", new Date().toLocaleTimeString());
            window.dispatchEvent(new Event("auth-change"));

            const isDev = user.role === "developer" || user.role === "super_admin" || user.role === "super admin";
            if (isDev) {
                navigate("/developer");
            } else {
                navigate("/user/home");
            }
        } catch (error) {
            if (error.response?.data?.status === "ORG_PENDING_APPROVAL") {
                navigate("/org-pending", {
                    state: {
                        orgName: form.username,
                        email: form.username
                    }
                });
                return;
            } else if (error.response?.data?.status === "DEVICE_MISMATCH") {
                toast.error("Unauthorized device. Contact admin.");
            } else {
                toast.error(
                    error.response?.data?.message ||
                    (error.code === "ERR_NETWORK" ? "Cannot connect to server. Check backend." : error.message) ||
                    "Login failed"
                );
            }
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
                        fill="url(#waveBack)"
                        fillOpacity="0.45"
                    />
                    <path
                        d="M0 175C280 215 540 120 840 155C1100 185 1290 130 1440 150V260H0V175Z"
                        fill="url(#waveFront)"
                        fillOpacity="0.65"
                    />
                    <defs>
                        <linearGradient id="waveBack" x1="0" y1="90" x2="1440" y2="260" gradientUnits="userSpaceOnUse">
                            <stop stopColor="#bfdbfe" />
                            <stop offset="1" stopColor="#c7d2fe" />
                        </linearGradient>
                        <linearGradient id="waveFront" x1="0" y1="130" x2="1440" y2="260" gradientUnits="userSpaceOnUse">
                            <stop stopColor="#93c5fd" />
                            <stop offset="0.5" stopColor="#bfdbfe" />
                            <stop offset="1" stopColor="#a5b4fc" />
                        </linearGradient>
                    </defs>
                </svg>
            </div>

            {/* Top Navigation Strip */}
            <header className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 pt-6 sm:pt-8 flex items-center justify-between">
                <div className="flex items-center gap-2.5 select-none">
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
                </div>

                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/80 backdrop-blur-md border border-slate-200/80 shadow-xs text-xs font-medium text-slate-600">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>System Operational</span>
                </div>
            </header>

            {/* Main Centered Content */}
            <main className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 py-8 flex flex-col lg:flex-row items-center justify-between gap-12 lg:gap-16 my-auto">
                {/* Left Column: Minimal Brand & Greeting */}
                <div className="w-full lg:w-1/2 max-w-lg flex flex-col items-start space-y-7">
                    {/* Conversational Greeting Pills */}
                    <div className="flex flex-col items-start gap-2.5">
                        <div className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/70 shadow-xs text-xs sm:text-sm text-slate-700 font-medium">
                            Hi there, Welcome back <span className="ml-0.5">👋</span>
                        </div>
                        <div className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/70 shadow-xs text-xs sm:text-sm text-slate-600 font-medium">
                            Ready to collaborate &amp; manage your workspace today?
                        </div>
                        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-100/80 border border-blue-200/80 text-xs sm:text-sm text-[#1a56b3] font-semibold">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 shrink-0">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                            <span>Please sign in to verify your identity.</span>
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
                        <p className="text-sm text-slate-500 leading-relaxed max-w-md pt-2">
                            Unify team communication, projects, tasks, attendance, and approvals in one secure workspace.
                        </p>
                    </div>
                </div>

                {/* Right Column: Minimal White Sign In Card */}
                <div className="w-full lg:w-1/2 flex justify-center lg:justify-end">
                    <div className="w-full max-w-[410px] bg-white/95 backdrop-blur-xl rounded-[28px] p-7 sm:p-9 shadow-[0_24px_60px_-15px_rgba(15,45,95,0.12)] border border-white">
                        <div className="mb-6">
                            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                                Sign in to Workspace
                            </h2>
                            <p className="text-xs text-slate-400 mt-1">
                                Enter your credentials to access your Interlink dashboard
                            </p>
                        </div>

                        <form onSubmit={handleLogin} className="space-y-4">
                            {/* Username */}
                            <div className="space-y-1.5">
                                <label
                                    htmlFor="username"
                                    className="block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Username or Staff ID
                                </label>
                                <div className="relative">
                                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none">
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-4 h-4">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                                        </svg>
                                    </span>
                                    <input
                                        id="username"
                                        name="username"
                                        type="text"
                                        required
                                        autoFocus
                                        placeholder="Enter your username"
                                        value={form.username}
                                        onChange={(e) => setForm({ ...form, username: e.target.value })}
                                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                </div>
                            </div>

                            {/* Password */}
                            <div className="space-y-1.5">
                                <label
                                    htmlFor="password"
                                    className="block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Password
                                </label>
                                <div className="relative">
                                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none">
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-4 h-4">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
                                        </svg>
                                    </span>
                                    <input
                                        id="password"
                                        name="password"
                                        type={showPassword ? "text" : "password"}
                                        required
                                        placeholder="Enter your password"
                                        value={form.password}
                                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                                        className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus:border-[#0066e6] focus:ring-2 focus:ring-blue-500/15 focus:bg-white"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                                        tabIndex={-1}
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                    >
                                        {showPassword ? (
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-4 h-4">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88" />
                                            </svg>
                                        ) : (
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-4 h-4">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                                            </svg>
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Sign In Button */}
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
                                        <span>Signing in...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Sign In</span>
                                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                                        </svg>
                                    </>
                                )}
                            </button>
                        </form>

                        {/* Register Link */}
                        <div className="mt-4 text-center">
                            <span className="text-[11px] text-slate-400">
                                New organization?{" "}
                                <Link
                                    to="/register"
                                    className="text-[#0066e6] hover:underline font-semibold"
                                >
                                    Register Workspace
                                </Link>
                            </span>
                        </div>

                        {/* Card Security Footer */}
                        <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-[11px]">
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
