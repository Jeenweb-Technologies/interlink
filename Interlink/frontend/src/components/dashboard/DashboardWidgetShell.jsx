import { WIDGET_ACCENT_STYLES } from "./widgetRegistry";

/**
 * Consistent ProofHub-style card wrapper for every Dashboard widget.
 */
export default function DashboardWidgetShell({
    title,
    icon,
    accent = "blue",
    count,
    span = 1,
    collapsed = false,
    onToggleCollapse,
    loading = false,
    error = "",
    onRetry,
    onRefresh,
    viewAllLabel = "View All",
    onViewAll,
    headerExtra = null,
    footer = null,
    customizeMode = false,
    onHide,
    onToggleSpan,
    children
}) {
    const theme = WIDGET_ACCENT_STYLES[accent] || WIDGET_ACCENT_STYLES.blue;
    const spanCls = span === 2 ? "lg:col-span-2" : "col-span-1";

    return (
        <section
            className={`${spanCls} relative flex flex-col rounded-lg border border-slate-200/90 bg-white shadow-sm hover:shadow-md transition-shadow overflow-hidden`}
        >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs shrink-0 ${theme.iconBox}`}>
                        <i className={icon}></i>
                    </span>
                    <h3 className="text-sm font-bold text-slate-800 truncate">{title}</h3>
                    {typeof count === "number" && (
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${theme.badge}`}>
                            {count}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                    {headerExtra}

                    {customizeMode && (
                        <>
                            {onToggleSpan && (
                                <button
                                    type="button"
                                    onClick={onToggleSpan}
                                    title={span === 2 ? "Switch to standard width" : "Expand to wide (2 columns)"}
                                    className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer transition-colors"
                                >
                                    {span === 2 ? "2 Cols" : "1 Col"}
                                </button>
                            )}
                            {onHide && (
                                <button
                                    type="button"
                                    onClick={onHide}
                                    title="Hide widget"
                                    className="w-7 h-7 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer transition-colors"
                                >
                                    <i className="fa-solid fa-eye-slash text-xs"></i>
                                </button>
                            )}
                        </>
                    )}

                    {onRefresh && (
                        <button
                            type="button"
                            onClick={onRefresh}
                            disabled={loading}
                            title={`Refresh ${title}`}
                            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50"
                        >
                            <i className={`fa-solid fa-rotate-right text-[11px] ${loading ? "animate-spin text-blue-600" : ""}`}></i>
                        </button>
                    )}

                    {onToggleCollapse && (
                        <button
                            type="button"
                            onClick={onToggleCollapse}
                            title={collapsed ? "Expand widget" : "Collapse widget"}
                            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer transition-colors"
                        >
                            <i className={`fa-solid ${collapsed ? "fa-chevron-down" : "fa-chevron-up"} text-[11px]`}></i>
                        </button>
                    )}

                    {onViewAll && (
                        <button
                            type="button"
                            onClick={onViewAll}
                            className="text-xs font-semibold text-[#0056cf] hover:underline inline-flex items-center gap-1 ml-1 cursor-pointer"
                        >
                            <span>{viewAllLabel}</span>
                            <i className="fa-solid fa-arrow-right text-[10px]"></i>
                        </button>
                    )}
                </div>
            </div>

            {/* Body */}
            {!collapsed && (
                <div className="flex-1 flex flex-col justify-between min-h-0">
                    {error ? (
                        <div className="p-6 text-center space-y-2">
                            <p className="text-xs text-rose-600 font-medium">{error}</p>
                            {onRetry && (
                                <button
                                    type="button"
                                    onClick={onRetry}
                                    className="px-3 py-1 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                                >
                                    Retry
                                </button>
                            )}
                        </div>
                    ) : loading && !children ? (
                        <div className="p-5 space-y-3 animate-pulse">
                            <div className="h-4 bg-slate-100 rounded w-3/4"></div>
                            <div className="h-4 bg-slate-100 rounded w-1/2"></div>
                            <div className="h-4 bg-slate-100 rounded w-5/6"></div>
                        </div>
                    ) : (
                        <div className="flex-1 min-h-0">{children}</div>
                    )}

                    {footer && (
                        <div className="px-4 sm:px-5 py-2.5 border-t border-slate-100 bg-white flex items-center justify-between text-[11px] text-slate-500">
                            {footer}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
