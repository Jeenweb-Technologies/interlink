import { PRIORITY_CONFIG, STATUS_CONFIG, VISIBILITY_CONFIG } from "./kbTokens";

export function PriorityBadge({ priority = "medium" }) {
    const cfg = PRIORITY_CONFIG[priority] || PRIORITY_CONFIG.medium;
    return (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`}></span>
            {cfg.label}
        </span>
    );
}

export function StatusBadge({ status = "draft" }) {
    const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.draft;
    return (
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
            {cfg.label}
        </span>
    );
}

export function VisibilityBadge({ visibility = "company" }) {
    const cfg = VISIBILITY_CONFIG[visibility] || VISIBILITY_CONFIG.company;
    return (
        <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                cfg.restricted
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : "bg-slate-50 text-slate-600 border-slate-200"
            }`}
        >
            <i className={`fa-solid ${cfg.icon} text-[10px]`}></i>
            {cfg.label}
        </span>
    );
}

export function KbLoadingSkeleton({ count = 4 }) {
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
            {Array.from({ length: count }).map((_, idx) => (
                <div key={idx} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                    <div className="flex items-center gap-2">
                        <div className="h-5 w-20 bg-slate-200 rounded-full"></div>
                        <div className="h-5 w-16 bg-slate-100 rounded-full"></div>
                    </div>
                    <div className="h-5 w-3/4 bg-slate-200 rounded-lg"></div>
                    <div className="h-4 w-full bg-slate-100 rounded-lg"></div>
                    <div className="h-4 w-2/3 bg-slate-100 rounded-lg"></div>
                </div>
            ))}
        </div>
    );
}

export function KbEmptyState({ title, description, actionLabel, onAction, icon = "fa-book-open" }) {
    return (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center flex flex-col items-center justify-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[#F6F8FB] border border-[#E2E8F0] text-[#2878C7] flex items-center justify-center text-xl">
                <i className={`fa-solid ${icon}`}></i>
            </div>
            <div>
                <h3 className="text-base font-bold text-[#17212F]">{title}</h3>
                <p className="text-xs text-[#5B6573] max-w-md mt-1">{description}</p>
            </div>
            {actionLabel && onAction && (
                <button
                    type="button"
                    onClick={onAction}
                    className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    {actionLabel}
                </button>
            )}
        </div>
    );
}

export function KbErrorState({ message = "Failed to load Knowledge Base data.", onRetry }) {
    return (
        <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto text-lg">
                <i className="fa-solid fa-triangle-exclamation"></i>
            </div>
            <h3 className="text-sm font-bold text-[#17212F]">Something went wrong</h3>
            <p className="text-xs text-[#5B6573] max-w-md mx-auto">{message}</p>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    <i className="fa-solid fa-rotate-right mr-1.5"></i>
                    Retry
                </button>
            )}
        </div>
    );
}

export function KbPermissionDeniedState({ message = "You do not have permission to view this restricted Knowledge Base resource.", onBack }) {
    return (
        <div className="bg-white rounded-2xl border border-amber-200 p-10 text-center max-w-lg mx-auto my-8 space-y-4 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto text-xl">
                <i className="fa-solid fa-shield-halved"></i>
            </div>
            <div>
                <h2 className="text-base font-bold text-[#17212F]">Access Restricted</h2>
                <p className="text-xs text-[#5B6573] mt-1 leading-relaxed">{message}</p>
            </div>
            {onBack && (
                <button
                    type="button"
                    onClick={onBack}
                    className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    Back to Knowledge Home
                </button>
            )}
        </div>
    );
}
