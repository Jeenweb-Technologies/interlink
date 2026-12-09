import { useState, useEffect, useCallback } from "react";
import ReactQuill from "react-quill-new";
import "react-quill-new/dist/quill.snow.css";
import { Save, ShieldCheck, Clock } from "lucide-react";
import toast from "react-hot-toast";
import { getMailConnections, getMailAutoReply, saveMailAutoReply } from "../../api/mailApi";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailErrorState,
    MailEmptyState
} from "./MailSharedComponents";

export default function AutoReplySettingsPage() {
    const [connections, setConnections] = useState([]);
    const [selectedConnId, setSelectedConnId] = useState("");
    const [capabilities, setCapabilities] = useState({});
    const [recentLogs, setRecentLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const [form, setForm] = useState({
        is_enabled: false,
        start_at: "",
        end_at: "",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        subject_template: "Out of Office: Re: {{subject}}",
        body_html: "",
        audience_scope: "ALL",
        loop_protection_hours: 24,
        exclude_bulk_headers: true
    });

    const loadConnections = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getMailConnections();
            const list = res.data?.connections || [];
            setConnections(list);
            if (list.length > 0 && !selectedConnId) {
                setSelectedConnId(String(list[0].id));
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load mailboxes.");
        } finally {
            setLoading(false);
        }
    }, [selectedConnId]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadConnections();
        }, 0);
        return () => clearTimeout(t);
    }, [loadConnections]);

    useEffect(() => {
        if (!selectedConnId) return;
        (async () => {
            try {
                const res = await getMailAutoReply(selectedConnId);
                const cfg = res.data?.config || {};
                setCapabilities(res.data?.capabilities || {});
                setRecentLogs(res.data?.recentLogs || []);
                setForm({
                    is_enabled: Boolean(cfg.is_enabled),
                    start_at: cfg.start_at ? new Date(cfg.start_at).toISOString().slice(0, 16) : "",
                    end_at: cfg.end_at ? new Date(cfg.end_at).toISOString().slice(0, 16) : "",
                    timezone: cfg.timezone || "UTC",
                    subject_template: cfg.subject_template || "Out of Office: Re: {{subject}}",
                    body_html: cfg.body_html || "",
                    audience_scope: cfg.audience_scope || "ALL",
                    loop_protection_hours: cfg.loop_protection_hours || 24,
                    exclude_bulk_headers: cfg.exclude_bulk_headers !== false
                });
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to load auto-reply settings.");
            }
        })();
    }, [selectedConnId]);

    const handleSave = async (e) => {
        e.preventDefault();
        if (!selectedConnId) return;
        setSaving(true);
        try {
            const res = await saveMailAutoReply(selectedConnId, {
                ...form,
                start_at: form.start_at ? new Date(form.start_at).toISOString() : null,
                end_at: form.end_at ? new Date(form.end_at).toISOString() : null
            });
            toast.success(`Auto-reply saved (${res.data?.sync_mode}).`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save auto-reply.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-08" />
            <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-5">
                <div>
                    <h1 className="text-xl font-bold text-[#17365D]">Auto-Reply &amp; Out-of-Office Settings</h1>
                    <p className="text-xs text-[#5B6573]">
                        Configure scheduled automatic replies with template variables and RFC 3834 loop protection.
                    </p>
                </div>

                {loading ? (
                    <MailLoadingSkeleton rows={4} />
                ) : error ? (
                    <MailErrorState message={error} onRetry={loadConnections} />
                ) : connections.length === 0 ? (
                    <MailEmptyState
                        title="No mailboxes available"
                        description="Connect a mailbox first before configuring auto-reply rules."
                    />
                ) : (
                    <form onSubmit={handleSave} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
                            <div className="flex items-center gap-3">
                                <label className="text-xs font-semibold text-[#5B6573]">Mailbox:</label>
                                <select
                                    value={selectedConnId}
                                    onChange={(e) => setSelectedConnId(e.target.value)}
                                    className="text-xs border border-[#E2E8F0] rounded-lg px-3 py-2"
                                >
                                    {connections.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.email_address} ({c.provider_type})
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-[#17365D] border border-blue-200">
                                <Clock className="w-3.5 h-3.5 text-[#2878C7]" />
                                {capabilities.supportsAutoReply
                                    ? "Native Provider Auto-Reply Sync"
                                    : "Interlink Sync Poller Fallback (IMAP)"}
                            </span>
                        </div>

                        <label className="inline-flex items-center gap-2 text-xs font-bold text-[#17212F] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={form.is_enabled}
                                onChange={(e) => setForm({ ...form, is_enabled: e.target.checked })}
                            />
                            <span>Enable Automatic Replies</span>
                        </label>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Start Date/Time (Optional)</label>
                                <input
                                    type="datetime-local"
                                    value={form.start_at}
                                    onChange={(e) => setForm({ ...form, start_at: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">End Date/Time (Optional)</label>
                                <input
                                    type="datetime-local"
                                    value={form.end_at}
                                    onChange={(e) => setForm({ ...form, end_at: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Audience Scope</label>
                                <select
                                    value={form.audience_scope}
                                    onChange={(e) => setForm({ ...form, audience_scope: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                >
                                    <option value="ALL">All Senders</option>
                                    <option value="INTERNAL_ONLY">Internal Directory Only</option>
                                    <option value="EXTERNAL_ONLY">External Senders Only</option>
                                </select>
                            </div>
                        </div>

                        <div className="text-xs">
                            <label className="block font-semibold text-[#5B6573] mb-1">Subject Template</label>
                            <input
                                type="text"
                                value={form.subject_template}
                                onChange={(e) => setForm({ ...form, subject_template: e.target.value })}
                                className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                            />
                        </div>

                        <div className="text-xs">
                            <label className="block font-semibold text-[#5B6573] mb-1">Auto-Reply Message Template</label>
                            <ReactQuill theme="snow" value={form.body_html} onChange={(val) => setForm({ ...form, body_html: val })} />
                        </div>

                        {/* Loop Protection Card */}
                        <div className="bg-[#F6F8FB] border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
                            <p className="font-bold text-[#17365D] flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Loop Protection Safeguards
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                                <div>
                                    <label className="block font-semibold text-[#5B6573] mb-1">
                                        Cooldown per Sender (Hours)
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={720}
                                        value={form.loop_protection_hours}
                                        onChange={(e) => setForm({ ...form, loop_protection_hours: Number(e.target.value) })}
                                        className="w-full border border-[#E2E8F0] rounded-lg px-3 py-1.5 bg-white"
                                    />
                                </div>
                                <label className="inline-flex items-center gap-2 text-[#17212F] mt-4">
                                    <input
                                        type="checkbox"
                                        checked={form.exclude_bulk_headers}
                                        onChange={(e) => setForm({ ...form, exclude_bulk_headers: e.target.checked })}
                                    />
                                    <span>Skip Auto-Submitted, Precedence: bulk/list, List-Unsubscribe, and noreply senders</span>
                                </label>
                            </div>
                        </div>

                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                            >
                                <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : "Save Auto-Reply Settings"}
                            </button>
                        </div>
                    </form>
                )}

                {recentLogs.length > 0 && (
                    <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
                        <div className="px-4 py-3 border-b border-[#E2E8F0] text-xs font-bold text-[#17365D]">
                            Recent Auto-Reply Cooldown Log
                        </div>
                        <table className="w-full text-xs">
                            <thead className="bg-[#F6F8FB] text-[#5B6573]">
                                <tr>
                                    <th className="p-2.5 text-left">Recipient</th>
                                    <th className="p-2.5 text-left">Subject Sent</th>
                                    <th className="p-2.5 text-left">Last Replied At</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                                {recentLogs.map((l) => (
                                    <tr key={l.id}>
                                        <td className="p-2.5 font-medium">{l.recipient_email_normalized}</td>
                                        <td className="p-2.5 text-[#5B6573]">{l.subject_sent}</td>
                                        <td className="p-2.5 text-[#5B6573]">{new Date(l.last_replied_at).toLocaleString()}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
