import { forwardRef } from "react";

const BUTTON_SIZE_CLASSES = {
    xs: "px-2.5 py-1 text-[11px] rounded-lg gap-1",
    sm: "px-3 py-1.5 text-xs rounded-xl gap-1.5",
    md: "px-4 py-2 text-xs rounded-xl gap-2",
    "icon-sm": "w-7 h-7 rounded-lg text-[11px]",
    "icon-md": "w-8 h-8 rounded-lg text-xs",
};

const SEMANTIC_SOLID_TONES = {
    emerald: "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs",
    rose: "bg-rose-600 hover:bg-rose-700 text-white shadow-xs",
    amber: "bg-amber-600 hover:bg-amber-700 text-white shadow-xs",
    teal: "bg-teal-600 hover:bg-teal-700 text-white shadow-xs",
};

const TONE_SOFT_CLASSES = {
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
    rose: "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100",
    amber: "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100",
    teal: "bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100",
    indigo: "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100",
    sky: "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100",
    slate: "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70",
};

const BADGE_TONE_CLASSES = {
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
    rose: "bg-rose-50 text-rose-700 border-rose-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    teal: "bg-teal-50 text-teal-700 border-teal-200",
    indigo: "bg-indigo-50 text-indigo-700 border-indigo-200",
    sky: "bg-sky-50 text-sky-700 border-sky-200",
    slate: "bg-slate-100 text-slate-600 border-slate-200",
};

const ACCENT_STYLE_PRIMARY = {
    backgroundColor: "var(--org-rail-accent, #0056cf)",
    color: "var(--org-rail-accent-text, #FFFFFF)",
};

const ACCENT_STYLE_SOFT = {
    backgroundColor: "var(--org-rail-accent-soft-badge, rgba(0, 86, 207, 0.12))",
    color: "var(--org-rail-accent, #0056cf)",
    borderColor: "var(--org-rail-accent-border, rgba(0, 86, 207, 0.28))",
};

const ACCENT_STYLE_LINK = {
    color: "var(--org-rail-accent, #0056cf)",
};

/**
 * Reusable Org-Theme-aware button supporting primary, soft, link, secondary, ghost, icon, and semantic variants.
 */
export const ThemedButton = forwardRef(function ThemedButton(
    {
        variant = "primary",
        tone = "emerald",
        size = "sm",
        active = false,
        loading = false,
        disabled = false,
        type = "button",
        className = "",
        style,
        children,
        ...rest
    },
    ref
) {
    const isDisabled = disabled || loading;
    const baseClasses =
        "inline-flex items-center justify-center font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

    let variantClasses;
    let themeStyle;

    switch (variant) {
        case "primary":
            variantClasses = "shadow-xs hover:brightness-95 active:brightness-90";
            themeStyle = ACCENT_STYLE_PRIMARY;
            break;
        case "soft":
            if (tone && tone !== "accent" && TONE_SOFT_CLASSES[tone]) {
                variantClasses = `border ${TONE_SOFT_CLASSES[tone]}`;
            } else {
                variantClasses = "border hover:brightness-95";
                themeStyle = ACCENT_STYLE_SOFT;
            }
            break;
        case "link":
            variantClasses = "bg-transparent p-0 hover:underline";
            themeStyle = ACCENT_STYLE_LINK;
            break;
        case "secondary":
            variantClasses = active
                ? "bg-slate-800 text-white border border-slate-800"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50";
            break;
        case "ghost":
            variantClasses = "bg-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-200/70";
            break;
        case "icon":
            variantClasses =
                "bg-transparent text-slate-400 hover:text-slate-700 hover:bg-slate-100";
            break;
        case "semantic":
            variantClasses = SEMANTIC_SOLID_TONES[tone] || SEMANTIC_SOLID_TONES.emerald;
            break;
        default:
            variantClasses = "shadow-xs hover:brightness-95";
            themeStyle = ACCENT_STYLE_PRIMARY;
            break;
    }

    const sizeClasses =
        variant === "link"
            ? "text-xs gap-1"
            : variant === "icon" && !size.startsWith("icon-")
              ? BUTTON_SIZE_CLASSES["icon-sm"]
              : BUTTON_SIZE_CLASSES[size] || BUTTON_SIZE_CLASSES.sm;

    return (
        <button
            ref={ref}
            type={type}
            disabled={isDisabled}
            className={`${baseClasses} ${sizeClasses} ${variantClasses} ${className}`.trim()}
            style={themeStyle ? { ...themeStyle, ...style } : style}
            {...rest}
        >
            {children}
        </button>
    );
});

/**
 * Reusable Org-Theme-aware badge/pill for counts, statuses, and category tags.
 */
export function ThemedBadge({
    tone = "accent",
    pill = true,
    size = "sm",
    className = "",
    style,
    children,
    ...rest
}) {
    const radiusClass = pill ? "rounded-full" : "rounded";
    const sizeClass =
        size === "xs"
            ? "px-1.5 py-0.5 text-[10px]"
            : "px-2 py-0.5 text-[11px]";

    const isAccent = tone === "accent";
    const toneClass = isAccent ? "" : BADGE_TONE_CLASSES[tone] || BADGE_TONE_CLASSES.slate;
    const themeStyle = isAccent ? ACCENT_STYLE_SOFT : undefined;

    return (
        <span
            className={`inline-flex items-center gap-1 font-semibold border shrink-0 ${radiusClass} ${sizeClass} ${toneClass} ${className}`.trim()}
            style={themeStyle ? { ...themeStyle, ...style } : style}
            {...rest}
        >
            {children}
        </span>
    );
}

/**
 * Reusable Org-Theme-aware toggle switch.
 */
export function ThemedSwitch({
    checked = false,
    onChange,
    disabled = false,
    ariaLabel,
    className = "",
    style,
    ...rest
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={onChange}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                checked ? "" : "bg-slate-300"
            } ${className}`.trim()}
            style={
                checked
                    ? { backgroundColor: "var(--org-rail-accent, #0056cf)", ...style }
                    : style
            }
            {...rest}
        >
            <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    checked ? "translate-x-6" : "translate-x-1"
                }`}
            />
        </button>
    );
}
