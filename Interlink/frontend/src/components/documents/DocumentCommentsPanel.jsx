import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { MessageSquare, Send, CheckCircle2 } from "lucide-react";
import {
    getDocumentComments,
    addDocumentComment,
    resolveDocumentComment
} from "../../api/documentApi";

export default function DocumentCommentsPanel({ documentId, canComment }) {
    const [comments, setComments] = useState([]);
    const [body, setBody] = useState("");
    const [pageNumber, setPageNumber] = useState("");
    const [posting, setPosting] = useState(false);

    const loadComments = useCallback(async () => {
        if (!documentId) return;
        try {
            const res = await getDocumentComments(documentId);
            setComments(res.data?.comments || []);
        } catch {
            // silent if restricted
        }
    }, [documentId]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadComments();
        }, 0);
        return () => clearTimeout(t);
    }, [loadComments]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!body.trim()) return;
        try {
            setPosting(true);
            await addDocumentComment(documentId, {
                body: body.trim(),
                pageNumber: pageNumber ? Number(pageNumber) : null
            });
            setBody("");
            setPageNumber("");
            loadComments();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to post comment.");
        } finally {
            setPosting(false);
        }
    };

    const handleToggleResolve = async (c) => {
        try {
            await resolveDocumentComment(c.id, !c.is_resolved);
            loadComments();
        } catch {
            toast.error("Failed to update comment status.");
        }
    };

    return (
        <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#17212F]">
                <MessageSquare className="w-3.5 h-3.5 text-[#2878C7]" />
                Review Comments ({comments.length})
            </div>

            {canComment && (
                <form onSubmit={handleSubmit} className="space-y-2 bg-[#F6F8FB] p-3 rounded-xl border border-[#E2E8F0]">
                    <textarea
                        rows={2}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="Add review note or feedback..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                    />
                    <div className="flex items-center justify-between gap-2">
                        <input
                            type="number"
                            min={1}
                            value={pageNumber}
                            onChange={(e) => setPageNumber(e.target.value)}
                            placeholder="Page # (opt)"
                            className="w-24 px-2 py-1 text-[11px] rounded-lg border border-[#E2E8F0] bg-white"
                        />
                        <button
                            type="submit"
                            disabled={posting || !body.trim()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#17365D] text-white text-[11px] font-bold cursor-pointer"
                        >
                            <Send className="w-3 h-3" /> Post
                        </button>
                    </div>
                </form>
            )}

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {comments.length === 0 ? (
                    <p className="text-xs text-[#5B6573]">No comments on this document yet.</p>
                ) : (
                    comments.map((c) => (
                        <div
                            key={c.id}
                            className={`p-3 rounded-xl border text-xs space-y-1 ${
                                c.is_resolved ? "bg-slate-50 border-[#E2E8F0] opacity-75" : "bg-white border-[#E2E8F0]"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#17212F]">{c.author_name}</span>
                                <div className="flex items-center gap-1.5">
                                    {c.page_number && (
                                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#2878C7] text-[10px] font-bold">
                                            p.{c.page_number}
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => handleToggleResolve(c)}
                                        className={`inline-flex items-center gap-0.5 text-[10px] font-bold cursor-pointer ${
                                            c.is_resolved ? "text-emerald-700" : "text-[#5B6573] hover:text-[#2878C7]"
                                        }`}
                                    >
                                        <CheckCircle2 className="w-3 h-3" />
                                        {c.is_resolved ? "Resolved" : "Resolve"}
                                    </button>
                                </div>
                            </div>
                            <p className="text-[#17212F]">{c.body}</p>
                            <p className="text-[10px] text-[#5B6573]">{new Date(c.created_at).toLocaleString()}</p>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
