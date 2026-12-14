/**
 * Shared clean page toolbar used across redesigned Interlink pages.
 * Keeps typography, spacing, icon badges, and action alignment uniform across modules.
 */
export function PageToolbar({
    title,
    subtitle = null,
    badge = null,
    icon = null,
    iconBg = "bg-blue-50 text-[#2878C7] border-blue-100",
    actions = null,
    children = null,
    className = "",
}) {
    return (
        <div className={`space-y-4 ${className}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                    {icon && (
                        <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 text-base shadow-2xs ${iconBg}`}>
                            <i className={icon}></i>
                        </div>
                    )}
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight truncate">
                                {title}
                            </h1>
                            {badge}
                        </div>
                        {subtitle && (
                            <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5 leading-relaxed">
                                {subtitle}
                            </p>
                        )}
                    </div>
                </div>

                {actions && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {actions}
                    </div>
                )}
            </div>

            {children}
        </div>
    );
}
