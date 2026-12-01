import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { shareKbArticleEmail } from "../../api/knowledgeBaseApi";
import { getAvailableUsersForChat } from "../../api/chatApi";

export default function KbEmailShareModal({ article, isOpen, onClose }) {
    const [recipients, setRecipients] = useState([]);
    const [manualEmail, setManualEmail] = useState("");
    const [subject, setSubject] = useState("");
    const [note, setNote] = useState("");
    const [includeExcerpt, setIncludeExcerpt] = useState(false);
    const [directoryUsers, setDirectoryUsers] = useState([]);
    const [userSearch, setUserSearch] = useState("");
    const [sending, setSending] = useState(false);

    const isRestricted = ["department", "user_types", "restricted"].includes(article?.visibility);

    useEffect(() => {
        if (!isOpen || !article) return;
        const timer = setTimeout(() => {
            setSubject(`Knowledge Base: ${article.title}`);
            setNote("");
            setRecipients([]);
            setManualEmail("");
            setIncludeExcerpt(!isRestricted);
        }, 0);
        getAvailableUsersForChat()
            .then((res) => {
                if (res.data?.users) setDirectoryUsers(res.data.users);
            })
            .catch(() => {});
        return () => clearTimeout(timer);
    }, [isOpen, article, isRestricted]);

    if (!isOpen || !article) return null;

    const addEmail = (email) => {
        const clean = String(email || "").trim().toLowerCase();
        if (!clean || !clean.includes("@")) {
            toast.error("Please enter a valid email address.");
            return;
        }
        if (!recipients.includes(clean)) {
            setRecipients((prev) => [...prev, clean]);
        }
        setManualEmail("");
    };

    const filteredUsers = directoryUsers
        .filter((u) => u.email && !recipients.includes(u.email.toLowerCase()))
        .filter(
            (u) =>
                !userSearch.trim() ||
                u.name?.toLowerCase().includes(userSearch.toLowerCase()) ||
                u.email?.toLowerCase().includes(userSearch.toLowerCase())
        )
        .slice(0, 6);

    const handleSend = async (e) => {
        e.preventDefault();
        const finalRecipients = [...recipients];
        if (manualEmail.trim() && manualEmail.includes("@")) {
            finalRecipients.push(manualEmail.trim().toLowerCase());
        }
        if (finalRecipients.length === 0) {
            toast.error("Add at least one recipient email.");
            return;
        }
        try {
            setSending(true);
            const res = await shareKbArticleEmail(article.id, {
                recipients: finalRecipients,
                subject: subject.trim(),
                note: note.trim(),
                include_excerpt: includeExcerpt && !isRestricted
            });
            toast.success(res.data?.message || "Shared via email!");
            onClose();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to share article via email.");
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
                <div className="px-5 py-4 bg-[#F6F8FB] border-b border-[#E2E8F0] flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-[#17365D] text-white flex items-center justify-center text-xs">
                            <i className="fa-solid fa-envelope"></i>
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-[#17212F]">Share Article via Email</h3>
                            <p className="text-[11px] text-[#5B6573] truncate max-w-xs">{article.title}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <form onSubmit={handleSend} className="p-5 space-y-4 overflow-y-auto">
                    {isRestricted && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                            <i className="fa-solid fa-shield-halved mt-0.5 text-amber-600"></i>
                            <span>
                                This article has restricted access (<strong>{article.visibility}</strong>). The email will contain a permission-aware link only and will not expose restricted content.
                            </span>
                        </div>
                    )}

                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573] mb-1.5">
                            Recipients
                        </label>
                        {recipients.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-2">
                                {recipients.map((em) => (
                                    <span
                                        key={em}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-[#17365D] border border-blue-200 text-xs font-semibold"
                                    >
                                        {em}
                                        <button
                                            type="button"
                                            onClick={() => setRecipients((prev) => prev.filter((x) => x !== em))}
                                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                        >
                                            <i className="fa-solid fa-xmark text-[10px]"></i>
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <div className="flex gap-2">
                            <input
                                type="email"
                                value={manualEmail}
                                onChange={(e) => {
                                    setManualEmail(e.target.value);
                                    setUserSearch(e.target.value);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        addEmail(manualEmail);
                                    }
                                }}
                                placeholder="Type email or search teammate..."
                                className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:ring-2 focus:ring-[#2878C7]/20 focus:border-[#2878C7]"
                            />
                            <button
                                type="button"
                                onClick={() => addEmail(manualEmail)}
                                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#17212F] cursor-pointer"
                            >
                                Add
                            </button>
                        </div>

                        {filteredUsers.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {filteredUsers.map((u) => (
                                    <button
                                        key={u.id}
                                        type="button"
                                        onClick={() => addEmail(u.email)}
                                        className="px-2 py-1 rounded-lg bg-[#F6F8FB] hover:bg-blue-50 border border-[#E2E8F0] text-[11px] text-[#17212F] cursor-pointer"
                                    >
                                        + {u.name}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573] mb-1">
                            Email Subject
                        </label>
                        <input
                            type="text"
                            value={subject}
                            onChange={(e) => setSubject(e.target.value)}
                            required
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:ring-2 focus:ring-[#2878C7]/20 focus:border-[#2878C7]"
                        />
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B6573] mb-1">
                            Personal Message (Optional)
                        </label>
                        <textarea
                            rows={3}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Add context for the recipient..."
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:ring-2 focus:ring-[#2878C7]/20 focus:border-[#2878C7] resize-none"
                        />
                    </div>

                    {!isRestricted && (
                        <label className="flex items-center gap-2 text-xs text-[#17212F] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeExcerpt}
                                onChange={(e) => setIncludeExcerpt(e.target.checked)}
                                className="rounded border-slate-300 text-[#2878C7]"
                            />
                            <span>Include article summary excerpt in the email body</span>
                        </label>
                    )}

                    <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#5B6573] cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={sending}
                            className="px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold disabled:opacity-50 cursor-pointer flex items-center gap-2"
                        >
                            {sending && <i className="fa-solid fa-spinner fa-spin"></i>}
                            <span>Send Email</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
