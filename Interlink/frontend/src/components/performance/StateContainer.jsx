import { AlertCircle, Lock, SearchX, Inbox, RefreshCw } from "lucide-react";

/**
 * Standardized 6-state UI wrapper satisfying UI_SPECIFICATION.md Gate 5:
 * loading skeleton | empty | no search results | error with retry | permission-denied | success content
 */
export default function StateContainer({
    loading = false,
    error = null,
    permissionDenied = false,
    isEmpty = false,
    isNoSearchResults = false,
    onRetry = null,
    onClearSearch = null,
    emptyTitle = "No records yet",
    emptyDescription = "Get started by creating your first item.",
    emptyAction = null,
    children
}) {
    if (permissionDenied) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                    <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">Access Restricted</h3>
                <p className="text-sm text-[#5B6573] max-w-md">
                    You do not have permission to view this performance section. Contact your HR or System Administrator if you need access.
                </p>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="space-y-4 animate-pulse">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="h-24 bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <div className="h-3 w-24 bg-slate-200 rounded mb-3" />
                            <div className="h-7 w-16 bg-slate-200 rounded" />
                        </div>
                    ))}
                </div>
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-3">
                    <div className="h-4 w-48 bg-slate-200 rounded" />
                    <div className="h-12 bg-slate-100 rounded-lg" />
                    <div className="h-12 bg-slate-100 rounded-lg" />
                    <div className="h-12 bg-slate-100 rounded-lg" />
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="bg-white border border-rose-200 rounded-xl p-10 text-center flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                    <AlertCircle className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">Unable to Load Data</h3>
                <p className="text-sm text-[#5B6573] max-w-md">{error}</p>
                {onRetry && (
                    <button
                        onClick={onRetry}
                        className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1f4779] cursor-pointer"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry
                    </button>
                )}
            </div>
        );
    }

    if (isNoSearchResults) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-full bg-[#F6F8FB] text-[#2878C7] flex items-center justify-center">
                    <SearchX className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">No Matching Results</h3>
                <p className="text-sm text-[#5B6573] max-w-md">
                    Try adjusting your search keywords or clearing active filters.
                </p>
                {onClearSearch && (
                    <button
                        onClick={onClearSearch}
                        className="mt-1 px-4 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#17212F] text-xs font-semibold hover:bg-[#F6F8FB] cursor-pointer"
                    >
                        Clear Filters
                    </button>
                )}
            </div>
        );
    }

    if (isEmpty) {
        return (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-full bg-[#F6F8FB] text-[#2878C7] flex items-center justify-center">
                    <Inbox className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#17212F]">{emptyTitle}</h3>
                <p className="text-sm text-[#5B6573] max-w-md">{emptyDescription}</p>
                {emptyAction}
            </div>
        );
    }

    return <>{children}</>;
}
