import { useState, useEffect, useCallback } from "react";
import {
    GitBranch,
    Plus,
    Play,
    CheckCircle,
    Trash2,
    AlertTriangle,
    ShieldCheck,
    X
} from "lucide-react";
import toast from "react-hot-toast";
import {
    getMailRules,
    createMailRule,
    approveMailRule,
    deleteMailRule,
    previewMailCcBccRules,
    getMailRuleExecutions
} from "../../api/mailApi";
import { usePermission } from "../../context/PermissionContext";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailErrorState,
    MailEmptyState
} from "./MailSharedComponents";

export default function MailAutomationRulesPage() {
    const { hasPermission } = usePermission();
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const isAdmin = ["admin", "super admin", "super_admin", "developer"].includes(String(user.role || "").toLowerCase());
    const canManageRules = isAdmin || hasPermission("mail_rules", "write");

    const [tab, setTab] = useState("rules");
    const [rules, setRules] = useState([]);
    const [executions, setExecutions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // Simulator state
    const [simTo, setSimTo] = useState("");
    const [simSubject, setSimSubject] = useState("");
    const [simResult, setSimResult] = useState(null);
    const [simRunning, setSimRunning] = useState(false);

    // Create Rule Modal
    const [showCreate, setShowCreate] = useState(false);
    const [form, setForm] = useState({
        name: "",
        description: "",
        rule_category: "OUTBOUND_CC_BCC",
        priority_order: 100,
        conflict_strategy: "MERGE_DEDUPE",
        condField: "to_domain",
        condOperator: "neq",
        condValue: "",
        addCc: "",
        addBcc: "",
        applyLabel: ""
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [rRes, eRes] = await Promise.all([
                getMailRules(),
                getMailRuleExecutions().catch(() => ({ data: { executions: [] } }))
            ]);
            setRules(rRes.data?.rules || []);
            setExecutions(eRes.data?.executions || []);
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load email automation rules.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => {
            loadAll();
        }, 0);
        return () => clearTimeout(t);
    }, [loadAll]);

    const handleCreateRule = async (e) => {
        e.preventDefault();
        try {
            const parseEmails = (str) =>
                String(str || "")
                    .split(",")
                    .map((s) => s.trim().toLowerCase())
                    .filter((s) => s.includes("@"))
                    .map((email) => ({ email }));

            await createMailRule({
                name: form.name,
                description: form.description,
                rule_category: form.rule_category,
                priority_order: Number(form.priority_order) || 100,
                conflict_strategy: form.conflict_strategy,
                conditions: {
                    match: "ALL",
                    rules: [
                        {
                            field: form.condField,
                            operator: form.condOperator,
                            value: form.condValue
                        }
                    ]
                },
                actions:
                    form.rule_category === "OUTBOUND_CC_BCC"
                        ? { add_cc: parseEmails(form.addCc), add_bcc: parseEmails(form.addBcc) }
                        : { apply_label: form.applyLabel || "Triage" }
            });
            toast.success("Rule created.");
            setShowCreate(false);
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create rule.");
        }
    };

    const handleApprove = async (rule) => {
        try {
            await approveMailRule(rule.id, !rule.is_approved);
            toast.success(!rule.is_approved ? "Rule approved and active." : "Rule approval revoked.");
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update approval.");
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm("Delete this automation rule?")) return;
        try {
            await deleteMailRule(id);
            toast.success("Rule deleted.");
            await loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete rule.");
        }
    };

    const handleRunSimulation = async (e) => {
        e.preventDefault();
        setSimRunning(true);
        try {
            const toList = simTo
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
            const res = await previewMailCcBccRules({ to: toList, subject: simSubject });
            setSimResult(res.data);
        } catch (err) {
            toast.error(err.response?.data?.message || "Simulation failed.");
        } finally {
            setSimRunning(false);
        }
    };

    return (
        <div className="min-h-full bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-05" />
            <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-bold text-[#17365D]">Email Automation &amp; Automatic CC/BCC Rules</h1>
                        <p className="text-xs text-[#5B6573]">
                            Govern approved outbound CC/BCC rules and inbound triage rules with live preview, conflict resolution, and audit trails.
                        </p>
                    </div>
                    {canManageRules && (
                        <button
                            onClick={() => setShowCreate(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" /> New Rule
                        </button>
                    )}
                </div>

                {/* Sub-tabs */}
                <div className="flex gap-2 border-b border-[#E2E8F0]">
                    {[
                        { key: "rules", label: `Rules (${rules.length})` },
                        { key: "simulator", label: "Preview & Conflict Simulator" },
                        { key: "executions", label: `Execution Audit (${executions.length})` }
                    ].map((t) => (
                        <button
                            key={t.key}
                            onClick={() => setTab(t.key)}
                            className={`px-4 py-2 text-xs font-semibold border-b-2 cursor-pointer ${
                                tab === t.key
                                    ? "border-[#2878C7] text-[#17365D]"
                                    : "border-transparent text-[#5B6573] hover:text-[#17212F]"
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                {loading ? (
                    <MailLoadingSkeleton rows={4} />
                ) : error ? (
                    <MailErrorState message={error} onRetry={loadAll} />
                ) : tab === "rules" ? (
                    rules.length === 0 ? (
                        <MailEmptyState
                            title="No email automation rules configured"
                            description="Create approved CC/BCC compliance rules or inbound triage rules with priority ordering."
                            actionLabel={canManageRules ? "Create First Rule" : null}
                            onAction={() => setShowCreate(true)}
                        />
                    ) : (
                        <div className="space-y-3">
                            {rules.map((r) => (
                                <div key={r.id} className="bg-white border border-[#E2E8F0] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <GitBranch className="w-4 h-4 text-[#2878C7]" />
                                            <span className="text-sm font-bold text-[#17212F]">{r.name}</span>
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-[#17365D]">
                                                {r.rule_category}
                                            </span>
                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-[#2878C7]">
                                                Priority {r.priority_order} · {r.conflict_strategy}
                                            </span>
                                            <span
                                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                    r.is_approved
                                                        ? "bg-emerald-50 text-emerald-700"
                                                        : "bg-amber-50 text-amber-700"
                                                }`}
                                            >
                                                {r.is_approved ? "APPROVED" : "PENDING APPROVAL"}
                                            </span>
                                        </div>
                                        {r.description && <p className="text-xs text-[#5B6573]">{r.description}</p>}
                                        <p className="text-[11px] font-mono text-[#5B6573]">
                                            Conditions: {JSON.stringify(r.conditions)} → Actions: {JSON.stringify(r.actions)}
                                        </p>
                                    </div>
                                    {canManageRules && (
                                        <div className="flex items-center gap-2">
                                            <button
                                                onClick={() => handleApprove(r)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17365D] hover:bg-[#F6F8FB] cursor-pointer"
                                            >
                                                <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                                                {r.is_approved ? "Revoke Approval" : "Approve"}
                                            </button>
                                            <button
                                                onClick={() => handleDelete(r.id)}
                                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )
                ) : tab === "simulator" ? (
                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                        <form onSubmit={handleRunSimulation} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                            <div>
                                <label className="block text-xs font-semibold text-[#5B6573] mb-1">Sample Recipient(s) (comma-separated)</label>
                                <input
                                    type="text"
                                    required
                                    placeholder="client@external.com"
                                    value={simTo}
                                    onChange={(e) => setSimTo(e.target.value)}
                                    className="w-full text-xs border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-[#5B6573] mb-1">Sample Subject</label>
                                <input
                                    type="text"
                                    placeholder="Contract Proposal"
                                    value={simSubject}
                                    onChange={(e) => setSimSubject(e.target.value)}
                                    className="w-full text-xs border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={simRunning}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4578] cursor-pointer"
                            >
                                <Play className="w-3.5 h-3.5" /> {simRunning ? "Simulating..." : "Run Dry-Run Preview"}
                            </button>
                        </form>

                        {simResult && (
                            <div className="bg-[#F6F8FB] border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
                                <p className="font-bold text-[#17365D] flex items-center gap-1.5">
                                    <ShieldCheck className="w-4 h-4 text-[#2878C7]" />
                                    Matched Rules: {simResult.matchedRules?.length || 0}
                                </p>
                                <p>
                                    <strong>Added CC:</strong>{" "}
                                    {simResult.addedCc?.length
                                        ? simResult.addedCc.map((a) => `${a.email} (${a.ruleName})`).join(", ")
                                        : "None"}
                                </p>
                                <p>
                                    <strong>Added BCC:</strong>{" "}
                                    {simResult.addedBcc?.length
                                        ? simResult.addedBcc.map((a) => `${a.email} (${a.ruleName})`).join(", ")
                                        : "None"}
                                </p>
                                {simResult.conflicts?.length > 0 && (
                                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-900 space-y-1">
                                        <p className="font-bold flex items-center gap-1.5">
                                            <AlertTriangle className="w-3.5 h-3.5" /> Conflicts Detected &amp; Resolved
                                        </p>
                                        {simResult.conflicts.map((c, idx) => (
                                            <p key={idx}>
                                                {c.email} ({c.type}): {c.resolution}
                                            </p>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                            <thead className="org-themed-thead bg-[#F6F8FB] text-[#17365D] border-b border-[#E2E8F0]">
                                <tr>
                                    <th className="p-3 text-left">Time</th>
                                    <th className="p-3 text-left">Rule</th>
                                    <th className="p-3 text-left">Direction</th>
                                    <th className="p-3 text-left">Mode</th>
                                    <th className="p-3 text-left">Applied Actions / Conflict</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                                {executions.map((ex) => (
                                    <tr key={ex.id}>
                                        <td className="p-3 text-[#5B6573]">{new Date(ex.executed_at).toLocaleString()}</td>
                                        <td className="p-3 font-semibold text-[#17212F]">{ex.rule_name || `Rule #${ex.rule_id}`}</td>
                                        <td className="p-3">{ex.direction}</td>
                                        <td className="p-3">{ex.is_dry_run ? "Dry Run" : "Live"}</td>
                                        <td className="p-3 font-mono text-[11px] text-[#5B6573]">
                                            {JSON.stringify(ex.applied_actions)}
                                            {ex.conflict_resolution && ` | Conflict: ${ex.conflict_resolution}`}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Create Rule Modal */}
            {showCreate && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleCreateRule}
                        className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl max-w-lg w-full p-5 space-y-3 text-xs"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17365D]">Create Email Automation Rule</h3>
                            <button type="button" onClick={() => setShowCreate(false)} className="cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div>
                            <label className="block font-semibold text-[#5B6573] mb-1">Rule Name</label>
                            <input
                                type="text"
                                required
                                value={form.name}
                                onChange={(e) => setForm({ ...form, name: e.target.value })}
                                className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Category</label>
                                <select
                                    value={form.rule_category}
                                    onChange={(e) => setForm({ ...form, rule_category: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                >
                                    <option value="OUTBOUND_CC_BCC">Automatic CC/BCC (Outbound)</option>
                                    <option value="INBOUND_TRIAGE">Inbound Triage</option>
                                </select>
                            </div>
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Conflict Strategy</label>
                                <select
                                    value={form.conflict_strategy}
                                    onChange={(e) => setForm({ ...form, conflict_strategy: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                >
                                    <option value="MERGE_DEDUPE">Merge &amp; Deduplicate</option>
                                    <option value="HIGHER_PRIORITY_WINS">Higher Priority Wins</option>
                                    <option value="STOP_ON_MATCH">Stop on Match</option>
                                </select>
                            </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <select
                                value={form.condField}
                                onChange={(e) => setForm({ ...form, condField: e.target.value })}
                                className="border border-[#E2E8F0] rounded-lg px-2 py-2"
                            >
                                <option value="to_domain">To Domain</option>
                                <option value="to_email">To Email</option>
                                <option value="from_email">From Email</option>
                                <option value="subject">Subject</option>
                            </select>
                            <select
                                value={form.condOperator}
                                onChange={(e) => setForm({ ...form, condOperator: e.target.value })}
                                className="border border-[#E2E8F0] rounded-lg px-2 py-2"
                            >
                                <option value="contains">Contains</option>
                                <option value="eq">Equals</option>
                                <option value="neq">Not Equals</option>
                                <option value="ends_with">Ends With</option>
                            </select>
                            <input
                                type="text"
                                required
                                placeholder="value (e.g. client.com)"
                                value={form.condValue}
                                onChange={(e) => setForm({ ...form, condValue: e.target.value })}
                                className="border border-[#E2E8F0] rounded-lg px-2 py-2"
                            />
                        </div>
                        {form.rule_category === "OUTBOUND_CC_BCC" ? (
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-semibold text-[#5B6573] mb-1">Auto-CC (comma emails)</label>
                                    <input
                                        type="text"
                                        placeholder="team@company.com"
                                        value={form.addCc}
                                        onChange={(e) => setForm({ ...form, addCc: e.target.value })}
                                        className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                    />
                                </div>
                                <div>
                                    <label className="block font-semibold text-[#5B6573] mb-1">Auto-BCC (comma emails)</label>
                                    <input
                                        type="text"
                                        placeholder="compliance@company.com"
                                        value={form.addBcc}
                                        onChange={(e) => setForm({ ...form, addBcc: e.target.value })}
                                        className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div>
                                <label className="block font-semibold text-[#5B6573] mb-1">Apply Label / Folder</label>
                                <input
                                    type="text"
                                    placeholder="VIP / Support"
                                    value={form.applyLabel}
                                    onChange={(e) => setForm({ ...form, applyLabel: e.target.value })}
                                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                                />
                            </div>
                        )}
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 border border-[#E2E8F0] rounded-lg cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-[#2878C7] text-white font-semibold rounded-lg cursor-pointer">
                                Save Rule
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
