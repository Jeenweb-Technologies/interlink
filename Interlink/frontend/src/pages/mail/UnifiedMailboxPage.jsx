import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import DOMPurify from "dompurify";
import { useSubSidebarOverride } from "../../context/SubSidebarContext";
import {
    Inbox,
    Send,
    FileText,
    Archive,
    Star,
    Search,
    RefreshCw,
    PenSquare,
    MailOpen,
    Mail,
    Paperclip,
    ExternalLink,
    AlertTriangle
} from "lucide-react";
import toast from "react-hot-toast";
import {
    getMailConnections,
    getMailFolders,
    getMailMessages,
    getMailMessageDetail,
    syncMailConnection,
    updateMailMessageState
} from "../../api/mailApi";
import {
    MailModuleNav,
    MailLoadingSkeleton,
    MailErrorState,
    MailEmptyState,
    ProviderBadge
} from "./MailSharedComponents";

const SYSTEM_FOLDERS = [
    { role: "INBOX", label: "Inbox", icon: Inbox, faIcon: "fa-solid fa-inbox" },
    { role: "SENT", label: "Sent", icon: Send, faIcon: "fa-solid fa-paper-plane" },
    { role: "DRAFTS", label: "Drafts", icon: FileText, faIcon: "fa-solid fa-file-lines" },
    { role: "STARRED", label: "Starred", icon: Star, faIcon: "fa-solid fa-star" },
    { role: "ARCHIVE", label: "Archive", icon: Archive, faIcon: "fa-solid fa-box-archive" }
];

export default function UnifiedMailboxPage() {
    const navigate = useNavigate();
    const [connections, setConnections] = useState([]);
    const [selectedConnId, setSelectedConnId] = useState("");
    const [folderRole, setFolderRole] = useState("INBOX");
    const [folders, setFolders] = useState([]);
    const [messages, setMessages] = useState([]);
    const [selectedMsg, setSelectedMsg] = useState(null);
    const [detailData, setDetailData] = useState(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [unreadOnly, setUnreadOnly] = useState(false);

    const [loading, setLoading] = useState(true);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [error, setError] = useState("");
    const [loadImages, setLoadImages] = useState(false);

    const loadConnectionsAndMessages = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [connRes, msgRes] = await Promise.all([
                getMailConnections(),
                getMailMessages({
                    connectionId: selectedConnId || undefined,
                    folderRole,
                    q: searchQuery,
                    unreadOnly: unreadOnly ? "1" : ""
                })
            ]);
            setConnections(connRes.data?.connections || []);
            setMessages(msgRes.data?.messages || []);
            if (selectedConnId) {
                const fRes = await getMailFolders(selectedConnId).catch(() => ({ data: { folders: [] } }));
                setFolders(fRes.data?.folders || []);
            } else {
                setFolders([]);
            }
        } catch (err) {
            setError(err.response?.data?.message || err.message || "Failed to load unified mailbox.");
        } finally {
            setLoading(false);
        }
    }, [selectedConnId, folderRole, searchQuery, unreadOnly]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadConnectionsAndMessages();
        }, 0);
        return () => clearTimeout(t);
    }, [loadConnectionsAndMessages]);

    const handleSelectMessage = async (msg) => {
        setSelectedMsg(msg);
        setLoadImages(false);
        setLoadingDetail(true);
        try {
            const res = await getMailMessageDetail(msg.connection_id, msg.id);
            setDetailData(res.data?.message || null);
            if (!msg.is_read) {
                await updateMailMessageState(msg.connection_id, msg.id, { isRead: true }).catch(() => {});
                setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_read: true } : m)));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Could not load message body.");
        } finally {
            setLoadingDetail(false);
        }
    };

    const handleSyncAll = async () => {
        const targets = selectedConnId
            ? connections.filter((c) => String(c.id) === String(selectedConnId))
            : connections;
        if (targets.length === 0) return;
        setSyncing(true);
        try {
            for (const c of targets) {
                await syncMailConnection(c.id);
            }
            toast.success("Mailbox sync completed.");
            await loadConnectionsAndMessages();
        } catch (err) {
            toast.error(err.response?.data?.message || "Sync encountered an error.");
        } finally {
            setSyncing(false);
        }
    };

    const handleToggleRead = async (msg, e) => {
        e?.stopPropagation();
        try {
            await updateMailMessageState(msg.connection_id, msg.id, { isRead: !msg.is_read });
            setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_read: !msg.is_read } : m)));
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update read state.");
        }
    };

    const handleArchive = async (msg, e) => {
        e?.stopPropagation();
        const conn = connections.find((c) => c.id === msg.connection_id);
        if (conn?.capabilities && conn.capabilities.supportsArchive === false) {
            toast.error("This IMAP provider does not support native Archive folder moves.");
            return;
        }
        try {
            await updateMailMessageState(msg.connection_id, msg.id, { isArchived: true });
            toast.success("Message archived.");
            setMessages((prev) => prev.filter((m) => m.id !== msg.id));
            if (selectedMsg?.id === msg.id) {
                setSelectedMsg(null);
                setDetailData(null);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to archive message.");
        }
    };

    const sanitizedHtml = detailData?.body_html_sanitized
        ? DOMPurify.sanitize(detailData.body_html_sanitized, {
              FORBID_TAGS: ["script", "iframe", "object", "embed"],
              ALLOW_UNKNOWN_PROTOCOLS: false
          })
        : "";

    const activeConn = connections.find((c) => String(c.id) === String(selectedConnId));

    const mailSubSidebarConfig = useMemo(() => {
        const mailboxItems = [
            {
                id: "mail-conn-all",
                label: `All Connected (${connections.length})`,
                icon: "fa-solid fa-layer-group",
                active: !selectedConnId,
                onClick: () => setSelectedConnId(""),
            },
            ...connections.map((c) => ({
                id: `mail-conn-${c.id}`,
                label: c.email_address,
                icon: c.mailbox_type === "SHARED" ? "fa-solid fa-users" : "fa-solid fa-envelope",
                badgeText: c.mailbox_type === "SHARED" ? "SHARED" : null,
                active: String(selectedConnId) === String(c.id),
                onClick: () => setSelectedConnId(String(c.id)),
            })),
        ];

        const folderItems = SYSTEM_FOLDERS.filter(
            (f) => !(f.role === "ARCHIVE" && activeConn?.capabilities?.supportsArchive === false)
        ).map((f) => ({
            id: `mail-folder-${f.role}`,
            label: f.label,
            icon: f.faIcon,
            active: folderRole === f.role,
            onClick: () => setFolderRole(f.role),
        }));

        const providerFolderItems = folders.map((pf) => ({
            id: `mail-pf-${pf.id}`,
            label: pf.name,
            icon: "fa-regular fa-folder",
            count: pf.unread_count > 0 ? pf.unread_count : undefined,
            active: false,
            onClick: () => {},
        }));

        return {
            excludeSectionIds: ["mail-primary"],
            sections: [
                {
                    id: "mail-live-accounts",
                    label: "Mailboxes",
                    defaultOpen: true,
                    items: mailboxItems,
                },
                {
                    id: "mail-live-folders",
                    label: "Folders",
                    defaultOpen: true,
                    items: folderItems,
                },
                ...(providerFolderItems.length > 0
                    ? [
                          {
                              id: "mail-live-provider-folders",
                              label: "Provider Folders",
                              defaultOpen: false,
                              items: providerFolderItems,
                          },
                      ]
                    : []),
            ],
        };
    }, [connections, selectedConnId, folderRole, activeConn, folders]);

    useSubSidebarOverride("mail", mailSubSidebarConfig);

    return (
        <div className="min-h-full bg-[#F6F8FB] flex flex-col">
            <MailModuleNav screenId="MAIL-01" />

            {/* Top Action Bar */}
            <div className="px-4 md:px-6 py-3 bg-white border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-[240px] max-w-xl">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search subject, sender, or indexed snippets..."
                            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F8FB] border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2878C7]"
                        />
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#5B6573] cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={unreadOnly}
                            onChange={(e) => setUnreadOnly(e.target.checked)}
                            className="rounded border-[#E2E8F0]"
                        />
                        Unread only
                    </label>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        onClick={handleSyncAll}
                        disabled={syncing || connections.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] hover:bg-[#F6F8FB] disabled:opacity-50 cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
                        <span>{syncing ? "Syncing..." : "Sync Mailboxes"}</span>
                    </button>
                    <button
                        onClick={() => navigate("/mail/compose")}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold hover:bg-blue-700 shadow-sm cursor-pointer"
                    >
                        <PenSquare className="w-3.5 h-3.5" />
                        <span>Compose</span>
                    </button>
                </div>
            </div>

            {error ? (
                <MailErrorState message={error} onRetry={loadConnectionsAndMessages} />
            ) : !loading && connections.length === 0 ? (
                <MailEmptyState
                    title="No mailboxes connected yet"
                    description="Connect your Google Workspace, Microsoft 365, Zoho Mail, or cPanel/IMAP work mailbox to view and manage email inside Interlink."
                    actionLabel="Connect Mailbox"
                    onAction={() => navigate("/mail/connections")}
                />
            ) : (
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
                    {/* Pane 1: Message List (Mailboxes & Folders live in ModuleSubSidebar) */}
                    <section className="lg:col-span-5 bg-white border-r border-[#E2E8F0] overflow-y-auto max-h-[calc(100vh-120px)]">
                        {loading ? (
                            <MailLoadingSkeleton rows={6} />
                        ) : messages.length === 0 ? (
                            <MailEmptyState
                                isSearch={Boolean(searchQuery)}
                                title={searchQuery ? "No matching emails" : `No messages in ${folderRole.toLowerCase()}`}
                                description={
                                    searchQuery
                                        ? "Try adjusting your search keywords or clearing the unread filter."
                                        : "Click Sync Mailboxes to pull the latest messages from your connected provider."
                                }
                            />
                        ) : (
                            <div className="divide-y divide-[#E2E8F0]">
                                {messages.map((msg) => {
                                    const active = selectedMsg?.id === msg.id;
                                    return (
                                        <div
                                            key={msg.id}
                                            onClick={() => handleSelectMessage(msg)}
                                            className={`p-3.5 cursor-pointer transition hover:bg-[#F6F8FB] ${
                                                active ? "bg-blue-50/70 border-l-4 border-l-[#2878C7]" : ""
                                            } ${!msg.is_read ? "bg-white" : "bg-slate-50/40"}`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5">
                                                        {!msg.is_read && (
                                                            <span className="w-2 h-2 rounded-full bg-[#2878C7] shrink-0" />
                                                        )}
                                                        <p
                                                            className={`text-xs truncate ${
                                                                !msg.is_read
                                                                    ? "font-bold text-[#17212F]"
                                                                    : "font-medium text-[#5B6573]"
                                                            }`}
                                                        >
                                                            {msg.from_name || msg.from_email || "(Unknown Sender)"}
                                                        </p>
                                                    </div>
                                                    <p
                                                        className={`text-xs mt-0.5 truncate ${
                                                            !msg.is_read
                                                                ? "font-semibold text-[#17212F]"
                                                                : "text-[#17212F]"
                                                        }`}
                                                    >
                                                        {msg.subject || "(No Subject)"}
                                                    </p>
                                                    <p className="text-[11px] text-[#5B6573] truncate mt-0.5">
                                                        {msg.is_indexed
                                                            ? msg.snippet || "No preview text"
                                                            : "Metadata-only mode (open message to view body)"}
                                                    </p>
                                                </div>
                                                <div className="flex flex-col items-end gap-1 shrink-0">
                                                    <span className="text-[10px] text-[#5B6573]">
                                                        {new Date(msg.received_at || msg.sent_at).toLocaleDateString()}
                                                    </span>
                                                    <div className="flex items-center gap-1">
                                                        {msg.has_attachments && (
                                                            <Paperclip className="w-3 h-3 text-[#5B6573]" />
                                                        )}
                                                        <button
                                                            onClick={(e) => handleToggleRead(msg, e)}
                                                            title={msg.is_read ? "Mark Unread" : "Mark Read"}
                                                            className="p-1 rounded hover:bg-slate-200/70 text-[#5B6573]"
                                                        >
                                                            {msg.is_read ? (
                                                                <Mail className="w-3 h-3" />
                                                            ) : (
                                                                <MailOpen className="w-3 h-3" />
                                                            )}
                                                        </button>
                                                        <button
                                                            onClick={(e) => handleArchive(msg, e)}
                                                            title="Archive"
                                                            className="p-1 rounded hover:bg-slate-200/70 text-[#5B6573]"
                                                        >
                                                            <Archive className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>

                    {/* Pane 2: Preview Pane */}
                    <main className="lg:col-span-7 bg-[#F6F8FB] p-4 md:p-6 overflow-y-auto max-h-[calc(100vh-120px)]">
                        {!selectedMsg ? (
                            <div className="h-full flex flex-col items-center justify-center text-center text-[#5B6573] p-8">
                                <Mail className="w-12 h-12 text-slate-300 mb-3" />
                                <p className="text-sm font-semibold text-[#17212F]">Select an email to read</p>
                                <p className="text-xs mt-1 max-w-sm">
                                    Open any message for sanitized preview, or launch full detail view to convert emails into tasks, tickets, or knowledge articles.
                                </p>
                            </div>
                        ) : loadingDetail ? (
                            <MailLoadingSkeleton rows={4} />
                        ) : (
                            <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-hidden">
                                <div className="p-4 border-b border-[#E2E8F0] flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1.5">
                                            <ProviderBadge providerType={selectedMsg.provider_type} />
                                            {detailData?.fetched_live && (
                                                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-[#5B6573] font-semibold">
                                                    Live Fetch (Not Indexed)
                                                </span>
                                            )}
                                        </div>
                                        <h2 className="text-base font-bold text-[#17212F]">
                                            {detailData?.subject || selectedMsg.subject}
                                        </h2>
                                        <p className="text-xs text-[#5B6573] mt-1">
                                            From: <strong className="text-[#17212F]">{detailData?.from_name}</strong> &lt;{detailData?.from_email}&gt;
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => navigate(`/mail/messages/${selectedMsg.connection_id}/${selectedMsg.id}`)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17365D] text-white text-xs font-semibold hover:bg-[#1e4578] cursor-pointer"
                                    >
                                        <span>Open Full Detail &amp; Actions</span>
                                        <ExternalLink className="w-3.5 h-3.5" />
                                    </button>
                                </div>

                                {!loadImages && sanitizedHtml.includes("<img") && (
                                    <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between text-xs text-amber-900">
                                        <span className="inline-flex items-center gap-1.5">
                                            <AlertTriangle className="w-3.5 h-3.5" />
                                            Remote images blocked for privacy protection.
                                        </span>
                                        <button
                                            onClick={() => setLoadImages(true)}
                                            className="font-semibold underline cursor-pointer"
                                        >
                                            Load images
                                        </button>
                                    </div>
                                )}

                                <div className="p-5 text-sm text-[#17212F] leading-relaxed">
                                    {sanitizedHtml ? (
                                        <div
                                            className={`prose prose-sm max-w-none ${!loadImages ? "[&_img]:hidden" : ""}`}
                                            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
                                        />
                                    ) : (
                                        <pre className="whitespace-pre-wrap font-sans text-xs text-[#17212F]">
                                            {detailData?.body_text || "No message body available."}
                                        </pre>
                                    )}
                                </div>
                            </div>
                        )}
                    </main>
                </div>
            )}
        </div>
    );
}
