import { useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { getPageTitle, getBreadcrumbs } from "./navigationConfig";
import { useSubSidebar } from "../../context/SubSidebarContext";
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
        xs: { logo: "h-6 w-[114px]", mark: "w-7 h-7" },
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
 * Slim Breadcrumb Bar replacing the traditional top header.
 * Contains only mobile rail triggers (lg:hidden) and a clean clickable breadcrumb trail.
 * Search lives on the Dashboard (and Ctrl+K / LeftRail), Profile lives in LeftRail bottom-left,
 * and the Interlink Logo lives in the Footer.
 */
export function BreadcrumbBar({
    onMenuClick = () => {},
    onRightMenuClick = () => {},
    unreadNotifCount = 0,
    isDeveloper = false,
    orgName = "",
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const subSidebar = useSubSidebar();

    const pageInfo = getPageTitle(location.pathname);
    const breadcrumbs = getBreadcrumbs(location.pathname, location.search, isDeveloper);
    const brandTitle = orgName?.trim() || "Interlink";

    useEffect(() => {
        if (location.pathname.startsWith("/chat")) return;
        document.title = pageInfo.title
            ? `${pageInfo.title} - ${brandTitle}`
            : `${brandTitle} - Enterprise Collaboration Suite`;
    }, [location.pathname, pageInfo.title, brandTitle]);

    return (
        <nav
            aria-label="Breadcrumb"
            className="h-11 w-full bg-[#F6F8FB]/95 backdrop-blur-xs border-b border-slate-200/75 px-3 sm:px-6 flex items-center justify-between gap-3 z-20 shrink-0 select-none"
        >
            {/* Left: Mobile Drawer Button + Sub-Sidebar Toggle + Breadcrumb Trail */}
            <div className="flex items-center gap-2 min-w-0">
                <button
                    type="button"
                    onClick={onMenuClick}
                    className="lg:hidden p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer shrink-0"
                    title="Open navigation"
                    aria-label="Open navigation"
                >
                    <i className="fa-solid fa-bars text-sm"></i>
                </button>

                {subSidebar?.hasSubSidebar && (
                    <>
                        <button
                            type="button"
                            onClick={subSidebar.toggleCollapsed}
                            className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-600 hover:text-[#17365D] hover:bg-white border border-transparent hover:border-slate-200/80 transition-colors cursor-pointer shrink-0"
                            title={subSidebar.isCollapsed ? `Show ${subSidebar.activeModule?.title} menu` : `Hide ${subSidebar.activeModule?.title} menu`}
                            aria-label={subSidebar.isCollapsed ? "Show module sub-sidebar" : "Hide module sub-sidebar"}
                        >
                            {subSidebar.isCollapsed ? (
                                <PanelLeftOpen className="w-4 h-4" />
                            ) : (
                                <PanelLeftClose className="w-4 h-4" />
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={subSidebar.toggleMobileDrawer}
                            className="lg:hidden p-1.5 rounded-lg text-[#2878C7] hover:text-[#17365D] hover:bg-white border border-blue-100 bg-blue-50/70 transition-colors cursor-pointer shrink-0"
                            title={`Open ${subSidebar.activeModule?.title} menu`}
                            aria-label="Open module menu"
                        >
                            <PanelLeftOpen className="w-4 h-4" />
                        </button>
                    </>
                )}

                <ol className="flex items-center gap-1.5 text-xs min-w-0 overflow-hidden">
                    {breadcrumbs.map((crumb, idx) => {
                        const isFirst = idx === 0;
                        const isLast = idx === breadcrumbs.length - 1;

                        return (
                            <li key={`${crumb.label}-${idx}`} className="flex items-center gap-1.5 min-w-0">
                                {idx > 0 && (
                                    <i className="fa-solid fa-chevron-right text-[9px] text-slate-300 shrink-0" aria-hidden="true"></i>
                                )}
                                {!isLast && crumb.path ? (
                                    <button
                                        type="button"
                                        onClick={() => navigate(crumb.path)}
                                        className="inline-flex items-center gap-1.5 text-slate-500 hover:text-[#17365D] font-medium transition-colors cursor-pointer truncate max-w-[140px] sm:max-w-[200px]"
                                    >
                                        {isFirst && (
                                            <i
                                                className={`fa-solid ${isDeveloper ? "fa-terminal" : "fa-house"} text-[10px] text-slate-400 shrink-0`}
                                                aria-hidden="true"
                                            ></i>
                                        )}
                                        <span className="truncate">{crumb.label}</span>
                                    </button>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 truncate max-w-[200px] sm:max-w-[320px]">
                                        {isFirst && (
                                            <i
                                                className={`fa-solid ${isDeveloper ? "fa-terminal" : "fa-house"} text-[10px] text-[#2878C7] shrink-0`}
                                                aria-hidden="true"
                                            ></i>
                                        )}
                                        <span className="truncate">{crumb.label}</span>
                                    </span>
                                )}
                            </li>
                        );
                    })}
                </ol>
            </div>

            {/* Right: Mobile RightRail Trigger Only */}
            <div className="flex items-center shrink-0 lg:hidden">
                <button
                    type="button"
                    onClick={onRightMenuClick}
                    className="relative p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white transition-colors cursor-pointer"
                    title="Organization & Utilities"
                    aria-label="Organization & Utilities"
                >
                    <i className="fa-regular fa-bell text-sm"></i>
                    {unreadNotifCount > 0 && (
                        <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500"></span>
                    )}
                </button>
            </div>
        </nav>
    );
}

export default BreadcrumbBar;
