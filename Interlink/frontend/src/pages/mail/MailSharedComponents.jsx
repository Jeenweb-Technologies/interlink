import {
    ShieldAlert,
    RefreshCw,
    SearchX,
    Inbox,
    Lock
} from "lucide-react";

const PROVIDER_LABELS = {
    google_oauth: { label: "Google Workspace / Gmail", color: "bg-red-50 text-red-700 border-red-200" },
    microsoft_oauth: { label: "Microsoft 365 / Outlook", color: "bg-blue-50 text-blue-700 border-blue-200" },
    zoho_oauth: { label: "Zoho Mail", color: "bg-amber-50 text-amber-700 border-amber-200" },
    cpanel_imap: { label: "cPanel Webmail (IMAP/SMTP)", color: "bg-orange-50 text-orange-700 border-orange-200" },
    generic_imap: { label: "Generic IMAP / SMTP", color: "bg-slate-100 text-slate-700 border-slate-200" }
};

const STATUS_STYLES = {
    CONNECTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    SYNCING: "bg-sky-50 text-sky-700 border-sky-200",
    TOKEN_EXPIRED: "bg-amber-50 text-amber-700 border-amber-200",
    TOKEN_REVOKED: "bg-rose-50 text-rose-700 border-rose-200",
    RATE_LIMITED: "bg-amber-50 text-amber-700 border-amber-200",
    ERROR: "bg-rose-50 text-rose-700 border-rose-200",
    DISCONNECTED: "bg-slate-100 text-slate-600 border-slate-200"
};

export function ProviderBadge({ providerType }) {
    const info = PROVIDER_LABELS[providerType] || {
        label: providerType,
        color: "bg-slate-100 text-slate-700 border-slate-200"
    };
    return (
        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${info.color}`}>
            {info.label}
        </span>
    );
}

export function StatusPill({ status }) {
    const cls = STATUS_STYLES[status] || STATUS_STYLES.DISCONNECTED;
    return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${status === "CONNECTED" ? "bg-emerald-500" : status === "SYNCING" ? "bg-sky-500 animate-pulse" : "bg-current"}`} />
            {String(status || "UNKNOWN").replace(/_/g, " ")}
        </span>
    );
}

export function MailModuleNav() {
    // Mail navigation now lives in the permanent ModuleSubSidebar.
    return null;
}

export function MailTransparencyBanner({ policy }) {
    return (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex items-start gap-3 text-xs text-[#17212F]">
            <ShieldAlert className="w-4 h-4 text-[#2878C7] shrink-0 mt-0.5" />
            <div className="space-y-1">
                <p className="font-semibold text-[#17365D]">
                    Transparent Mailbox Governance &amp; Privacy Notice
                </p>
                <p className="text-[#5B6573] leading-relaxed">
                    {policy?.monitoring_notice_text ||
                        "Mailbox connectivity, sync health, rule executions, sending/delivery metadata, and error logs are recorded for operational reliability and compliance. Message bodies are only cached when permitted by tenant policy and user opt-in."}
                </p>
                {policy && (
                    <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[#5B6573]">
                        <span>
                            Indexing Policy:{" "}
                            <strong className="text-[#17365D]">{policy.indexing_mode}</strong>
                        </span>
                        <span>
                            Body Retention:{" "}
                            <strong className="text-[#17365D]">{policy.body_cache_retention_days} days</strong>
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
}

export function MailLoadingSkeleton({ rows = 5 }) {
    return (
        <div className="space-y-3 animate-pulse p-4">
            {Array.from({ length: rows }).map((_, i) => (
                <div key={i} className="h-14 bg-slate-200/70 rounded-xl border border-[#E2E8F0]" />
            ))}
        </div>
    );
}

export function MailErrorState({ message, onRetry }) {
    return (
        <div className="bg-white border border-rose-200 rounded-xl p-8 text-center max-w-lg mx-auto my-8">
            <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-[#17212F] mb-1">Unable to load mail data</h3>
            <p className="text-xs text-[#5B6573] mb-4">{message || "An unexpected error occurred."}</p>
            {onRetry && (
                <button
                    onClick={onRetry}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4578] cursor-pointer"
                >
                    <RefreshCw className="w-3.5 h-3.5" /> Retry
                </button>
            )}
        </div>
    );
}

export function MailEmptyState({ title, description, actionLabel, onAction, isSearch = false }) {
    const Icon = isSearch ? SearchX : Inbox;
    return (
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center max-w-lg mx-auto my-6">
            <Icon className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-[#17212F] mb-1">{title}</h3>
            <p className="text-xs text-[#5B6573] mb-4">{description}</p>
            {actionLabel && onAction && (
                <button
                    onClick={onAction}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                >
                    {actionLabel}
                </button>
            )}
        </div>
    );
}

export function MailPermissionDeniedState({ feature = "this section" }) {
    return (
        <div className="bg-white border border-amber-200 rounded-xl p-10 text-center max-w-lg mx-auto my-8">
            <Lock className="w-10 h-10 text-amber-500 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-[#17212F] mb-1">Permission Denied</h3>
            <p className="text-xs text-[#5B6573]">
                You do not have permission to access {feature}. Contact your workspace administrator to update your User Type permissions.
            </p>
        </div>
    );
}
