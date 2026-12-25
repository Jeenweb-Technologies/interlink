import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import DashboardWidgetShell from "../DashboardWidgetShell";
import { ThemedButton } from "../../ui/ThemedControls";
import { getNotes, createNote } from "../../../api/noteApi";
import { formatRelativeTime } from "../dashboardHelpers";

const stripHtml = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export default function QuickNotesWidget({
    canWriteNotes = false,
    shellProps,
    refreshSignal = 0
}) {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notes, setNotes] = useState([]);
    const [quickTitle, setQuickTitle] = useState("");
    const [quickBody, setQuickBody] = useState("");
    const [saving, setSaving] = useState(false);

    const loadNotes = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await getNotes({ scope: "my_notes" });
            if (res.data?.success) {
                setNotes(Array.isArray(res.data.notes) ? res.data.notes : []);
            } else {
                setError("Could not load notes.");
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load notes.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadNotes();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadNotes, refreshSignal]);

    const orderedNotes = useMemo(() => {
        return [...notes]
            .sort((a, b) => {
                if (Boolean(b.is_pinned) !== Boolean(a.is_pinned)) {
                    return b.is_pinned ? 1 : -1;
                }
                return new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime();
            })
            .slice(0, 6);
    }, [notes]);

    const handleQuickCreate = async (e) => {
        e.preventDefault();
        const title = quickTitle.trim();
        if (!title || saving) return;
        setSaving(true);
        try {
            const res = await createNote({
                title,
                content: quickBody.trim(),
                is_pinned: true,
                priority: "medium"
            });
            if (res.data?.success) {
                toast.success("Pinned note created");
                setQuickTitle("");
                setQuickBody("");
                await loadNotes();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create note");
        } finally {
            setSaving(false);
        }
    };

    return (
        <DashboardWidgetShell
            title="Quick Notes"
            icon="fa-solid fa-note-sticky"
            accent="amber"
            count={notes.length}
            loading={loading}
            error={error}
            onRetry={loadNotes}
            onRefresh={loadNotes}
            viewAllLabel="All Notes"
            onViewAll={() => navigate("/notes")}
            footer={
                <>
                    <span>{notes.filter((n) => n.is_pinned).length} pinned</span>
                    <ThemedButton
                        variant="link"
                        onClick={() => navigate("/notes")}
                        className="text-[11px]"
                    >
                        Open Scratchpad →
                    </ThemedButton>
                </>
            }
            {...shellProps}
        >
            {canWriteNotes && (
                <form
                    onSubmit={handleQuickCreate}
                    className="px-4 py-2.5 border-b border-slate-100 bg-amber-50/30 space-y-1.5"
                >
                    <div className="flex items-center gap-2">
                        <input
                            type="text"
                            value={quickTitle}
                            onChange={(e) => setQuickTitle(e.target.value)}
                            placeholder="+ Quick pinned note title..."
                            className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
                        />
                        <button
                            type="submit"
                            disabled={!quickTitle.trim() || saving}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-40 cursor-pointer shrink-0"
                        >
                            {saving ? "..." : "Pin"}
                        </button>
                    </div>
                    {quickTitle.trim().length > 0 && (
                        <input
                            type="text"
                            value={quickBody}
                            onChange={(e) => setQuickBody(e.target.value)}
                            placeholder="Optional note details..."
                            className="w-full text-[11px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
                        />
                    )}
                </form>
            )}

            <div className="divide-y divide-slate-100 max-h-[290px] overflow-y-auto">
                {orderedNotes.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        No notes yet. Jot down a quick note above!
                    </div>
                ) : (
                    orderedNotes.map((note) => {
                        const snippet = stripHtml(note.content);
                        const hasChecklist = Number(note.total_checklists || 0) > 0;
                        return (
                            <div
                                key={note.id}
                                onClick={() => navigate("/notes")}
                                className="px-4 sm:px-5 py-2.5 hover:bg-slate-50/90 transition-colors cursor-pointer space-y-1"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        {note.is_pinned && (
                                            <i className="fa-solid fa-thumbtack text-[10px] text-amber-500 shrink-0"></i>
                                        )}
                                        <span className="text-xs font-semibold text-slate-800 truncate">
                                            {note.title}
                                        </span>
                                    </div>
                                    <span className="text-[10px] text-slate-400 shrink-0">
                                        {formatRelativeTime(note.updated_at || note.created_at)}
                                    </span>
                                </div>
                                {snippet && (
                                    <p className="text-[11px] text-slate-500 line-clamp-1">{snippet}</p>
                                )}
                                {hasChecklist && (
                                    <div className="text-[10px] font-medium text-slate-500">
                                        <i className="fa-regular fa-square-check mr-1 text-emerald-600"></i>
                                        {note.completed_checklists || 0}/{note.total_checklists} checklist items
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        </DashboardWidgetShell>
    );
}
