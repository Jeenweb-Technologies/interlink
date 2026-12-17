import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { findWorkspace, loginUser } from "../api/authApi";
import { getDeviceId } from "../utils/device";
import {
    useTenant,
    buildClientTenantUrl,
    getDisplayRootDomain
} from "../context/TenantContext";
import { resolveOrgLogoUrl, normalizeThemeConfig, hexToRgba, darkenHex } from "../utils/orgTheme";

const toHex = (r, g, b) =>
    `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

// Blend a hex colour with white (amount 0..1 = how much white)
function tint(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return toHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
}

// Extract the dominant saturated colour of an image (the logo's brand colour)
function extractLogoColor(url) {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
            try {
                const size = 48;
                const canvas = document.createElement("canvas");
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext("2d", { willReadFrequently: true });
                ctx.drawImage(img, 0, 0, size, size);
                const data = ctx.getImageData(0, 0, size, size).data;
                const buckets = new Map();
                for (let i = 0; i < data.length; i += 4) {
                    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
                    if (a < 200) continue;
                    const max = Math.max(r, g, b), min = Math.min(r, g, b);
                    const sat = max === 0 ? 0 : (max - min) / max;
                    if (sat < 0.25 || max < 40 || min > 225) continue; // skip white/grey/black
                    const key = `${r >> 5},${g >> 5},${b >> 5}`;
                    const e = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0, score: 0 };
                    e.r += r; e.g += g; e.b += b; e.n += 1; e.score += sat;
                    buckets.set(key, e);
                }
                let best = null;
                buckets.forEach((e) => { if (!best || e.score > best.score) best = e; });
                resolve(best ? toHex(best.r / best.n, best.g / best.n, best.b / best.n) : null);
            } catch {
                resolve(null); // canvas tainted (CORS)
            }
        };
        img.onerror = () => resolve(null);
        img.src = url;
    });
}
import WorkspaceNotFound from "./WorkspaceNotFound";
import jwlogo from "../assets/jwLogo.jpeg";
import { InterlinkLogo } from "../components/Sidebar";

export default function Login() {
    const navigate = useNavigate();
    const { loading: tenantLoading, isRootDomain, tenant, notFound, requestedSlug } = useTenant();

    const [form, setForm] = useState({ username: "", password: "" });
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    // Root domain mode: "workspace" (find org subdomain) vs "developer" (platform superadmin sign-in)
    const [rootMode, setRootMode] = useState("workspace");
    const [workspaceSlug, setWorkspaceSlug] = useState("");
    const [findingWorkspace, setFindingWorkspace] = useState(false);

    const rootDomain = getDisplayRootDomain();

    const logoSrc = tenant && !isRootDomain ? resolveOrgLogoUrl(tenant.logo_url) : null;
    const [logoColor, setLogoColor] = useState(null);
    useEffect(() => {
        let cancelled = false;
        setLogoColor(null);
        if (logoSrc) extractLogoColor(logoSrc).then((c) => { if (!cancelled) setLogoColor(c); });
        return () => { cancelled = true; };
    }, [logoSrc]);

    if (tenantLoading) {
        return (
            <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-br from-[#f8fbff] via-[#eef5ff] to-[#e4efff]">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-[#0066e6] border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-xs font-semibold text-slate-500">Loading workspace...</p>
                </div>
            </div>
        );
    }

    if (notFound) {
        return <WorkspaceNotFound requestedSlug={requestedSlug} />;
    }

    const isTenantHost = Boolean(tenant && !isRootDomain);
    const orgTheme = isTenantHost ? normalizeThemeConfig(tenant.theme_config) : null;
    // Brand colour: logo's dominant colour > org theme accent > Interlink blue
    const orgAccent = (isTenantHost && logoColor) || orgTheme?.sidebar?.accent || "#0066e6";
    const brandDark = darkenHex(orgAccent, 0.18);
    const pageStyle = {
        "--brand": orgAccent,
        "--brand-ring": hexToRgba(orgAccent, 0.18),
        background: `linear-gradient(135deg, ${tint(orgAccent, 0.95)} 0%, ${tint(orgAccent, 0.91)} 50%, ${tint(orgAccent, 0.86)} 100%)`,
    };
    const orgLogoUrl = isTenantHost ? resolveOrgLogoUrl(tenant.logo_url) : null;
    const isTenantInactive = isTenantHost && tenant.status && tenant.status !== "approved";

    const handleFindWorkspace = async (e) => {
        e.preventDefault();
        const cleanSlug = workspaceSlug.trim().toLowerCase();
        if (!cleanSlug) {
            toast.error("Please enter your workspace subdomain.");
            return;
        }
        setFindingWorkspace(true);
        try {
            const res = await findWorkspace(cleanSlug);
            if (res.data?.success && res.data.workspace) {
                const ws = res.data.workspace;
                if (ws.status === "pending") {
                    toast.error(`"${ws.name}" is awaiting administrator approval.`);
                } else if (ws.status === "suspended" || ws.status === "rejected") {
                    toast.error(`"${ws.name}" is currently ${ws.status}.`);
                }
                window.location.href = buildClientTenantUrl(ws.slug);
                return;
            }
            toast.error("Workspace not found.");
        } catch (error) {
            toast.error(error.response?.data?.message || `No workspace found for "${cleanSlug}".`);
        } finally {
            setFindingWorkspace(false);
        }
    };

    const handleLogin = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            const deviceId = await getDeviceId();
            const cleanUsername = form.username.trim();
            const payload = {
                ...form,
                username: cleanUsername,
                deviceId,
                ...(isRootDomain ? { portal: "developer" } : {})
            };
            const response = await loginUser(payload);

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
                        orgName: tenant?.name || form.username,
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
        <div style={pageStyle} className="min-h-screen w-full flex flex-col justify-between font-sans antialiased text-slate-800 relative overflow-hidden">
            {/* Soft Ambient Sky Glows */}
            <div className="absolute -top-32 -right-24 w-[520px] h-[520px] rounded-full blur-[120px] pointer-events-none" style={{ backgroundColor: hexToRgba(orgAccent, 0.25) }} />
            <div className="absolute top-1/3 -left-32 w-[420px] h-[420px] rounded-full blur-[110px] pointer-events-none" style={{ backgroundColor: hexToRgba(orgAccent, 0.18) }} />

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
                            <stop stopColor={tint(orgAccent, 0.7)} />
                            <stop offset="1" stopColor={tint(orgAccent, 0.55)} />
                        </linearGradient>
                        <linearGradient id="waveFront" x1="0" y1="130" x2="1440" y2="260" gradientUnits="userSpaceOnUse">
                            <stop stopColor={tint(orgAccent, 0.5)} />
                            <stop offset="0.5" stopColor={tint(orgAccent, 0.7)} />
                            <stop offset="1" stopColor={tint(orgAccent, 0.4)} />
                        </linearGradient>
                    </defs>
                </svg>
            </div>

            {/* Main Centered Content */}
            <main className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 py-8 flex flex-col lg:flex-row items-center justify-between gap-12 lg:gap-16 my-auto">
                {/* Left Column: Organization or Platform Brand & Greeting */}
                <div className="w-full lg:w-1/2 max-w-lg flex flex-col items-start space-y-6">
                    {/* Brand Logo & Name */}
                    {isTenantHost ? (
                        <div className="flex items-center gap-3.5">
                            {orgLogoUrl ? (
                                <img
                                    src={orgLogoUrl}
                                    alt={tenant.name}
                                    className="h-12 w-12 rounded-2xl object-contain bg-white p-1.5 shadow-sm border border-slate-200/70"
                                />
                            ) : (
                                <div
                                    className="h-12 w-12 rounded-2xl flex items-center justify-center text-white font-black text-xl shadow-sm"
                                    style={{ backgroundColor: orgAccent }}
                                >
                                    {tenant.name?.[0]?.toUpperCase() || "I"}
                                </div>
                            )}
                            <div>
                                <div className="text-lg font-extrabold text-slate-900 leading-tight">{tenant.name}</div>
                                <div className="text-xs font-mono text-slate-500">
                                    {tenant.slug}.{rootDomain}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <InterlinkLogo size="md" />
                    )}

                    {/* Conversational Greeting Pills */}
                    <div className="flex flex-col items-start gap-2.5">
                        <div className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/70 shadow-xs text-xs sm:text-sm text-slate-700 font-medium">
                            {isTenantHost ? `Welcome to ${tenant.name}` : "Hi there, Welcome back"}{" "}
                            <span className="ml-0.5">👋</span>
                        </div>
                        <div className="px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/70 shadow-xs text-xs sm:text-sm text-slate-600 font-medium">
                            {isTenantHost
                                ? "Sign in to access your organization's private workspace"
                                : "Ready to collaborate & manage your workspace today?"}
                        </div>
                        <div
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs sm:text-sm font-semibold"
                            style={{
                                backgroundColor: hexToRgba(orgAccent, 0.12),
                                borderColor: hexToRgba(orgAccent, 0.25),
                                color: brandDark
                            }}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 shrink-0">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                            <span>
                                {isTenantHost
                                    ? `Dedicated portal for ${tenant.slug}.${rootDomain}`
                                    : "Please select your workspace or sign in."}
                            </span>
                        </div>
                    </div>

                    {/* Hero Brand Wordmark */}
                    <div className="space-y-3 pt-1">
                        {isTenantHost ? (
                            <>
                                <div className="text-[11px] font-bold uppercase tracking-[0.28em] text-slate-400">
                                    Organization Portal
                                </div>
                                <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-slate-900 leading-tight">
                                    {tenant.name}
                                </h1>
                                <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-slate-400">
                                    Powered by Interlink
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="text-[11px] font-bold uppercase tracking-[0.28em] text-slate-400">
                                    The
                                </div>
                                <h1 className="text-5xl sm:text-6xl font-black tracking-tight text-slate-900 leading-none">
                                    inter<span style={{ color: orgAccent }}>link</span>
                                </h1>
                                <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-slate-400">
                                    Enterprise Workspace
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {/* Right Column: Card */}
                <div className="w-full lg:w-1/2 flex justify-center lg:justify-end">
                    <div className="w-full max-w-[410px] bg-white/95 backdrop-blur-xl rounded-[28px] p-7 sm:p-9 shadow-[0_24px_60px_-15px_rgba(15,45,95,0.12)] border border-white">
                        {/* Root Domain Mode Switcher */}
                        {!isTenantHost && (
                            <div className="flex p-1 mb-5 rounded-xl bg-slate-100 border border-slate-200/70">
                                <button
                                    type="button"
                                    onClick={() => setRootMode("workspace")}
                                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        rootMode === "workspace"
                                            ? "bg-white text-slate-900 shadow-xs"
                                            : "text-slate-500 hover:text-slate-700"
                                    }`}
                                >
                                    Find Workspace
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRootMode("developer")}
                                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        rootMode === "developer"
                                            ? "bg-white text-slate-900 shadow-xs"
                                            : "text-slate-500 hover:text-slate-700"
                                    }`}
                                >
                                    Platform Admin
                                </button>
                            </div>
                        )}

                        {isTenantInactive ? (
                            <div className="py-4 text-center space-y-3">
                                <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                                    <i className="fa-solid fa-triangle-exclamation text-lg"></i>
                                </div>
                                <h2 className="text-lg font-bold text-slate-900">
                                    {tenant.status === "suspended"
                                        ? "Workspace Suspended"
                                        : tenant.status === "rejected"
                                        ? "Workspace Declined"
                                        : "Awaiting Approval"}
                                </h2>
                                <p className="text-xs text-slate-500 leading-relaxed">
                                    {tenant.status === "suspended"
                                        ? `Access to "${tenant.name}" is currently suspended by the platform administrator.`
                                        : tenant.status === "rejected"
                                        ? `The workspace "${tenant.name}" is not active.`
                                        : `"${tenant.name}" is awaiting developer approval before users can sign in.`}
                                </p>
                                <a
                                    href={buildClientTenantUrl(null)}
                                    className="inline-block mt-2 text-xs font-semibold text-[#0066e6] hover:underline"
                                >
                                    Return to {rootDomain}
                                </a>
                            </div>
                        ) : !isTenantHost && rootMode === "workspace" ? (
                            /* Root Domain: Find Your Workspace Form */
                            <div>
                                <div className="mb-6">
                                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                                        Enter your workspace
                                    </h2>
                                    <p className="text-xs text-slate-400 mt-1">
                                        Sign in via your organization&apos;s dedicated subdomain URL
                                    </p>
                                </div>

                                <form onSubmit={handleFindWorkspace} className="space-y-4">
                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="workspace-slug"
                                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                                        >
                                            Workspace Subdomain
                                        </label>
                                        <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50/70 focus-within:border-[var(--brand)] focus-within:ring-2 focus-within:ring-[color:var(--brand-ring)] focus-within:bg-white transition-all overflow-hidden">
                                            <input
                                                id="workspace-slug"
                                                type="text"
                                                required
                                                autoFocus
                                                placeholder="acme"
                                                value={workspaceSlug}
                                                onChange={(e) =>
                                                    setWorkspaceSlug(
                                                        e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                                                    )
                                                }
                                                className="flex-1 min-w-0 px-3.5 py-2.5 bg-transparent text-slate-800 text-sm font-semibold outline-none placeholder:text-slate-400"
                                            />
                                            <span className="pr-3.5 text-xs font-mono text-slate-400 select-none shrink-0">
                                                .{rootDomain}
                                            </span>
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={findingWorkspace}
                                        style={{ background: `linear-gradient(90deg, ${orgAccent}, ${brandDark})`, boxShadow: `0 10px 20px -5px ${hexToRgba(orgAccent, 0.35)}` }}
                                        className="w-full py-2.5 mt-1 rounded-xl text-white text-sm font-semibold transition-all duration-200 hover:opacity-95 flex justify-center items-center gap-2 cursor-pointer disabled:opacity-70"
                                    >
                                        {findingWorkspace ? "Locating workspace..." : "Continue to Workspace"}
                                    </button>
                                </form>

                                <div className="mt-4 text-center">
                                    <span className="text-[11px] text-slate-400">
                                        Need a workspace? Contact your{" "}
                                        <span className="font-semibold text-slate-600">platform developer</span>{" "}
                                        to provision your organization.
                                    </span>
                                </div>
                            </div>
                        ) : (
                            /* Tenant Subdomain Org Login OR Root Domain Developer Login */
                            <div>
                                <div className="mb-6">
                                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                                        {isTenantHost ? `Sign in to ${tenant.name}` : "Platform Admin Sign In"}
                                    </h2>
                                    <p className="text-xs text-slate-400 mt-1">
                                        {isTenantHost
                                            ? `Enter your ${tenant.name} credentials to continue`
                                            : "Sign in with your platform developer account"}
                                    </p>
                                </div>

                                <form onSubmit={handleLogin} className="space-y-4">
                                    {/* Username */}
                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="username"
                                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-500"
                                        >
                                            Username or Email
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
                                                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus-within:border-[var(--brand)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[color:var(--brand-ring)] focus:bg-white"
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
                                                className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800 text-sm outline-none transition-all duration-200 placeholder:text-slate-400 focus-within:border-[var(--brand)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[color:var(--brand-ring)] focus:bg-white"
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
                                        style={{ background: `linear-gradient(90deg, ${orgAccent}, ${brandDark})`, boxShadow: `0 10px 20px -5px ${hexToRgba(orgAccent, 0.35)}` }}
                                        className="w-full py-2.5 mt-1 rounded-xl text-white text-sm font-semibold transition-all duration-200 hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-[color:var(--brand)] focus:ring-offset-2 disabled:opacity-70 disabled:cursor-not-allowed flex justify-center items-center gap-2 cursor-pointer"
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

                            </div>
                        )}

                        {/* Card Security Footer */}
                        <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">Protected by Hardware Auth</span>
                            <span className="font-semibold" style={{ color: orgAccent }}>
                                {isTenantHost ? tenant.name : "Enterprise Edition"}
                            </span>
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
