import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import {
    getAnnouncementComments,
    addAnnouncementComment,
    deleteAnnouncementComment
} from "../../api/announcementApi";

export default function AnnouncementCommentsDrawer({
    announcementId,
    announcementTitle,
    allowComments = true,
    isOpen,
    onClose,
    currentUser
}) {
    const [comments, setComments] = useState([]);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [commentText, setCommentText] = useState("");

    const fetchComments = async () => {
        if (!announcementId) return;
        setLoading(true);
        try {
            const res = await getAnnouncementComments(announcementId);
            if (res.data.success) {
                setComments(res.data.comments || []);
            }
        } catch (err) {
            console.error("fetchComments error:", err);
            toast.error("Failed to load comments");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen && announcementId) {
            fetchComments();
        }
    }, [isOpen, announcementId]);

    const handleSubmitComment = async (e) => {
        e.preventDefault();
        if (!commentText.trim()) return;

        setSubmitting(true);
        try {
            const res = await addAnnouncementComment(announcementId, {
                comment_text: commentText.trim()
            });
            if (res.data.success) {
                setComments(prev => [...prev, res.data.comment]);
                setCommentText("");
                toast.success("Comment posted");
            }
        } catch (err) {
            console.error("handleSubmitComment error:", err);
            toast.error(err.response?.data?.message || "Failed to post comment");
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteComment = async (commentId) => {
        if (!window.confirm("Delete this comment?")) return;
        try {
            const res = await deleteAnnouncementComment(commentId);
            if (res.data.success) {
                setComments(prev => prev.filter(c => c.id !== commentId));
                toast.success("Comment deleted");
            }
        } catch (err) {
            console.error("handleDeleteComment error:", err);
            toast.error(err.response?.data?.message || "Failed to delete comment");
        }
    };

    if (!isOpen) return null;

    const isAdmin = currentUser?.role === "admin" || currentUser?.role === "super admin" || currentUser?.role === "developer";

    return createPortal(
        <div className="fixed inset-0 z-[70] overflow-hidden bg-slate-900/40 backdrop-blur-xs flex justify-end animate-in fade-in duration-150">
            <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-slate-200 animate-in slide-in-from-right duration-200">
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div>
                        <div className="flex items-center gap-2">
                            <i className="fa-solid fa-comments text-[#0056cf]"></i>
                            <h3 className="text-sm font-bold text-slate-800">
                                Questions &amp; Discussion
                            </h3>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-slate-700">
                                {comments.length}
                            </span>
                        </div>
                        <p className="text-xs text-slate-400 truncate max-w-[280px] mt-0.5">
                            {announcementTitle}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                </div>

                {/* Comment list */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                    {loading ? (
                        <div className="py-20 text-center space-y-2">
                            <div className="animate-spin w-6 h-6 border-2 border-[#0056cf] border-t-transparent rounded-full mx-auto"></div>
                            <p className="text-xs text-slate-400">Loading conversation...</p>
                        </div>
                    ) : comments.length === 0 ? (
                        <div className="py-24 text-center space-y-2">
                            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto text-lg">
                                <i className="fa-regular fa-comments"></i>
                            </div>
                            <p className="text-xs font-semibold text-slate-600">No questions or comments yet</p>
                            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                                Have a question about this notice? Ask below to start the conversation.
                            </p>
                        </div>
                    ) : (
                        comments.map(c => {
                            const canDelete = isAdmin || c.user_id === currentUser?.id;
                            return (
                                <div key={c.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-2 group">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <div className="w-6 h-6 rounded-full bg-[#0056cf]/10 text-[#0056cf] font-bold text-[10px] flex items-center justify-center">
                                                {(c.author_name || "U").charAt(0).toUpperCase()}
                                            </div>
                                            <div>
                                                <span className="text-xs font-semibold text-slate-800">
                                                    {c.author_name}
                                                </span>
                                                {c.author_department && (
                                                    <span className="text-[10px] text-slate-400 ml-1.5">
                                                        ({c.author_department})
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-slate-400">
                                                {new Date(c.created_at).toLocaleString([], {
                                                    month: "short",
                                                    day: "numeric",
                                                    hour: "2-digit",
                                                    minute: "2-digit"
                                                })}
                                            </span>
                                            {canDelete && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteComment(c.id)}
                                                    className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 text-xs transition-opacity cursor-pointer p-0.5"
                                                    title="Delete comment"
                                                >
                                                    <i className="fa-regular fa-trash-can"></i>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                                        {c.comment_text}
                                    </p>
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Footer Input */}
                <div className="p-4 border-t border-slate-100 bg-white">
                    {allowComments ? (
                        <form onSubmit={handleSubmitComment} className="space-y-2">
                            <textarea
                                value={commentText}
                                onChange={(e) => setCommentText(e.target.value)}
                                placeholder="Ask a question or leave a comment..."
                                rows={3}
                                className="w-full p-3 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0056cf]/20 focus:border-[#0056cf] transition-all resize-none"
                            ></textarea>
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] text-slate-400">
                                    Visible to all members in this audience.
                                </span>
                                <button
                                    type="submit"
                                    disabled={submitting || !commentText.trim()}
                                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0056cf] hover:bg-blue-700 rounded-lg shadow-sm transition-all disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                >
                                    {submitting ? "Posting..." : "Post"}
                                    <i className="fa-solid fa-paper-plane text-[10px]"></i>
                                </button>
                            </div>
                        </form>
                    ) : (
                        <div className="text-center py-2 text-xs text-slate-400">
                            <i className="fa-solid fa-lock mr-1.5"></i>
                            Comments are disabled for this announcement.
                        </div>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
}
