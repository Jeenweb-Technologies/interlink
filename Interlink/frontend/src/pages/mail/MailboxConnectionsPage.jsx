import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import {
    Plug,
    RefreshCw,
    CheckCircle2,
    KeyRound,
    Trash2,
    Info,
    Shield,
    Server,
    X
} from "lucide-react";
import toast from "react-hot-toast";
import {
    getMailProviders,
    getMailConnections,
    startMailOAuth,
    createImapConnection,
    validateMailConnection,
    renewMailConnectionToken,
    updateMailConnection,
    syncMailConnection,
    disconnectMailConnection
} from "../../api/mailApi";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailErrorState,
    MailEmptyState,
    MailTransparencyBanner,
    ProviderBadge,
    StatusPill
} from "./MailSharedComponents";

export default function MailboxConnectionsPage() {
    const [searchParams] = useSearchParams();
    const [providers, setProviders] = useState([]);
    const [connections, setConnections] = useState([]);
    const [policy, setPolicy] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [showCapMatrix, setShowCapMatrix] = useState(false);
    const [imapModal, setImapModal] = useState(null); // { providerType: 'cpanel_imap' | 'generic_imap' }
    const [imapForm, setImapForm] = useState({
        mailboxType: "PERSONAL",
        emailAddress: "",
        displayName: "",
        imapHost: "",
        imapPort: 993,
        imapSecure: true,
        smtpHost: "",
        smtpPort: 465,
        smtpSecure: true,
        password: "",
        indexingOptIn: false
    });
    const [submittingImap, setSubmittingImap] = useState(false);

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [provRes, connRes] = await Promise.all([getMailProviders(), getMailConnections()]);
            setProviders(provRes.data?.providers || []);
            setConnections(connRes.data?.connections || []);
            setPolicy(connRes.data?.policy || provRes.data?.policy || null);
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load mailbox connections.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => {
            loadAll();
        }, 0);
        const oauthErr = searchParams.get("oauthError");
        const connectedId = searchParams.get("connected");
        if (oauthErr) toast.error(`OAuth connection failed: ${oauthErr}`);
        if (connectedId) toast.success("Mailbox connected successfully via OAuth.");
        return () => clearTimeout(t);
    }, [loadAll, searchParams]);

    const handleConnectOAuth = async (providerKey) => {
        try {
            const res = await startMailOAuth(providerKey, { mailboxType: "PERSONAL" });
            if (res.data?.authUrl) {
                window.location.assign(res.data.authUrl);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Unable to initiate OAuth flow.");
        }
    };

    const handleImapSubmit = async (e) => {
        e.preventDefault();
        setSubmittingImap(true);
        try {
            await createImapConnection({
                ...imapForm,
                providerType: imapModal.providerType
            });
            toast.success("IMAP/SMTP mailbox validated and connected.");
            setImapModal(null);
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "IMAP/SMTP connection failed.");
        } finally {
            setSubmittingImap(false);
        }
    };

    const handleValidate = async (id) => {
        try {
            await validateMailConnection(id);
            toast.success("Connection validated successfully.");
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Validation failed.");
            await loadAll();
        }
    };

    const handleRenew = async (id) => {
        try {
            await renewMailConnectionToken(id);
            toast.success("OAuth token renewed.");
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Token renewal failed.");
            await loadAll();
        }
    };

    const handleSync = async (id) => {
        try {
            const res = await syncMailConnection(id);
            toast.success(`Synced (${res.data?.newCount || 0} new messages).`);
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Sync failed.");
        }
    };

    const handleToggleIndexing = async (conn) => {
        try {
            await updateMailConnection(conn.id, { indexingOptIn: !conn.indexing_opt_in });
            toast.success(
                !conn.indexing_opt_in
                    ? "Content indexing opted in for this mailbox."
                    : "Switched to metadata-only; cached bodies scrubbed."
            );
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update indexing preference.");
        }
    };

    const handleDisconnect = async (conn) => {
        if (!window.confirm(`Disconnect ${conn.email_address} and purge stored credentials?`)) return;
        try {
            await disconnectMailConnection(conn.id);
            toast.success("Mailbox disconnected.");
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Disconnect failed.");
        }
    };

    return (
        <div className="min-h-full bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-04" />
            <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-bold text-[#17365D]">Mailbox Connections &amp; Provider Integrations</h1>
                        <p className="text-xs text-[#5B6573]">
                            Connect work mailboxes via OAuth 2.0 (preferred) or encrypted IMAP/SMTP. Interlink never stores plaintext passwords.
                        </p>
                    </div>
                    <button
                        onClick={() => setShowCapMatrix(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17365D] hover:bg-[#F6F8FB] cursor-pointer"
                    >
                        <Info className="w-4 h-4 text-[#2878C7]" />
                        <span>Provider Capability Matrix</span>
                    </button>
                </div>

                <MailTransparencyBanner policy={policy} />

                {/* Supported Provider Connect Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                    {providers.map((p) => {
                        const isOAuth = p.authMethod === "OAUTH2";
                        const allowed = !policy?.allowed_providers || policy.allowed_providers.includes(p.key);
                        return (
                            <div key={p.key} className="bg-white border border-[#E2E8F0] rounded-xl p-4 flex flex-col justify-between gap-3">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span className="text-xs font-bold text-[#17212F]">{p.label}</span>
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-[#5B6573]">
                                            {isOAuth ? "OAuth 2.0" : "IMAP/SMTP"}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-[#5B6573] leading-relaxed">
                                        {p.limitations?.[0] || "Standard email integration."}
                                    </p>
                                </div>
                                <button
                                    disabled={!allowed}
                                    onClick={() =>
                                        isOAuth
                                            ? handleConnectOAuth(p.key)
                                            : setImapModal({ providerType: p.key, label: p.label })
                                    }
                                    className="w-full py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-40 cursor-pointer inline-flex items-center justify-center gap-1.5"
                                >
                                    <Plug className="w-3.5 h-3.5" />
                                    <span>{allowed ? "Connect" : "Disabled by Policy"}</span>
                                </button>
                            </div>
                        );
                    })}
                </div>

                {/* Connected Accounts List */}
                <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
                        <h2 className="text-sm font-bold text-[#17365D]">
                            Connected Mailboxes ({connections.length})
                        </h2>
                    </div>
                    {loading ? (
                        <MailLoadingSkeleton rows={4} />
                    ) : error ? (
                        <MailErrorState message={error} onRetry={loadAll} />
                    ) : connections.length === 0 ? (
                        <MailEmptyState
                            title="No connected mailboxes"
                            description="Choose one of the supported providers above to connect your first work mailbox."
                        />
                    ) : (
                        <div className="divide-y divide-[#E2E8F0]">
                            {connections.map((conn) => (
                                <div key={conn.id} className="p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
                                    <div className="space-y-1.5 min-w-[260px]">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-bold text-[#17212F]">{conn.email_address}</span>
                                            <ProviderBadge providerType={conn.provider_type} />
                                            <StatusPill status={conn.status} />
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                                {conn.mailbox_type}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#5B6573]">
                                            <span>Auth: <strong>{conn.auth_method}</strong> (AES-256-GCM encrypted)</span>
                                            <span>
                                                Last Sync:{" "}
                                                <strong>
                                                    {conn.last_sync_at ? new Date(conn.last_sync_at).toLocaleString() : "Never"}
                                                </strong>
                                            </span>
                                            <span>Every {conn.sync_frequency_minutes} min</span>
                                        </div>
                                        {conn.last_error_message && (
                                            <p className="text-[11px] text-rose-600 font-medium">
                                                Last Error ({conn.last_error_code}): {conn.last_error_message}
                                            </p>
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        {policy?.indexing_mode === "OPT_IN_PER_MAILBOX" && (
                                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs text-[#17212F] cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={conn.indexing_opt_in}
                                                    onChange={() => handleToggleIndexing(conn)}
                                                />
                                                <span>Index Content</span>
                                            </label>
                                        )}
                                        <button
                                            onClick={() => handleValidate(conn.id)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Validate
                                        </button>
                                        {conn.auth_method === "OAUTH2" && (
                                            <button
                                                onClick={() => handleRenew(conn.id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                            >
                                                <KeyRound className="w-3.5 h-3.5 text-[#2878C7]" /> Renew Token
                                            </button>
                                        )}
                                        <button
                                            onClick={() => handleSync(conn.id)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                        >
                                            <RefreshCw className="w-3.5 h-3.5 text-[#2878C7]" /> Sync
                                        </button>
                                        <button
                                            onClick={() => handleDisconnect(conn)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" /> Disconnect
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* IMAP/SMTP Connect Modal */}
            {imapModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleImapSubmit}
                        className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl max-w-lg w-full p-5 space-y-3"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17365D] flex items-center gap-2">
                                <Server className="w-4 h-4 text-[#2878C7]" /> Connect {imapModal.label}
                            </h3>
                            <button type="button" onClick={() => setImapModal(null)} className="text-[#5B6573] cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="col-span-2">
                                <label className="block font-semibold text-[#5B6573] mb-1">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={imapForm.emailAddress}
                                    onChange={(e) => setImapForm({ ...imapForm, emailAddress: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">IMAP Host</label>
                                <input
                                    type="text"
                                    required
                                    placeholder="mail.yourdomain.com"
                                    value={imapForm.imapHost}
                                    onChange={(e) => setImapForm({ ...imapForm, imapHost: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">IMAP Port (TLS 993)</label>
                                <input
                                    type="number"
                                    value={imapForm.imapPort}
                                    onChange={(e) => setImapForm({ ...imapForm, imapPort: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">SMTP Host</label>
                                <input
                                    type="text"
                                    placeholder="Same as IMAP host"
                                    value={imapForm.smtpHost}
                                    onChange={(e) => setImapForm({ ...imapForm, smtpHost: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">SMTP Port (465/587)</label>
                                <input
                                    type="number"
                                    value={imapForm.smtpPort}
                                    onChange={(e) => setImapForm({ ...imapForm, smtpPort: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block font-semibold text-[#5B6573] mb-1">
                                    Password / App Password (encrypted at rest via AES-256-GCM)
                                </label>
                                <input
                                    type="password"
                                    required
                                    value={imapForm.password}
                                    onChange={(e) => setImapForm({ ...imapForm, password: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <label className="col-span-2 flex items-center gap-2 text-[#17212F]">
                                <input
                                    type="checkbox"
                                    checked={imapForm.indexingOptIn}
                                    onChange={(e) => setImapForm({ ...imapForm, indexingOptIn: e.target.checked })}
                                />
                                <span>Opt in to cache message body snippets for search</span>
                            </label>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setImapModal(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submittingImap}
                                className="px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                            >
                                {submittingImap ? "Validating..." : "Validate & Connect"}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Capability Matrix Modal */}
            {showCapMatrix && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl max-w-4xl w-full p-5 space-y-4 max-h-[85vh] overflow-y-auto">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17365D] flex items-center gap-2">
                                <Shield className="w-4 h-4 text-[#2878C7]" /> Provider Capability Differences &amp; Limitations
                            </h3>
                            <button onClick={() => setShowCapMatrix(false)} className="text-[#5B6573] cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs border border-[#E2E8F0]">
                                <thead className="org-themed-thead bg-[#F6F8FB] text-[#17365D]">
                                    <tr>
                                        <th className="p-2.5 text-left border-b border-[#E2E8F0]">Provider</th>
                                        <th className="p-2.5 text-center border-b border-[#E2E8F0]">Labels</th>
                                        <th className="p-2.5 text-center border-b border-[#E2E8F0]">Shared Mailboxes</th>
                                        <th className="p-2.5 text-center border-b border-[#E2E8F0]">Directory Sync</th>
                                        <th className="p-2.5 text-center border-b border-[#E2E8F0]">Native Auto-Reply</th>
                                        <th className="p-2.5 text-center border-b border-[#E2E8F0]">Webhooks</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E2E8F0]">
                                    {providers.map((p) => {
                                        const c = p.defaultCapabilities || {};
                                        const yn = (v) => (v ? "Yes" : "No (Limited)");
                                        return (
                                            <tr key={p.key}>
                                                <td className="p-2.5 font-semibold text-[#17212F]">{p.label}</td>
                                                <td className="p-2.5 text-center">{yn(c.supportsLabels)}</td>
                                                <td className="p-2.5 text-center">{yn(c.supportsSharedMailboxes)}</td>
                                                <td className="p-2.5 text-center">{yn(c.supportsDirectorySync)}</td>
                                                <td className="p-2.5 text-center">{yn(c.supportsAutoReply)}</td>
                                                <td className="p-2.5 text-center">{yn(c.supportsWebhooks)}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        <div className="space-y-2 text-xs text-[#5B6573]">
                            {providers.map((p) => (
                                <div key={p.key} className="bg-[#F6F8FB] p-3 rounded-lg border border-[#E2E8F0]">
                                    <p className="font-bold text-[#17365D] mb-1">{p.label}</p>
                                    <ul className="list-disc pl-4 space-y-0.5">
                                        {(p.limitations || []).map((l, idx) => (
                                            <li key={idx}>{l}</li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
