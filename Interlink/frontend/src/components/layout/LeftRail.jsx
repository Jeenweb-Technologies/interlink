import { useState, useRef, useEffect } from "react";
import { useLocation } from "react-router-dom";
import ModuleHoverFlyout, { useHoverFlyout } from "./ModuleHoverFlyout";

/**
 * Fixed, non-collapsible, non-scrolling Left Navigation Rail.
 * Shows + Quick Add, Search Modal trigger, icon-above-label primary modules,
 * 3x3 Apps Launcher trigger, and bottom User Avatar.
 */
export default function LeftRail({
    isMobileOpen = false,
    onMobileClose = () => {},
    user = {},
    primaryModules = [],
    quickActions = [],
    hoverFlyouts = {},
    hasAppsMenu = false,
    isAppsActive = false,
    isAppsOpen = false,
    onOpenApps = () => {},
    onOpenSearch = () => {},
    onNavigate = () => {},
    onLogout = () => {},
}) {
    const location = useLocation();
    const [quickAddOpen, setQuickAddOpen] = useState(false);
    const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
    const quickAddRef = useRef(null);
    const avatarRef = useRef(null);
    const {
        activeFlyout,
        flyoutConfig,
        openForElement,
        scheduleClose,
        cancelClose,
        closeNow,
    } = useHoverFlyout(hoverFlyouts);

    useEffect(() => {
        const handleOutside = (e) => {
            if (quickAddRef.current && !quickAddRef.current.contains(e.target)) {
                setQuickAddOpen(false);
            }
            if (avatarRef.current && !avatarRef.current.contains(e.target)) {
                setAvatarMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        return () => document.removeEventListener("mousedown", handleOutside);
    }, []);

    const initials = (user.name || "U")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join("");

    const handleNav = (path) => {
        closeNow();
        onNavigate(path);
        onMobileClose();
    };

    return (
        <>
            {/* Mobile backdrop */}
            {isMobileOpen && (
                <div
                    onClick={onMobileClose}
                    className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] z-40 lg:hidden"
                    aria-hidden="true"
                />
            )}

            <aside
                style={{ backgroundColor: "var(--org-rail-left-bg, #071328)" }}
                className={`fixed lg:static inset-y-0 left-0 z-50 lg:z-20 w-[72px] h-full border-r border-white/10 text-slate-300 flex flex-col items-center justify-between py-2.5 select-none shrink-0 overflow-visible transition-transform duration-200 ease-out ${
                    isMobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
                }`}
            >
                {/* Top Action Cluster: + Quick Add & Search Modal Trigger */}
                <div className="flex flex-col items-center gap-2 shrink-0 w-full px-1.5">
                    {quickActions.length > 0 && (
                        <div className="relative flex justify-center w-full" ref={quickAddRef}>
                            <button
                                type="button"
                                onClick={() => setQuickAddOpen((v) => !v)}
                                title="Quick Create"
                                style={{ backgroundColor: "var(--org-rail-accent, #2563EB)" }}
                                className="w-9 h-9 rounded-full hover:brightness-110 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer"
                            >
                                <i className={`fa-solid fa-plus text-sm transition-transform duration-150 ${quickAddOpen ? "rotate-45" : ""}`}></i>
                            </button>

                            {quickAddOpen && (
                                <div className="fixed lg:absolute left-[78px] top-2.5 lg:top-0 w-64 bg-white border border-slate-200 rounded-2xl shadow-2xl p-2 z-[70] animate-in fade-in slide-in-from-left-1 duration-150">
                                    <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1">
                                        Quick Create
                                    </div>
                                    <div className="space-y-0.5">
                                        {quickActions.map((action) => (
                                            <button
                                                key={action.id}
                                                type="button"
                                                onClick={() => {
                                                    setQuickAddOpen(false);
                                                    handleNav(action.path);
                                                }}
                                                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-slate-50 text-left transition-colors cursor-pointer group"
                                            >
                                                <i className={`${action.icon} text-sm w-4 text-center shrink-0`}></i>
                                                <div className="min-w-0">
                                                    <span className="text-xs font-semibold text-slate-800 group-hover:text-blue-700 block truncate">
                                                        {action.title}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 block truncate">
                                                        {action.subtitle}
                                                    </span>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={() => {
                            onMobileClose();
                            onOpenSearch();
                        }}
                        title="Universal Search (Ctrl + K)"
                        style={{ color: "var(--org-rail-left-icon, #CBD5E1)" }}
                        className="w-9 h-9 rounded-full bg-slate-800/75 hover:bg-slate-700/80 hover:brightness-110 border border-slate-700/60 flex items-center justify-center transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-magnifying-glass text-xs"></i>
                    </button>
                </div>

                {/* Middle Navigation Stack: Icon + Label Below */}
                <nav
                    aria-label="Primary navigation"
                    className="flex-1 w-full flex flex-col items-center justify-start gap-1 py-2 px-1 overflow-y-auto overflow-x-hidden thin-scrollbar"
                >
                    {primaryModules.map((item) => {
                        const active = item.match(location.pathname, location.search);
                        const hasFlyout = Boolean(hoverFlyouts?.[item.id]) && !quickAddOpen && !avatarMenuOpen && !isAppsOpen;
                        const flyoutHovered = activeFlyout?.id === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => handleNav(item.path)}
                                onMouseEnter={(e) => {
                                    if (hasFlyout) openForElement(item.id, e.currentTarget);
                                }}
                                onMouseLeave={scheduleClose}
                                title={item.fullTitle}
                                className="w-full shrink-0 flex flex-col items-center justify-center py-1 px-0.5 rounded-xl group cursor-pointer transition-colors focus:outline-none"
                            >
                                <span
                                    style={
                                        active
                                            ? {
                                                  backgroundColor: "var(--org-rail-accent-soft, rgba(37, 99, 235, 0.22))",
                                                  color: "var(--org-rail-left-active-label, #FFFFFF)",
                                                  boxShadow: "0 0 0 2px var(--org-rail-accent, #38BDF8)",
                                              }
                                            : {
                                                  color: "var(--org-rail-left-icon, #CBD5E1)",
                                              }
                                    }
                                    className={`relative w-9 h-9 rounded-full flex items-center justify-center text-sm transition-all duration-150 ${
                                        active
                                            ? "bg-blue-600/20 text-sky-400 ring-2 ring-sky-400 shadow-md shadow-blue-600/20"
                                            : flyoutHovered
                                                ? "text-white bg-slate-800/90"
                                                : "text-slate-400 group-hover:text-white group-hover:bg-slate-800/80"
                                    }`}
                                >
                                    <i className={item.icon}></i>
                                    {item.badge > 0 && (
                                        <span
                                            style={{ backgroundColor: "var(--org-rail-accent, #2563EB)" }}
                                            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 text-white text-[9px] font-extrabold rounded-full flex items-center justify-center leading-none ring-2 ring-slate-950/60"
                                        >
                                            {item.badge > 99 ? "99+" : item.badge}
                                        </span>
                                    )}
                                </span>
                                <span
                                    style={{
                                        color: active
                                            ? "var(--org-rail-left-active-label, #FFFFFF)"
                                            : "var(--org-rail-left-icon, #CBD5E1)",
                                    }}
                                    className={`mt-0.5 text-[10px] leading-tight text-center truncate max-w-[64px] transition-colors ${
                                        active ? "font-bold" : "font-medium opacity-85 group-hover:opacity-100"
                                    }`}
                                >
                                    {item.label}
                                </span>
                            </button>
                        );
                    })}

                    {/* 3x3 Dot Button ("Apps") for Masters, Reports & Secondary Modules */}
                    {hasAppsMenu && (
                        <button
                            type="button"
                            onClick={() => {
                                onMobileClose();
                                onOpenApps();
                            }}
                            title="All Apps, Masters & Reports"
                            className="w-full shrink-0 flex flex-col items-center justify-center py-1 px-0.5 rounded-xl group cursor-pointer transition-colors focus:outline-none"
                        >
                            <span
                                style={
                                    isAppsOpen || isAppsActive
                                        ? {
                                              backgroundColor: "var(--org-rail-accent-soft, rgba(37, 99, 235, 0.22))",
                                              color: "var(--org-rail-left-active-label, #FFFFFF)",
                                              boxShadow: "0 0 0 2px var(--org-rail-accent, #38BDF8)",
                                          }
                                        : {
                                              color: "var(--org-rail-left-icon, #CBD5E1)",
                                          }
                                }
                                className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-150 ${
                                    isAppsOpen || isAppsActive
                                        ? "shadow-md"
                                        : "group-hover:bg-white/10"
                                }`}
                            >
                                <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                                    <circle cx="3" cy="3" r="1.4" />
                                    <circle cx="8" cy="3" r="1.4" />
                                    <circle cx="13" cy="3" r="1.4" />
                                    <circle cx="3" cy="8" r="1.4" />
                                    <circle cx="8" cy="8" r="1.4" />
                                    <circle cx="13" cy="8" r="1.4" />
                                    <circle cx="3" cy="13" r="1.4" />
                                    <circle cx="8" cy="13" r="1.4" />
                                    <circle cx="13" cy="13" r="1.4" />
                                </svg>
                            </span>
                            <span
                                style={{
                                    color:
                                        isAppsOpen || isAppsActive
                                            ? "var(--org-rail-left-active-label, #FFFFFF)"
                                            : "var(--org-rail-left-icon, #CBD5E1)",
                                }}
                                className={`mt-0.5 text-[10px] leading-tight text-center truncate max-w-[64px] transition-colors ${
                                    isAppsOpen || isAppsActive
                                        ? "font-bold"
                                        : "font-medium opacity-85 group-hover:opacity-100"
                                }`}
                            >
                                Apps
                            </span>
                        </button>
                    )}
                </nav>

                {/* Bottom Section: User Avatar */}
                <div className="pt-2 border-t border-slate-800/70 w-full flex flex-col items-center shrink-0" ref={avatarRef}>
                    <div className="relative flex justify-center w-full">
                        <button
                            type="button"
                            onClick={() => setAvatarMenuOpen((v) => !v)}
                            title={user.name || "Account Profile"}
                            className="relative w-9 h-9 rounded-full bg-gradient-to-tr from-blue-600 to-sky-400 text-white flex items-center justify-center font-bold text-xs shadow-md border border-white/15 hover:scale-105 transition-transform cursor-pointer"
                        >
                            {user.avatar ? (
                                <img src={user.avatar} alt={user.name} className="w-full h-full object-cover rounded-full" />
                            ) : (
                                <span>{initials}</span>
                            )}
                            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 border-2 border-[#071328] rounded-full"></span>
                        </button>

                        {avatarMenuOpen && (
                            <div className="fixed lg:absolute left-[78px] bottom-2.5 lg:bottom-0 w-56 bg-white border border-slate-200 rounded-2xl shadow-2xl py-2 z-[70] animate-in fade-in slide-in-from-left-1 duration-150">
                                <div className="px-4 py-2 border-b border-slate-100">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Signed in as</p>
                                    <p className="text-sm font-bold text-slate-800 truncate mt-0.5">{user.name || "User"}</p>
                                    {user.email && (
                                        <p className="text-[11px] text-slate-500 truncate mt-0.5">{user.email}</p>
                                    )}
                                </div>
                                <div className="p-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAvatarMenuOpen(false);
                                            handleNav("/profile");
                                        }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 text-xs font-semibold transition-colors cursor-pointer text-left"
                                    >
                                        <i className="fa-regular fa-user text-slate-400 text-sm w-4"></i>
                                        <span>Account Profile</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAvatarMenuOpen(false);
                                            onLogout();
                                        }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors cursor-pointer text-left mt-0.5"
                                    >
                                        <i className="fa-solid fa-arrow-right-from-bracket text-red-500 text-sm w-4"></i>
                                        <span>Sign Out</span>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </aside>

            {flyoutConfig && activeFlyout && !quickAddOpen && !avatarMenuOpen && !isAppsOpen && (
                <ModuleHoverFlyout
                    key={flyoutConfig.id}
                    config={flyoutConfig}
                    anchorRect={activeFlyout.rect}
                    side="right"
                    onMouseEnter={cancelClose}
                    onMouseLeave={scheduleClose}
                    onNavigate={handleNav}
                    onClose={closeNow}
                />
            )}
        </>
    );
}
