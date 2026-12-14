import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { getPageTitle } from "./navigationConfig";
import interlinkLogoImg from "../../assets/myInterlink (1).png";
import interlinkFaviconImg from "../../assets/myInterlink (2).png";

// ─── Self-Contained Interlink Logo (Light Mode & Dark Mode Support) ────────────
export function InterlinkLogo({
    size = "md",
    showText = true,
    light = false,
    className = "",
    subtitle = null,
}) {
    const sizes = {
        sm: { logo: "h-7 w-[132px]", mark: "w-8 h-8" },
        md: { logo: "h-8 w-[148px] sm:w-[164px]", mark: "w-10 h-10" },
        lg: { logo: "h-11 w-[220px]", mark: "w-12 h-12" },
        xl: { logo: "h-14 w-[280px]", mark: "w-16 h-16" },
    };

    const s = sizes[size] || sizes.md;

    return (
        <div className={`inline-flex flex-col select-none ${className}`}>
            {showText ? (
                <div className={light ? "bg-white/95 rounded-2xl px-3.5 py-1.5 shadow-sm inline-flex items-center justify-center" : "inline-flex items-center"}>
                    <div className={`relative ${s.logo} shrink-0 overflow-hidden flex items-center justify-center transition-transform duration-300 hover:scale-[1.02]`}>
                        <img
                            src={interlinkLogoImg}
                            alt="MyInterlink"
                            className="w-full h-full object-cover object-center scale-[1.12]"
                        />
                    </div>
                </div>
            ) : (
                <div className={`relative ${s.mark} shrink-0 overflow-hidden rounded-xl flex items-center justify-center transition-transform duration-300 hover:scale-105`}>
                    <img
                        src={interlinkFaviconImg}
                        alt="MyInterlink"
                        className="w-full h-full object-cover object-center scale-[1.75]"
                    />
                </div>
            )}

            {subtitle && (
                <span className="text-[9px] font-bold tracking-[0.2em] text-slate-400 uppercase mt-1">
                    {subtitle}
                </span>
            )}
        </div>
    );
}

/**
 * Center-column TopBar (sits cleanly between LeftRail and RightRail).
 * Organization switcher has been moved to RightRail.
 * Search bar triggers the big centered SearchModal.
 */
export default function TopBar({
    onMenuClick = () => {},
    onRightMenuClick = () => {},
    onOpenSearch = () => {},
    onLogout = () => {},
    unreadNotifCount = 0,
    user: userProp,
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const user = userProp || JSON.parse(localStorage.getItem("user") || "{}");
    const isDeveloper = user.role === "super_admin" || user.role === "super admin" || user.role === "developer";

    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const profileRef = useRef(null);

    const pageInfo = getPageTitle(location.pathname);

    useEffect(() => {
        if (location.pathname.startsWith("/chat")) return;
        document.title = pageInfo.title
            ? `${pageInfo.title} - Interlink`
            : "Interlink - Enterprise Collaboration Suite";
    }, [location.pathname, pageInfo.title]);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (profileRef.current && !profileRef.current.contains(e.target)) {
                setIsProfileOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const getDisplayRole = (role) => {
        if (!role) return "Administrator";
        if (role === "admin" || role === "super admin") return "Administrator";
        return role.charAt(0).toUpperCase() + role.slice(1);
    };

    return (
        <header className="h-14 w-full bg-white/95 backdrop-blur-sm border-b border-slate-200/90 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 z-30 shrink-0 select-none">
            {/* Left Area: Mobile Drawer Toggle + Logo + Current Page Context */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
                <button
                    type="button"
                    onClick={onMenuClick}
                    className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Open navigation"
                >
                    <i className="fa-solid fa-bars text-base"></i>
                </button>

                <div
                    onClick={() => navigate(isDeveloper ? "/developer" : "/user/home")}
                    className="cursor-pointer transition-opacity hover:opacity-90 flex items-center gap-2 shrink-0"
                    title={isDeveloper ? "Developer Platform Console" : "Interlink Workspace"}
                >
                    <InterlinkLogo size="sm" light={false} />
                </div>

                <div className="hidden xl:flex items-center gap-2 pl-2 border-l border-slate-200 min-w-0">
                    <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider shrink-0">
                        {pageInfo.category}
                    </span>
                    <span className="text-slate-300 text-xs">/</span>
                    <span className="text-xs font-bold text-slate-700 truncate max-w-[190px]">
                        {pageInfo.title}
                    </span>
                </div>
            </div>

            {/* Center Area: Search Trigger Pill (opens Big SearchModal) */}
            <div className="flex-1 max-w-xl mx-1 sm:mx-4">
                <button
                    type="button"
                    onClick={onOpenSearch}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/80 hover:border-blue-300 rounded-full transition-all duration-150 cursor-pointer group text-left"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <i className="fa-solid fa-magnifying-glass text-xs text-slate-400 group-hover:text-blue-600 transition-colors shrink-0"></i>
                        <span className="text-xs sm:text-sm text-slate-400 group-hover:text-slate-600 truncate">
                            Search projects, tasks, people, docs...
                        </span>
                    </div>
                    <kbd className="hidden sm:inline-flex items-center shrink-0 whitespace-nowrap px-2 py-0.5 text-[10px] font-semibold text-slate-400 bg-white border border-slate-200 rounded-md shadow-2xs">
                        Ctrl + K
                    </kbd>
                </button>
            </div>

            {/* Right Area: Mobile Utilities Toggle + User Profile (Org switcher moved to RightRail) */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <button
                    type="button"
                    onClick={onRightMenuClick}
                    className="lg:hidden relative p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                    title="Organization & Utilities"
                >
                    <i className="fa-regular fa-bell text-base"></i>
                    {unreadNotifCount > 0 && (
                        <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500"></span>
                    )}
                </button>

                <div className="relative" ref={profileRef}>
                    <button
                        type="button"
                        onClick={() => setIsProfileOpen((v) => !v)}
                        className="flex items-center gap-2 p-1 sm:px-2 py-1 rounded-full sm:rounded-xl hover:bg-slate-100 transition-all cursor-pointer focus:outline-none"
                    >
                        <div className="w-8 h-8 rounded-full ring-2 ring-slate-200 overflow-hidden bg-gradient-to-tr from-[#0056cf] to-sky-400 text-white flex items-center justify-center font-bold text-xs shadow-2xs shrink-0">
                            {user.avatar ? (
                                <img src={user.avatar} alt={user.name} className="w-full h-full object-cover" />
                            ) : (
                                <span>{user.name ? user.name[0].toUpperCase() : "U"}</span>
                            )}
                        </div>

                        <div className="hidden sm:flex flex-col text-left leading-tight">
                            <span className="text-xs font-bold text-slate-800 truncate max-w-[120px]">
                                {user.name || "User"}
                            </span>
                            <div className="flex items-center gap-1 text-[10px] text-slate-500">
                                <span>{getDisplayRole(user.role)}</span>
                                <i className={`fa-solid fa-chevron-down text-[8px] text-slate-400 transition-transform ${isProfileOpen ? "rotate-180" : ""}`}></i>
                            </div>
                        </div>
                    </button>

                    {isProfileOpen && (
                        <div className="absolute right-0 top-full mt-2 w-56 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-50 origin-top-right animate-in fade-in slide-in-from-top-2 duration-150">
                            <div className="px-4 py-2.5 border-b border-slate-100">
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Signed in as</p>
                                <p className="text-sm font-bold text-slate-800 truncate mt-0.5">{user.name || "User"}</p>
                                {user.email && (
                                    <p className="text-xs text-slate-500 truncate mt-0.5">{user.email}</p>
                                )}
                            </div>

                            <div className="p-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        navigate("/profile");
                                        setIsProfileOpen(false);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 text-xs font-semibold transition-all cursor-pointer text-left"
                                >
                                    <i className="fa-regular fa-user text-slate-400 text-sm w-4"></i>
                                    <span>Account Profile</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsProfileOpen(false);
                                        onLogout();
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 text-xs font-semibold transition-all cursor-pointer text-left mt-0.5"
                                >
                                    <i className="fa-solid fa-arrow-right-from-bracket text-red-500 text-sm w-4"></i>
                                    <span>Sign Out</span>
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}
