import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import ReactQuill from "react-quill-new";
import "react-quill-new/dist/quill.snow.css";
import { Send, Save, ShieldCheck, AlertTriangle, Plus, X, ArrowLeft } from "lucide-react";
import toast from "react-hot-toast";
import {
    getMailConnections,
    getMailDirectory,
    previewMailCcBccRules,
    sendMailMessage,
    saveMailDraft
} from "../../api/mailApi";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailEmptyState
} from "./MailSharedComponents";

function RecipientChipInput({ label, recipients, onChange, directory = [] }) {
    const [input, setInput] = useState("");
    const [showSuggest, setShowSuggest] = useState(false);

    const addEmail = (email, name = "") => {
        const clean = String(email || "").trim().toLowerCase();
        if (!clean || !clean.includes("@")) return;
        if (recipients.some((r) => r.email === clean)) return;
        onChange([...recipients, { name, email: clean }]);
        setInput("");
        setShowSuggest(false);
    };

    const filtered = input.trim()
        ? directory
              .filter(
                  (d) =>
                      d.email_address.toLowerCase().includes(input.toLowerCase()) ||
                      d.display_name.toLowerCase().includes(input.toLowerCase())
              )
              .slice(0, 6)
        : [];

    return (
        <div className="relative">
            <div className="flex flex-wrap items-center gap-1.5 border border-[#E2E8F0] rounded-lg px-3 py-1.5 bg-white focus-within:border-[#2878C7]">
                <span className="text-xs font-semibold text-[#5B6573] w-10 shrink-0">{label}:</span>
                {recipients.map((r) => (
                    <span
                        key={r.email}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-xs text-[#17365D]"
                    >
                        <span>{r.name ? `${r.name} <${r.email}>` : r.email}</span>
                        <button
                            type="button"
                            onClick={() => onChange(recipients.filter((x) => x.email !== r.email))}
                            className="text-[#5B6573] hover:text-rose-600 cursor-pointer"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                ))}
                <input
                    type="text"
                    value={input}
                    onFocus={() => setShowSuggest(true)}
                    onBlur={() => setTimeout(() => setShowSuggest(false), 180)}
                    onChange={(e) => {
                        setInput(e.target.value);
                        setShowSuggest(true);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            addEmail(input);
                        }
                    }}
                    placeholder="Type email or search company directory..."
                    className="flex-1 min-w-[180px] text-xs py-1 focus:outline-none"
                />
                {input.includes("@") && (
                    <button
                        type="button"
                        onClick={() => addEmail(input)}
                        className="text-xs text-[#2878C7] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                    >
                        <Plus className="w-3 h-3" /> Add
                    </button>
                )}
            </div>
            {showSuggest && filtered.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-[#E2E8F0] rounded-lg shadow-lg max-h-48 overflow-y-auto">
                    {filtered.map((d) => (
                        <button
                            type="button"
                            key={d.id}
                            onMouseDown={() => addEmail(d.email_address, d.display_name)}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-[#F6F8FB] flex items-center justify-between cursor-pointer"
                        >
                            <span>
                                <strong className="text-[#17212F]">{d.display_name}</strong>{" "}
                                <span className="text-[#5B6573]">&lt;{d.email_address}&gt;</span>
                            </span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-[#5B6573]">
                                {d.entry_type}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function ComposeEmailPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [connections, setConnections] = useState([]);
    const [directory, setDirectory] = useState([]);
    const [loading, setLoading] = useState(true);

    const [connectionId, setConnectionId] = useState(searchParams.get("connectionId") || "");
    const [to, setTo] = useState(() => {
        const preTo = searchParams.get("to");
        return preTo ? [{ name: "", email: preTo }] : [];
    });
    const [cc, setCc] = useState([]);
    const [bcc, setBcc] = useState([]);
    const [subject, setSubject] = useState(searchParams.get("subject") || "");
    const [html, setHtml] = useState("");
    const [sending, setSending] = useState(false);

    const [rulePreview, setRulePreview] = useState(null);

    useEffect(() => {
        (async () => {
            try {
                const [connRes, dirRes] = await Promise.all([
                    getMailConnections(),
                    getMailDirectory()
                ]);
                const sendable = (connRes.data?.connections || []).filter(
                    (c) => c.access_role !== "READ_ONLY" && c.status !== "DISCONNECTED"
                );
                setConnections(sendable);
                if (sendable.length > 0) {
                    setConnectionId((prev) => prev || String(sendable[0].id));
                }
                setDirectory(dirRes.data?.entries || []);
            } catch (err) {
                toast.error(err.response?.data?.message || "Failed to load compose context.");
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    // Live Automatic CC/BCC Rules Preview whenever recipients or subject change
    useEffect(() => {
        if (!connectionId || to.length === 0) {
            const t = setTimeout(() => setRulePreview(null), 0);
            return () => clearTimeout(t);
        }
        const timer = setTimeout(async () => {
            try {
                const res = await previewMailCcBccRules({
                    connectionId: Number(connectionId),
                    to,
                    cc,
                    bcc,
                    subject
                });
                setRulePreview(res.data);
            } catch {
                // Ignore transient rule preview errors while typing
            }
        }, 350);
        return () => clearTimeout(timer);
    }, [connectionId, to, cc, bcc, subject]);

    const handleSend = async () => {
        if (!connectionId) return toast.error("Select a sender mailbox.");
        if (to.length === 0) return toast.error("Add at least one recipient.");
        setSending(true);
        try {
            const res = await sendMailMessage({
                connectionId: Number(connectionId),
                to,
                cc,
                bcc,
                subject,
                html,
                inReplyTo: searchParams.get("inReplyTo") || null
            });
            const appliedCount = res.data?.appliedRules?.length || 0;
            toast.success(
                appliedCount > 0
                    ? `Email sent (${appliedCount} automatic CC/BCC rule(s) applied).`
                    : "Email sent successfully."
            );
            navigate("/mail");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to send email.");
        } finally {
            setSending(false);
        }
    };

    const handleSaveDraft = async () => {
        if (!connectionId) return toast.error("Select a sender mailbox.");
        try {
            await saveMailDraft({
                connectionId: Number(connectionId),
                to,
                cc,
                bcc,
                subject,
                html
            });
            toast.success("Draft saved.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save draft.");
        }
    };

    return (
        <div className="min-h-screen bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-02" />
            <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-4">
                <div className="flex items-center justify-between">
                    <button
                        onClick={() => navigate("/mail")}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                    >
                        <ArrowLeft className="w-4 h-4" /> Back to Unified Mailbox
                    </button>
                    <h1 className="text-lg font-bold text-[#17365D]">Compose Business Email</h1>
                </div>

                {loading ? (
                    <MailLoadingSkeleton rows={5} />
                ) : connections.length === 0 ? (
                    <MailEmptyState
                        title="No send-enabled mailbox connected"
                        description="Connect a personal or delegated shared mailbox with send access before composing email."
                        actionLabel="Go to Mailbox Connections"
                        onAction={() => navigate("/mail/connections")}
                    />
                ) : (
                    <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 space-y-3">
                        <div className="flex items-center gap-3">
                            <label className="text-xs font-semibold text-[#5B6573] w-14 shrink-0">From:</label>
                            <select
                                value={connectionId}
                                onChange={(e) => setConnectionId(e.target.value)}
                                className="flex-1 text-xs border border-[#E2E8F0] rounded-lg px-3 py-2 bg-white focus:outline-none focus:border-[#2878C7]"
                            >
                                {connections.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.display_name ? `${c.display_name} <${c.email_address}>` : c.email_address} ({c.mailbox_type})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <RecipientChipInput label="To" recipients={to} onChange={setTo} directory={directory} />
                        <RecipientChipInput label="CC" recipients={cc} onChange={setCc} directory={directory} />
                        <RecipientChipInput label="BCC" recipients={bcc} onChange={setBcc} directory={directory} />

                        <div className="flex items-center gap-3 border border-[#E2E8F0] rounded-lg px-3 py-1.5">
                            <span className="text-xs font-semibold text-[#5B6573] w-14 shrink-0">Subject:</span>
                            <input
                                type="text"
                                value={subject}
                                onChange={(e) => setSubject(e.target.value)}
                                placeholder="Enter email subject..."
                                className="flex-1 text-xs py-1 focus:outline-none"
                            />
                        </div>

                        {/* Live Automatic CC/BCC Rules Preview */}
                        {rulePreview && (rulePreview.addedCc?.length > 0 || rulePreview.addedBcc?.length > 0 || rulePreview.conflicts?.length > 0) && (
                            <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 text-xs space-y-1.5">
                                <div className="flex items-center gap-2 font-bold text-[#17365D]">
                                    <ShieldCheck className="w-4 h-4 text-[#2878C7]" />
                                    <span>Automatic CC/BCC Rule Preview ({rulePreview.matchedRules.length} approved rule(s) matched)</span>
                                </div>
                                {rulePreview.addedCc?.length > 0 && (
                                    <p className="text-[#17212F]">
                                        <strong>Auto-CC:</strong> {rulePreview.addedCc.map((a) => `${a.email} (${a.ruleName})`).join(", ")}
                                    </p>
                                )}
                                {rulePreview.addedBcc?.length > 0 && (
                                    <p className="text-[#17212F]">
                                        <strong>Auto-BCC:</strong> {rulePreview.addedBcc.map((a) => `${a.email} (${a.ruleName})`).join(", ")}
                                    </p>
                                )}
                                {rulePreview.conflicts?.length > 0 && (
                                    <div className="pt-1 text-amber-800 flex items-start gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                        <span>
                                            Conflict resolved: {rulePreview.conflicts.map((c) => `${c.email} — ${c.resolution}`).join("; ")}
                                        </span>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="pt-1">
                            <ReactQuill
                                theme="snow"
                                value={html}
                                onChange={setHtml}
                                placeholder="Write your message..."
                                className="bg-white rounded-lg"
                            />
                        </div>

                        <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E2E8F0]">
                            <button
                                type="button"
                                onClick={handleSaveDraft}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                            >
                                <Save className="w-3.5 h-3.5" /> Save Draft
                            </button>
                            <button
                                type="button"
                                onClick={handleSend}
                                disabled={sending}
                                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                            >
                                <Send className="w-3.5 h-3.5" /> {sending ? "Sending..." : "Send Email"}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
