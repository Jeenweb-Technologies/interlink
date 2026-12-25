import { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import {
    forwardChatMessageApi,
    getAvailableUsersForChat,
    startDirectChat
} from "../../api/chatApi";
import { getConversationDisplayName } from "../../utils/chatHelpers";
import { ThemedButton } from "../ui/ThemedControls";

/**
 * Shared modal to forward any accessible chat message (text, attachment, or KB card)
 * to one or multiple existing conversations or colleagues.
 */
export default function ForwardMessageModal({
    message,
    conversations = [],
    canSendFiles = true,
    canSendMessages = true,
    isAdmin = false,
    onClose,
    onSuccess
}) {
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedConvIds, setSelectedConvIds] = useState([]);
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [colleagues, setColleagues] = useState([]);
    const [loadingColleagues, setLoadingColleagues] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!message) return;
        let active = true;
        setLoadingColleagues(true);
        getAvailableUsersForChat()
            .then((res) => {
                if (active && res.data?.success && Array.isArray(res.data.users)) {
                    setColleagues(res.data.users);
                }
            })
            .catch(() => {})
            .finally(() => {
                if (active) setLoadingColleagues(false);
            });
        return () => {
            active = false;
        };
    }, [message]);

    useEffect(() => {
        if (!message || !onClose) return;
        const onKey = (e) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [message, onClose]);

    const q = searchQuery.trim().toLowerCase();

    const hasAttachment = Boolean(message?.file_url || message?.file_name);
    const blockedByReadOnly = !isAdmin && !canSendMessages;
    const blockedByFilePerm = hasAttachment && !canSendFiles;
    const isForwardBlocked = blockedByReadOnly || blockedByFilePerm;

    const writableConversations = useMemo(() => {
        return (conversations || []).filter((c) => {
            if (c.participant_status === "REMOVED") return false;
            if (c.is_admin_only && !isAdmin && c.user_role !== "ADMIN") return false;
            return true;
        });
    }, [conversations, isAdmin]);

    const existingDirectUserIds = useMemo(() => {
        const set = new Set();
        writableConversations.forEach((c) => {
            if (c.type === "DIRECT" && c.other_user_id) {
                set.add(Number(c.other_user_id));
            }
        });
        return set;
    }, [writableConversations]);

    const filteredConvs = useMemo(() => {
        if (!q) return writableConversations;
        return writableConversations.filter((c) => {
            const label = getConversationDisplayName(c, "Chat").toLowerCase();
            return label.includes(q);
        });
    }, [writableConversations, q]);

    const newColleagues = useMemo(() => {
        return colleagues
            .filter((u) => !existingDirectUserIds.has(Number(u.id)))
            .filter((u) => {
                if (!q) return true;
                return (
                    (u.name || "").toLowerCase().includes(q) ||
                    (u.username || "").toLowerCase().includes(q) ||
                    (u.department_name || "").toLowerCase().includes(q)
                );
            });
    }, [colleagues, existingDirectUserIds, q]);

    if (!message) return null;

    const toggleConv = (id) => {
        setSelectedConvIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    };

    const toggleUser = (uid) => {
        setSelectedUserIds((prev) =>
            prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]
        );
    };

    const totalSelected = selectedConvIds.length + selectedUserIds.length;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isForwardBlocked) {
            toast.error(
                blockedByReadOnly
                    ? "Messaging is disabled for your account (Read-Only access)."
                    : "File sharing is disabled for your account."
            );
            return;
        }
        if (totalSelected === 0) {
            toast.error("Select at least one chat or colleague");
            return;
        }
        setSubmitting(true);
        try {
            const targetConvIds = [...selectedConvIds];
            for (const uid of selectedUserIds) {
                try {
                    const dmRes = await startDirectChat(uid);
                    if (dmRes.data?.success && dmRes.data.conversationId) {
                        targetConvIds.push(dmRes.data.conversationId);
                    }
                } catch (dmErr) {
                    toast.error(dmErr.response?.data?.message || "Cannot start chat with selected colleague");
                }
            }

            if (targetConvIds.length === 0) {
                setSubmitting(false);
                return;
            }

            const res = await forwardChatMessageApi(message.id, targetConvIds);
            if (res.data?.success) {
                const count = res.data.forwardedMessages?.length || targetConvIds.length;
                toast.success(`Forwarded to ${count} ${count === 1 ? "conversation" : "conversations"}`);
                if (res.data.failedTargets?.length > 0) {
                    toast.error(res.data.failedTargets[0]?.error || "Some target channels could not receive this message");
                }
                if (onSuccess) onSuccess(res.data);
                onClose();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to forward message");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl org-accent-icon-box flex items-center justify-center text-xs">
                            <i className="fa-solid fa-share"></i>
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-900 text-sm">Forward Message</h3>
                            <p className="text-[11px] text-slate-500">Choose conversations or colleagues</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-4 space-y-3">
                    {isForwardBlocked && (
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                            <i className="fa-solid fa-ban shrink-0"></i>
                            <span>
                                {blockedByReadOnly
                                    ? "Your account has Read-Only chat access. Forwarding messages is disabled."
                                    : "File sharing is disabled for your account — messages with attachments cannot be forwarded."}
                            </span>
                        </div>
                    )}
                    {/* Message Preview */}
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold">
                            <span>From: {message.sender_name || "Colleague"}</span>
                            {message.created_at && (
                                <span>{new Date(message.created_at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span>
                            )}
                        </div>
                        {message.file_name && (
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold org-accent-text">
                                <i className="fa-solid fa-paperclip text-[10px]"></i>
                                <span className="truncate">{message.file_name}</span>
                            </div>
                        )}
                        {message.message_text && (
                            <p className="line-clamp-2 text-xs text-slate-700">{message.message_text}</p>
                        )}
                    </div>

                    {/* Search */}
                    <div className="relative">
                        <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search chats, groups, or colleagues..."
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 org-focus-accent"
                            autoFocus
                        />
                    </div>

                    {/* Target Lists */}
                    <div className="max-h-64 overflow-y-auto space-y-2 pr-1 thin-scrollbar">
                        {filteredConvs.length > 0 && (
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                                    Recent Conversations
                                </p>
                                {filteredConvs.map((c) => {
                                    const label = getConversationDisplayName(c, "Chat");
                                    const checked = selectedConvIds.includes(c.id);
                                    return (
                                        <label
                                            key={`conv-${c.id}`}
                                            className={`flex items-center justify-between gap-2 p-2 rounded-xl border cursor-pointer transition-colors ${
                                                checked
                                                    ? "org-accent-badge"
                                                    : "border-slate-100 hover:bg-slate-50"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleConv(c.id)}
                                                    className="w-3.5 h-3.5 rounded border-slate-300"
                                                    style={{ accentColor: "var(--org-rail-accent, #2878C7)" }}
                                                />
                                                <div className="min-w-0">
                                                    <span className="text-xs font-bold text-slate-800 block truncate">{label}</span>
                                                    <span className="text-[10px] text-slate-400 uppercase">{c.type}</span>
                                                </div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>
                        )}

                        {newColleagues.length > 0 && (
                            <div className="space-y-1 pt-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                                    Other Colleagues
                                </p>
                                {newColleagues.map((u) => {
                                    const checked = selectedUserIds.includes(u.id);
                                    return (
                                        <label
                                            key={`u-${u.id}`}
                                            className={`flex items-center justify-between gap-2 p-2 rounded-xl border cursor-pointer transition-colors ${
                                                checked
                                                    ? "org-accent-badge"
                                                    : "border-slate-100 hover:bg-slate-50"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleUser(u.id)}
                                                    className="w-3.5 h-3.5 rounded border-slate-300"
                                                    style={{ accentColor: "var(--org-rail-accent, #2878C7)" }}
                                                />
                                                <div className="min-w-0">
                                                    <span className="text-xs font-bold text-slate-800 block truncate">{u.name}</span>
                                                    <span className="text-[10px] text-slate-400 truncate block">
                                                        @{u.username}{u.department_name ? ` • ${u.department_name}` : ""}
                                                    </span>
                                                </div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>
                        )}

                        {!loadingColleagues && filteredConvs.length === 0 && newColleagues.length === 0 && (
                            <p className="text-center text-xs text-slate-400 py-8">No matching conversations or colleagues found.</p>
                        )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                        <span className="text-[11px] font-semibold text-slate-500">
                            {totalSelected} selected
                        </span>
                        <div className="flex items-center gap-2">
                            <ThemedButton
                                variant="secondary"
                                size="sm"
                                onClick={onClose}
                                className="px-3.5 border-slate-300 text-slate-600"
                            >
                                Cancel
                            </ThemedButton>
                            <ThemedButton
                                type="submit"
                                variant="primary"
                                size="sm"
                                disabled={totalSelected === 0 || isForwardBlocked}
                                loading={submitting}
                                className="px-4 font-bold"
                            >
                                {submitting ? (
                                    <i className="fa-solid fa-spinner fa-spin"></i>
                                ) : (
                                    <i className="fa-solid fa-share"></i>
                                )}
                                <span>Forward</span>
                            </ThemedButton>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
