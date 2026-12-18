import { useState, useEffect, useCallback } from "react";
import { Activity, Shield, RefreshCw, X } from "lucide-react";
import toast from "react-hot-toast";
import { getMailActivityAndHealth, updateMailTenantPolicy } from "../../api/mailApi";
import { usePermission } from "../../context/PermissionContext";
import {
    MailModuleNav,
    MailTransparencyBanner,
    MailLoadingSkeleton,
    MailErrorState,
    MailEmptyState
} from "./MailSharedComponents";

export default function MailboxActivityHealthPage() {
    const { hasPermission } = usePermission();
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const isAdmin = ["admin", "super admin", "super_admin", "developer"].includes(String(user.role || "").toLowerCase());
    const canEditPolicy = isAdmin || hasPermission("mail_audit", "update");

    const [policy, setPolicy] = useState(null);
    const [healthSummary, setHealthSummary] = useState([]);
    const [logs, setLogs] = useState([]);
    const [category, setCategory] = useState("ALL");
    const [severity, setSeverity] = useState("ALL");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [showPolicyModal, setShowPolicyModal] = useState(false);
    const [policyForm, setPolicyForm] = useState({
        indexing_mode: "OPT_IN_PER_MAILBOX",
        body_cache_retention_days: 30,
        sync_window_days: 30,
        allow_imap_fallback: true,
        allow_auto_reply_fallback: true,
        require_rule_approval: true,
        monitoring_notice_text: ""
    });

    const loadActivity = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getMailActivityAndHealth({ category, severity });
            const p = res.data?.policy || null;
            setPolicy(p);
            setHealthSummary(res.data?.healthSummary || []);
            setLogs(res.data?.logs || []);
            if (p) {
                setPolicyForm({
                    indexing_mode: p.indexing_mode || "OPT_IN_PER_MAILBOX",
                    body_cache_retention_days: p.body_cache_retention_days || 30,
                    sync_window_days: p.sync_window_days || 30,
                    allow_imap_fallback: Boolean(p.allow_imap_fallback),
                    allow_auto_reply_fallback: Boolean(p.allow_auto_reply_fallback),
                    require_rule_approval: Boolean(p.require_rule_approval),
                    monitoring_notice_text: p.monitoring_notice_text || ""
                });
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load activity & sync health.");
        } finally {
            setLoading(false);
        }
    }, [category, severity]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadActivity();
        }, 0);
        return () => clearTimeout(t);
    }, [loadActivity]);

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        try {
            await updateMailTenantPolicy(policyForm);
            toast.success("Email privacy & retention policy updated.");
            setShowPolicyModal(false);
            await loadActivity();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update policy.");
        }
    };

    const getCount = (status) => Number(healthSummary.find((h) => h.status === status)?.count || 0);

    return (
        <div className="min-h-full bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-07" />
            <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-bold text-[#17365D]">Mailbox Activity &amp; Sync Health</h1>
                        <p className="text-xs text-[#5B6573]">
                            Permission-controlled monitoring of connection status, sync cycles, rule executions, sending metadata, and errors.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={loadActivity}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] cursor-pointer"
                        >
                            <RefreshCw className="w-3.5 h-3.5" /> Refresh
                        </button>
                        {canEditPolicy && (
                            <button
                                onClick={() => setShowPolicyModal(true)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                            >
                                <Shield className="w-3.5 h-3.5" /> Privacy &amp; Retention Policy
                            </button>
                        )}
                    </div>
                </div>

                <MailTransparencyBanner policy={policy} />

                {/* Sync Health KPI Cards */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    {[
                        { label: "Connected", val: getCount("CONNECTED"), cls: "text-emerald-700" },
                        { label: "Syncing", val: getCount("SYNCING"), cls: "text-sky-700" },
                        { label: "Rate Limited", val: getCount("RATE_LIMITED"), cls: "text-amber-700" },
                        { label: "Token Revoked / Expired", val: getCount("TOKEN_REVOKED") + getCount("TOKEN_EXPIRED"), cls: "text-rose-700" },
                        { label: "Errors", val: getCount("ERROR"), cls: "text-rose-700" }
                    ].map((k) => (
                        <div key={k.label} className="bg-white border border-[#E2E8F0] rounded-xl p-4">
                            <p className="text-[11px] font-semibold text-[#5B6573]">{k.label}</p>
                            <p className={`text-2xl font-bold mt-1 ${k.cls}`}>{k.val}</p>
                        </div>
                    ))}
                </div>

                {/* Filters */}
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
                    <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="border border-[#E2E8F0] rounded-lg px-3 py-1.5"
                    >
                        <option value="ALL">All Event Categories</option>
                        <option value="CONNECTION">Connection</option>
                        <option value="SYNC">Sync</option>
                        <option value="SEND">Send &amp; Delivery</option>
                        <option value="RULE_EXECUTION">Rule Execution</option>
                        <option value="AUTO_REPLY">Auto-Reply</option>
                        <option value="CROSS_MODULE_ACTION">Cross-Module Actions</option>
                        <option value="ERROR">Errors</option>
                        <option value="POLICY">Policy &amp; Retention</option>
                        <option value="ADMIN">Administrative</option>
                    </select>
                    <select
                        value={severity}
                        onChange={(e) => setSeverity(e.target.value)}
                        className="border border-[#E2E8F0] rounded-lg px-3 py-1.5"
                    >
                        <option value="ALL">All Severities</option>
                        <option value="INFO">Info</option>
                        <option value="WARNING">Warning</option>
                        <option value="ERROR">Error</option>
                    </select>
                </div>

                {loading ? (
                    <MailLoadingSkeleton rows={5} />
                ) : error ? (
                    <MailErrorState message={error} onRetry={loadActivity} />
                ) : logs.length === 0 ? (
                    <MailEmptyState
                        title="No activity events recorded"
                        description="Events appear here as mailboxes connect, sync, apply CC/BCC rules, or encounter provider errors."
                    />
                ) : (
                    <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                            <thead className="org-themed-thead bg-[#F6F8FB] text-[#17365D] border-b border-[#E2E8F0]">
                                <tr>
                                    <th className="p-3 text-left">Timestamp</th>
                                    <th className="p-3 text-left">Category</th>
                                    <th className="p-3 text-left">Mailbox / Actor</th>
                                    <th className="p-3 text-left">Summary</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                                {logs.map((log) => (
                                    <tr key={log.id}>
                                        <td className="p-3 text-[#5B6573] whitespace-nowrap">
                                            {new Date(log.created_at).toLocaleString()}
                                        </td>
                                        <td className="p-3">
                                            <span
                                                className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                                                    log.severity === "ERROR"
                                                        ? "bg-rose-50 text-rose-700"
                                                        : log.severity === "WARNING"
                                                        ? "bg-amber-50 text-amber-700"
                                                        : "bg-slate-100 text-[#17365D]"
                                                }`}
                                            >
                                                {log.event_category}
                                            </span>
                                        </td>
                                        <td className="p-3 text-[#17212F]">
                                            {log.mailbox_email || log.actor_name || "System"}
                                        </td>
                                        <td className="p-3 text-[#17212F]">
                                            <span className="inline-flex items-center gap-1.5">
                                                <Activity className="w-3.5 h-3.5 text-[#2878C7] shrink-0" />
                                                {log.summary}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {showPolicyModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSavePolicy} className="bg-white border border-[#E2E8F0] rounded-xl max-w-lg w-full p-5 space-y-3 text-xs">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17365D]">Tenant Email Privacy &amp; Retention Policy</h3>
                            <button type="button" onClick={() => setShowPolicyModal(false)} className="cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Content Indexing Policy</label>
                            <select
                                value={policyForm.indexing_mode}
                                onChange={(e) => setPolicyForm({ ...policyForm, indexing_mode: e.target.value })}
                                className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                            >
                                <option value="METADATA_ONLY">Metadata Only (Strict — scrub all cached bodies)</option>
                                <option value="OPT_IN_PER_MAILBOX">Opt-In Per Mailbox (Recommended)</option>
                                <option value="POLICY_ENABLED">Policy Enabled (Within retention window)</option>
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Body Cache Retention (Days)</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={365}
                                    value={policyForm.body_cache_retention_days}
                                    onChange={(e) => setPolicyForm({ ...policyForm, body_cache_retention_days: Number(e.target.value) })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Sync Window (Days)</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={365}
                                    value={policyForm.sync_window_days}
                                    onChange={(e) => setPolicyForm({ ...policyForm, sync_window_days: Number(e.target.value) })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                        </div>
                        <label className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                checked={policyForm.require_rule_approval}
                                onChange={(e) => setPolicyForm({ ...policyForm, require_rule_approval: e.target.checked })}
                            />
                            <span>Require admin approval before CC/BCC automation rules execute</span>
                        </label>
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Transparent Monitoring Notice</label>
                            <textarea
                                rows={3}
                                value={policyForm.monitoring_notice_text}
                                onChange={(e) => setPolicyForm({ ...policyForm, monitoring_notice_text: e.target.value })}
                                className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowPolicyModal(false)} className="px-4 py-2 border border-[#E2E8F0] rounded-lg cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-[#17365D] text-white font-semibold rounded-lg cursor-pointer">
                                Save Policy
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
