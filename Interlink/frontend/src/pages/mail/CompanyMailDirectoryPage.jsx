import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { BookUser, RefreshCw, Search, Plus, PenSquare, Trash2, Copy, X } from "lucide-react";
import toast from "react-hot-toast";
import {
    getMailDirectory,
    createMailDirectoryEntry,
    deleteMailDirectoryEntry,
    syncMailDirectory
} from "../../api/mailApi";
import { usePermission } from "../../context/PermissionContext";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailErrorState,
    MailEmptyState
} from "./MailSharedComponents";

const ENTRY_TYPES = [
    { key: "ALL", label: "All Entries" },
    { key: "EMPLOYEE", label: "Employees" },
    { key: "DEPARTMENT", label: "Departments" },
    { key: "SHARED_MAILBOX", label: "Shared Mailboxes" },
    { key: "GROUP", label: "Groups" },
    { key: "ALIAS", label: "Aliases" },
    { key: "DISTRIBUTION_LIST", label: "Distribution Lists" }
];

export default function CompanyMailDirectoryPage() {
    const navigate = useNavigate();
    const { hasPermission } = usePermission();
    const user = JSON.parse(localStorage.getItem("user") || "{}");
    const isAdmin = ["admin", "super admin", "super_admin", "developer"].includes(String(user.role || "").toLowerCase());
    const canEditDir = isAdmin || hasPermission("mail_directory", "write");

    const [entries, setEntries] = useState([]);
    const [entryType, setEntryType] = useState("ALL");
    const [q, setQ] = useState("");
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [error, setError] = useState("");

    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({
        entry_type: "ALIAS",
        display_name: "",
        email_address: "",
        description: "",
        membersRaw: ""
    });

    const loadDirectory = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getMailDirectory({ q, entryType });
            setEntries(res.data?.entries || []);
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load company mail directory.");
        } finally {
            setLoading(false);
        }
    }, [q, entryType]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadDirectory();
        }, 0);
        return () => clearTimeout(t);
    }, [loadDirectory]);

    const handleSyncDirectory = async () => {
        setSyncing(true);
        try {
            const res = await syncMailDirectory();
            toast.success(`Synchronized ${res.data?.syncedCount || 0} directory entries.`);
            await loadDirectory();
        } catch (err) {
            toast.error(err.response?.data?.message || "Directory sync failed.");
        } finally {
            setSyncing(false);
        }
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        try {
            const members = form.membersRaw
                .split(",")
                .map((s) => s.trim().toLowerCase())
                .filter((s) => s.includes("@"));
            await createMailDirectoryEntry({
                entry_type: form.entry_type,
                display_name: form.display_name,
                email_address: form.email_address,
                description: form.description,
                members
            });
            toast.success("Directory entry added.");
            setShowModal(false);
            setForm({ entry_type: "ALIAS", display_name: "", email_address: "", description: "", membersRaw: "" });
            await loadDirectory();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to add directory entry.");
        }
    };

    const handleDelete = async (id) => {
        try {
            await deleteMailDirectoryEntry(id);
            toast.success("Entry removed.");
            await loadDirectory();
        } catch {
            toast.error("Failed to remove entry.");
        }
    };

    return (
        <div className="min-h-full bg-[#F6F8FB]">
            <MailModuleNav screenId="MAIL-06" />
            <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-bold text-[#17365D]">Company Mail Directory</h1>
                        <p className="text-xs text-[#5B6573]">
                            Unified directory of employee addresses, departments, shared mailboxes, groups, aliases, and distribution lists.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        {canEditDir && (
                            <>
                                <button
                                    onClick={handleSyncDirectory}
                                    disabled={syncing}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] cursor-pointer"
                                >
                                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
                                    {syncing ? "Syncing..." : "Sync Directory"}
                                </button>
                                <button
                                    onClick={() => setShowModal(true)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                                >
                                    <Plus className="w-3.5 h-3.5" /> Add Alias / Group / DL
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Filters */}
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-1.5">
                        {ENTRY_TYPES.map((t) => (
                            <button
                                key={t.key}
                                onClick={() => setEntryType(t.key)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                    entryType === t.key
                                        ? "bg-[#17365D] text-white"
                                        : "text-[#5B6573] hover:bg-[#F6F8FB]"
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                    <div className="relative min-w-[240px]">
                        <Search className="w-4 h-4 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            placeholder="Search name, email, department..."
                            className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#E2E8F0] rounded-lg bg-[#F6F8FB]"
                        />
                    </div>
                </div>

                {loading ? (
                    <MailLoadingSkeleton rows={5} />
                ) : error ? (
                    <MailErrorState message={error} onRetry={loadDirectory} />
                ) : entries.length === 0 ? (
                    <MailEmptyState
                        isSearch={Boolean(q)}
                        title={q ? "No matching directory entries" : "Company mail directory is empty"}
                        description={
                            q
                                ? "Try a different name, address, or category filter."
                                : "Click Sync Directory to import active employees, departments, and connected shared mailboxes."
                        }
                        actionLabel={!q && canEditDir ? "Sync Directory Now" : null}
                        onAction={handleSyncDirectory}
                    />
                ) : (
                    <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                            <thead className="org-themed-thead bg-[#F6F8FB] text-[#17365D] border-b border-[#E2E8F0]">
                                <tr>
                                    <th className="p-3 text-left">Name</th>
                                    <th className="p-3 text-left">Email Address</th>
                                    <th className="p-3 text-left">Type</th>
                                    <th className="p-3 text-left">Department / Source</th>
                                    <th className="p-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                                {entries.map((entry) => (
                                    <tr key={entry.id} className="hover:bg-[#F6F8FB]">
                                        <td className="p-3 font-semibold text-[#17212F]">
                                            <div className="flex items-center gap-2">
                                                <BookUser className="w-4 h-4 text-[#2878C7]" />
                                                <span>{entry.display_name}</span>
                                            </div>
                                            {entry.description && (
                                                <p className="text-[11px] font-normal text-[#5B6573] ml-6">{entry.description}</p>
                                            )}
                                        </td>
                                        <td className="p-3 font-mono text-[#17212F]">{entry.email_address}</td>
                                        <td className="p-3">
                                            <span className="px-2 py-0.5 rounded bg-slate-100 text-[#17365D] font-semibold text-[10px]">
                                                {entry.entry_type}
                                            </span>
                                        </td>
                                        <td className="p-3 text-[#5B6573]">
                                            {entry.department_name || entry.source_type}
                                        </td>
                                        <td className="p-3 text-right space-x-1.5">
                                            <button
                                                onClick={() => {
                                                    navigator.clipboard?.writeText(entry.email_address);
                                                    toast.success("Copied email address.");
                                                }}
                                                title="Copy Email"
                                                className="p-1.5 rounded border border-[#E2E8F0] text-[#5B6573] hover:text-[#17212F] cursor-pointer"
                                            >
                                                <Copy className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                onClick={() => navigate(`/mail/compose?to=${encodeURIComponent(entry.email_address)}`)}
                                                title="Compose Email"
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#2878C7] text-white font-semibold cursor-pointer"
                                            >
                                                <PenSquare className="w-3 h-3" /> Email
                                            </button>
                                            {canEditDir && entry.source_type === "MANUAL" && (
                                                <button
                                                    onClick={() => handleDelete(entry.id)}
                                                    className="p-1.5 rounded border border-rose-200 text-rose-600 cursor-pointer"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {showModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreate} className="bg-white border border-[#E2E8F0] rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17365D]">Add Directory Entry</h3>
                            <button type="button" onClick={() => setShowModal(false)} className="cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <select
                            value={form.entry_type}
                            onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
                            className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                        >
                            <option value="ALIAS">Alias</option>
                            <option value="GROUP">Group</option>
                            <option value="DISTRIBUTION_LIST">Distribution List</option>
                            <option value="DEPARTMENT">Department Address</option>
                            <option value="SHARED_MAILBOX">Shared Mailbox</option>
                        </select>
                        <input
                            type="text"
                            required
                            placeholder="Display Name (e.g. Billing Support)"
                            value={form.display_name}
                            onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                            className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                        />
                        <input
                            type="email"
                            required
                            placeholder="billing@company.com"
                            value={form.email_address}
                            onChange={(e) => setForm({ ...form, email_address: e.target.value })}
                            className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                        />
                        <input
                            type="text"
                            placeholder="Description (optional)"
                            value={form.description}
                            onChange={(e) => setForm({ ...form, description: e.target.value })}
                            className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                        />
                        <input
                            type="text"
                            placeholder="Members (comma-separated emails, optional)"
                            value={form.membersRaw}
                            onChange={(e) => setForm({ ...form, membersRaw: e.target.value })}
                            className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2"
                        />
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 border border-[#E2E8F0] rounded-lg cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 bg-[#2878C7] text-white font-semibold rounded-lg cursor-pointer">
                                Save Entry
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
