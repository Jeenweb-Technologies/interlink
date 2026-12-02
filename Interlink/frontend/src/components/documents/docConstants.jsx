import { ShieldAlert, Lock, TriangleAlert, FolderOpen, RotateCw } from "lucide-react";
import { CLASSIFICATION_CONFIG, PRIORITY_CONFIG, SCAN_STATUS_CONFIG } from "./docTokens";

export function ClassificationBadge({ level = "internal" }) {
    const cfg = CLASSIFICATION_CONFIG[level] || CLASSIFICATION_CONFIG.internal;
    return (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
            {cfg.label}
        </span>
    );
}

export function PriorityBadge({ priority = "medium" }) {
    const cfg = PRIORITY_CONFIG[priority] || PRIORITY_CONFIG.medium;
    return (
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
            {cfg.label}
        </span>
    );
}

export function ScanBadge({ scanStatus = "clean" }) {
    const cfg = SCAN_STATUS_CONFIG[scanStatus] || SCAN_STATUS_CONFIG.clean;
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
            {scanStatus === "infected" && <ShieldAlert className="w-3 h-3" />}
            {cfg.label}
        </span>
    );
}

export function DocLoadingSkeleton({ count = 6 }) {
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 animate-pulse">
            {Array.from({ length: count }).map((_, idx) => (
                <div key={idx} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <div className="w-10 h-10 rounded-xl bg-slate-200" />
                        <div className="w-20 h-5 rounded-full bg-slate-100" />
                    </div>
                    <div className="h-4 w-3/4 bg-slate-200 rounded" />
                    <div className="h-3 w-1/2 bg-slate-100 rounded" />
                    <div className="flex gap-2 pt-2">
                        <div className="h-5 w-16 bg-slate-100 rounded-full" />
                        <div className="h-5 w-16 bg-slate-100 rounded-full" />
                    </div>
                </div>
            ))}
        </div>
    );
}

export function DocEmptyState({ title, description, actionLabel, onAction, icon: IconComp = FolderOpen }) {
    return (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-12 text-center flex flex-col items-center justify-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[#F6F8FB] border border-[#E2E8F0] text-[#2878C7] flex items-center justify-center">
                <IconComp className="w-6 h-6" />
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

export function DocErrorState({ message = "Unable to load documents.", onRetry }) {
    return (
        <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <TriangleAlert className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-[#17212F]">Something went wrong</h3>
            <p className="text-xs text-[#5B6573] max-w-md mx-auto">{message}</p>
            {onRetry && (
                <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    <RotateCw className="w-3.5 h-3.5" />
                    Retry
                </button>
            )}
        </div>
    );
}

export function DocPermissionDeniedState({
    message = "You do not have permission to access this document or space.",
    onBack
}) {
    return (
        <div className="bg-white rounded-2xl border border-amber-200 p-10 text-center max-w-lg mx-auto my-8 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
            </div>
            <div>
                <h2 className="text-base font-bold text-[#17212F]">Access Denied</h2>
                <p className="text-xs text-[#5B6573] mt-1 leading-relaxed">{message}</p>
            </div>
            {onBack && (
                <button
                    type="button"
                    onClick={onBack}
                    className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                    Return to Document Center
                </button>
            )}
        </div>
    );
}
