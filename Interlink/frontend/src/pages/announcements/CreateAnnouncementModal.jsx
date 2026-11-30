import React, { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { createAnnouncement, updateAnnouncement } from "../../api/announcementApi";
import AudienceSelector from "./AudienceSelector";

// Convert a date value to YYYY-MM-DDTHH:mm in local time for datetime-local inputs
const toDateTimeLocalValue = (dateVal) => {
    if (!dateVal) return "";
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function CreateAnnouncementModal({
    isOpen,
    onClose,
    onSaved,
    announcementToEdit = null,
    audienceTargets = { departments: [], teams: [], users: [] }
}) {
    const isEdit = Boolean(announcementToEdit);

    const [activeTab, setActiveTab] = useState("compose"); // 'compose' | 'preview'
    const [submitting, setSubmitting] = useState(false);

    // Form fields
    const [title, setTitle] = useState("");
    const [content, setContent] = useState("");
    const [summary, setSummary] = useState("");
    const [category, setCategory] = useState("general");
    const [priority, setPriority] = useState("normal");
    const [status, setStatus] = useState("published");

    // Audience
    const [targetType, setTargetType] = useState("company");
    const [targetIds, setTargetIds] = useState([]);

    // Governance & Features
    const [isPinned, setIsPinned] = useState(false);
    const [requiresAcknowledgement, setRequiresAcknowledgement] = useState(false);
    const [acknowledgementPrompt, setAcknowledgementPrompt] = useState(
        "I acknowledge that I have read and understood this announcement"
    );
    const [allowComments, setAllowComments] = useState(true);

    // Timing
    const [isScheduled, setIsScheduled] = useState(false);
    const [publishAt, setPublishAt] = useState("");
    const [hasExpiry, setHasExpiry] = useState(false);
    const [expiresAt, setExpiresAt] = useState("");

    // Attachments
    const [stagedFiles, setStagedFiles] = useState([]);
    const [existingAttachments, setExistingAttachments] = useState([]);

    // Initialize form on open / edit
    useEffect(() => {
        if (announcementToEdit) {
            setTitle(announcementToEdit.title || "");
            setContent(announcementToEdit.content || "");
            setSummary(announcementToEdit.summary || "");
            setCategory(announcementToEdit.category || "general");
            setPriority(announcementToEdit.priority || "normal");
            setStatus(announcementToEdit.status || "published");
            setTargetType(announcementToEdit.target_type || "company");
            setTargetIds(announcementToEdit.target_ids || []);
            setIsPinned(Boolean(announcementToEdit.is_pinned));
            setRequiresAcknowledgement(Boolean(announcementToEdit.requires_acknowledgement));
            setAcknowledgementPrompt(
                announcementToEdit.acknowledgement_prompt ||
                "I acknowledge that I have read and understood this announcement"
            );
            setAllowComments(announcementToEdit.allow_comments !== false);

            if (announcementToEdit.publish_at) {
                const pubDate = new Date(announcementToEdit.publish_at);
                if (pubDate > new Date()) {
                    setIsScheduled(true);
                    setPublishAt(toDateTimeLocalValue(pubDate));
                }
            }

            if (announcementToEdit.expires_at) {
                setHasExpiry(true);
                setExpiresAt(toDateTimeLocalValue(announcementToEdit.expires_at));
            } else {
                setHasExpiry(false);
                setExpiresAt("");
            }

            setExistingAttachments(announcementToEdit.attachments || []);
        } else {
            // Defaults
            setTitle("");
            setContent("");
            setSummary("");
            setCategory("general");
            setPriority("normal");
            setStatus("published");
            setTargetType("company");
            setTargetIds([]);
            setIsPinned(false);
            setRequiresAcknowledgement(false);
            setAcknowledgementPrompt("I acknowledge that I have read and understood this announcement");
            setAllowComments(true);
            setIsScheduled(false);
            setPublishAt("");
            setHasExpiry(false);
            setExpiresAt("");
            setStagedFiles([]);
            setExistingAttachments([]);
        }
        setActiveTab("compose");
    }, [announcementToEdit, isOpen]);

    const handleFileChange = (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length + stagedFiles.length + existingAttachments.length > 10) {
            toast.error("Maximum 10 attachments allowed");
            return;
        }
        setStagedFiles(prev => [...prev, ...files]);
    };

    const handleRemoveStagedFile = (idx) => {
        setStagedFiles(prev => prev.filter((_, i) => i !== idx));
    };

    const handleRemoveExistingAttachment = (idx) => {
        setExistingAttachments(prev => prev.filter((_, i) => i !== idx));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!title.trim()) {
            toast.error("Please enter a title");
            return;
        }
        if (!content.trim()) {
            toast.error("Please enter the announcement message content");
            return;
        }
        if (targetType !== "company" && targetIds.length === 0) {
            toast.error(`Please select at least one ${targetType === "department" ? "department" : targetType === "team" ? "team" : "user"}`);
            return;
        }

        setSubmitting(true);
        try {
            // Prepare FormData for file uploads + payload
            const formData = new FormData();
            formData.append("title", title.trim());
            formData.append("content", content);
            if (summary.trim()) formData.append("summary", summary.trim());
            formData.append("category", category);
            formData.append("priority", priority);
            formData.append("status", isScheduled ? "scheduled" : status);
            formData.append("target_type", targetType);
            formData.append("target_ids", JSON.stringify(targetIds));
            formData.append("is_pinned", isPinned);
            formData.append("requires_acknowledgement", requiresAcknowledgement);
            formData.append("acknowledgement_prompt", acknowledgementPrompt.trim());
            formData.append("allow_comments", allowComments);

            if (isScheduled && publishAt) {
                const cleanPublishAt = publishAt.includes("T")
                    ? publishAt.replace("T", " ") + (publishAt.length === 16 ? ":00" : "")
                    : new Date(publishAt).toISOString().slice(0, 19).replace("T", " ");
                formData.append("publish_at", cleanPublishAt);
            } else if (!isEdit) {
                formData.append("publish_at", new Date().toISOString().slice(0, 19).replace("T", " "));
            }

            if (hasExpiry && expiresAt) {
                const cleanExpiresAt = expiresAt.includes("T")
                    ? expiresAt.replace("T", " ") + (expiresAt.length === 16 ? ":00" : "")
                    : new Date(expiresAt).toISOString().slice(0, 19).replace("T", " ");
                formData.append("expires_at", cleanExpiresAt);
            } else {
                formData.append("expires_at", "");
            }

            // Existing attachments retained
            formData.append("attachments", JSON.stringify(existingAttachments));

            // Staged new files
            stagedFiles.forEach(file => {
                formData.append("files", file);
            });

            let res;
            if (isEdit) {
                res = await updateAnnouncement(announcementToEdit.id, formData);
            } else {
                res = await createAnnouncement(formData);
            }

            if (res.data.success) {
                toast.success(isEdit ? "Announcement updated" : "Announcement published successfully");
                onSaved(res.data.announcement);
                onClose();
            }
        } catch (err) {
            console.error("handleSubmit announcement error:", err);
            toast.error(err.response?.data?.message || "Failed to save announcement");
        } finally {
            setSubmitting(false);
        }
    };

    if (!isOpen) return null;

    const categories = [
        { id: "general", label: "General Notice", icon: "fa-bullhorn", color: "text-slate-600" },
        { id: "news", label: "Company News", icon: "fa-newspaper", color: "text-blue-600" },
        { id: "policy", label: "Policy Change", icon: "fa-scale-balanced", color: "text-indigo-600" },
        { id: "emergency", label: "Urgent Alert", icon: "fa-triangle-exclamation", color: "text-rose-600" },
        { id: "event", label: "Company Event", icon: "fa-calendar-star", color: "text-amber-600" },
        { id: "maintenance", label: "IT / Maintenance", icon: "fa-wrench", color: "text-teal-600" }
    ];

    const priorities = [
        { id: "low", label: "Low", bg: "bg-slate-100 text-slate-700 border-slate-200" },
        { id: "normal", label: "Normal", bg: "bg-blue-50 text-blue-700 border-blue-200" },
        { id: "high", label: "High", bg: "bg-amber-50 text-amber-700 border-amber-200" },
        { id: "urgent", label: "Urgent", bg: "bg-rose-50 text-rose-700 border-rose-200" }
    ];

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0056cf] flex items-center justify-center text-lg">
                            <i className="fa-solid fa-bullhorn"></i>
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-800">
                                {isEdit ? "Edit Announcement" : "Create New Announcement"}
                            </h3>
                            <p className="text-xs text-slate-500">
                                Broadcast news, guidelines, or urgent corporate updates to your workforce.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Tab Switcher */}
                        <div className="flex bg-slate-200/70 p-1 rounded-xl text-xs font-semibold">
                            <button
                                type="button"
                                onClick={() => setActiveTab("compose")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                                    activeTab === "compose" ? "bg-white text-slate-800 shadow-xs" : "text-slate-600 hover:text-slate-800"
                                }`}
                            >
                                Compose
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("preview")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                                    activeTab === "preview" ? "bg-white text-slate-800 shadow-xs" : "text-slate-600 hover:text-slate-800"
                                }`}
                            >
                                Preview
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>
                </div>

                {/* Form or Preview Body */}
                <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
                    <div className="p-6 overflow-y-auto flex-1 space-y-6">
                        {activeTab === "preview" ? (
                            /* Live Preview Mode */
                            <div className="space-y-4">
                                <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-800 flex items-center gap-2">
                                    <i className="fa-solid fa-eye"></i>
                                    <span>This is how this announcement will appear to target team members on their feed.</span>
                                </div>

                                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            {isPinned && (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                    <i className="fa-solid fa-thumbtack text-[10px]"></i> Pinned
                                                </span>
                                            )}
                                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase border ${
                                                priorities.find(p => p.id === priority)?.bg
                                            }`}>
                                                {priority} Priority
                                            </span>
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                                                {categories.find(c => c.id === category)?.label}
                                            </span>
                                        </div>
                                        <span className="text-xs text-slate-400">
                                            {isScheduled && publishAt ? `Scheduled: ${new Date(publishAt).toLocaleString()}` : "Published just now"}
                                        </span>
                                    </div>

                                    <h2 className="text-xl font-bold text-slate-900">
                                        {title || "Untitled Announcement"}
                                    </h2>

                                    {summary && (
                                        <p className="text-xs font-medium text-slate-500 italic border-l-2 border-[#0056cf] pl-3 py-0.5">
                                            {summary}
                                        </p>
                                    )}

                                    <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                                        {content || "No content provided."}
                                    </div>

                                    {/* Preview Attachments */}
                                    {(stagedFiles.length > 0 || existingAttachments.length > 0) && (
                                        <div className="pt-2 border-t border-slate-100 space-y-2">
                                            <div className="text-xs font-semibold text-slate-600">
                                                Attachments ({stagedFiles.length + existingAttachments.length})
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {existingAttachments.map((att, idx) => (
                                                    <div key={idx} className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700">
                                                        <i className="fa-solid fa-paperclip text-slate-400"></i>
                                                        <span className="font-medium truncate max-w-[150px]">{att.name}</span>
                                                    </div>
                                                ))}
                                                {stagedFiles.map((file, idx) => (
                                                    <div key={idx} className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50/50 text-xs text-blue-800">
                                                        <i className="fa-solid fa-paperclip text-blue-400"></i>
                                                        <span className="font-medium truncate max-w-[150px]">{file.name}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Preview Acknowledgement Card */}
                                    {requiresAcknowledgement && (
                                        <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                                                    <i className="fa-solid fa-signature"></i>
                                                </div>
                                                <div>
                                                    <div className="text-xs font-bold text-amber-900">
                                                        Read Acknowledgement Required
                                                    </div>
                                                    <div className="text-xs text-amber-700">
                                                        {acknowledgementPrompt}
                                                    </div>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                disabled
                                                className="px-4 py-2 bg-amber-600 text-white rounded-lg text-xs font-semibold shadow-xs shrink-0 opacity-80 cursor-not-allowed"
                                            >
                                                I Acknowledge
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            /* Compose Form Mode */
                            <>
                                {/* Row 1: Title */}
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                                            Announcement Title <span className="text-red-500">*</span>
                                        </label>
                                        <span className="text-[11px] text-slate-400">{title.length}/255</span>
                                    </div>
                                    <input
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        maxLength={255}
                                        placeholder="e.g. Q4 Company All-Hands & Strategy Briefing"
                                        required
                                        className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0056cf]/20 focus:border-[#0056cf] transition-all font-medium text-slate-800"
                                    />
                                </div>

                                {/* Row 2: Category & Priority */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                            Category
                                        </label>
                                        <select
                                            value={category}
                                            onChange={(e) => setCategory(e.target.value)}
                                            className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0056cf]/20 focus:border-[#0056cf] transition-all"
                                        >
                                            {categories.map(c => (
                                                <option key={c.id} value={c.id}>
                                                    {c.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                            Priority Level
                                        </label>
                                        <div className="grid grid-cols-4 gap-1.5">
                                            {priorities.map(p => (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => setPriority(p.id)}
                                                    className={`py-1.5 px-2 text-xs font-medium rounded-lg border text-center transition-all cursor-pointer ${
                                                        priority === p.id
                                                            ? `${p.bg} ring-2 ring-blue-500/30 font-semibold shadow-xs`
                                                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                                                    }`}
                                                >
                                                    {p.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {/* Row 3: Audience Selector Component */}
                                <div className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200">
                                    <AudienceSelector
                                        targetType={targetType}
                                        onChangeType={setTargetType}
                                        targetIds={targetIds}
                                        onChangeIds={setTargetIds}
                                        departments={audienceTargets.departments}
                                        teams={audienceTargets.teams}
                                        users={audienceTargets.users}
                                    />
                                </div>

                                {/* Row 4: Summary (Optional snippet) */}
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Short Summary / Highlight <span className="text-slate-400 font-normal lowercase">(optional)</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={summary}
                                        onChange={(e) => setSummary(e.target.value)}
                                        placeholder="One-line summary for email/notifications and carousel previews"
                                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                                    />
                                </div>

                                {/* Row 5: Content */}
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Detailed Announcement Message <span className="text-red-500">*</span>
                                    </label>
                                    <textarea
                                        value={content}
                                        onChange={(e) => setContent(e.target.value)}
                                        rows={7}
                                        placeholder="Write your announcement details here. Supports line breaks, bullet points, and clean paragraphs..."
                                        required
                                        className="w-full p-3.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0056cf]/20 focus:border-[#0056cf] transition-all resize-y leading-relaxed font-sans"
                                    ></textarea>
                                </div>

                                {/* Row 6: Attachments */}
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                                        File Attachments
                                    </label>

                                    {/* Existing Attachments */}
                                    {existingAttachments.length > 0 && (
                                        <div className="flex flex-wrap gap-2 mb-2">
                                            {existingAttachments.map((att, idx) => (
                                                <div key={idx} className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700">
                                                    <i className="fa-solid fa-paperclip text-slate-400"></i>
                                                    <span className="font-medium truncate max-w-[150px]">{att.name}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveExistingAttachment(idx)}
                                                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                                                    >
                                                        <i className="fa-solid fa-xmark"></i>
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* Staged New Files */}
                                    {stagedFiles.length > 0 && (
                                        <div className="flex flex-wrap gap-2 mb-2">
                                            {stagedFiles.map((file, idx) => (
                                                <div key={idx} className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50/50 text-xs text-blue-800">
                                                    <i className="fa-solid fa-file text-blue-400"></i>
                                                    <span className="font-medium truncate max-w-[150px]">{file.name}</span>
                                                    <span className="text-[10px] text-blue-500">
                                                        ({Math.round(file.size / 1024)} KB)
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveStagedFile(idx)}
                                                        className="text-blue-400 hover:text-red-500 cursor-pointer ml-1"
                                                    >
                                                        <i className="fa-solid fa-xmark"></i>
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <label className="border-2 border-dashed border-slate-200 hover:border-[#0056cf] rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer transition-colors bg-slate-50/50 hover:bg-blue-50/20">
                                        <i className="fa-solid fa-cloud-arrow-up text-xl text-slate-400 mb-1"></i>
                                        <span className="text-xs font-semibold text-slate-700">
                                            Click to attach documents, PDFs, or images
                                        </span>
                                        <span className="text-[11px] text-slate-400 mt-0.5">
                                            Supports PDF, DOCX, XLSX, PNG, JPG (Up to 10MB per file)
                                        </span>
                                        <input
                                            type="file"
                                            multiple
                                            onChange={handleFileChange}
                                            className="hidden"
                                        />
                                    </label>
                                </div>

                                {/* Row 7: Governance & Switches */}
                                <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/40 space-y-3.5">
                                    <div className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                        Governance &amp; Engagement Options
                                    </div>

                                    {/* Pin toggle */}
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <div className="flex items-center gap-2.5">
                                            <i className="fa-solid fa-thumbtack text-amber-500 text-sm"></i>
                                            <div>
                                                <div className="text-xs font-semibold text-slate-800">
                                                    Pin to top of announcement feed
                                                </div>
                                                <div className="text-[11px] text-slate-400">
                                                    Keep this notice prominently at the top of the feed for maximum visibility.
                                                </div>
                                            </div>
                                        </div>
                                        <input
                                            type="checkbox"
                                            checked={isPinned}
                                            onChange={(e) => setIsPinned(e.target.checked)}
                                            className="w-4 h-4 text-[#0056cf] rounded border-slate-300 focus:ring-0 cursor-pointer"
                                        />
                                    </label>

                                    {/* Acknowledgement toggle */}
                                    <div className="space-y-2 pt-2 border-t border-slate-100">
                                        <label className="flex items-center justify-between cursor-pointer">
                                            <div className="flex items-center gap-2.5">
                                                <i className="fa-solid fa-signature text-emerald-600 text-sm"></i>
                                                <div>
                                                    <div className="text-xs font-semibold text-slate-800">
                                                        Require read-acknowledgement from audience
                                                    </div>
                                                    <div className="text-[11px] text-slate-400">
                                                        Track employee confirmations and generate audit acknowledgement reports.
                                                    </div>
                                                </div>
                                            </div>
                                            <input
                                                type="checkbox"
                                                checked={requiresAcknowledgement}
                                                onChange={(e) => setRequiresAcknowledgement(e.target.checked)}
                                                className="w-4 h-4 text-[#0056cf] rounded border-slate-300 focus:ring-0 cursor-pointer"
                                            />
                                        </label>

                                        {requiresAcknowledgement && (
                                            <div className="pl-6 pt-1">
                                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                                    Acknowledgement Prompt Message:
                                                </label>
                                                <input
                                                    type="text"
                                                    value={acknowledgementPrompt}
                                                    onChange={(e) => setAcknowledgementPrompt(e.target.value)}
                                                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {/* Allow comments toggle */}
                                    <label className="flex items-center justify-between cursor-pointer pt-2 border-t border-slate-100">
                                        <div className="flex items-center gap-2.5">
                                            <i className="fa-solid fa-comments text-cyan-600 text-sm"></i>
                                            <div>
                                                <div className="text-xs font-semibold text-slate-800">
                                                    Allow audience to comment / ask questions
                                                </div>
                                                <div className="text-[11px] text-slate-400">
                                                    Let authorized readers post inquiries and feedback on this announcement.
                                                </div>
                                            </div>
                                        </div>
                                        <input
                                            type="checkbox"
                                            checked={allowComments}
                                            onChange={(e) => setAllowComments(e.target.checked)}
                                            className="w-4 h-4 text-[#0056cf] rounded border-slate-300 focus:ring-0 cursor-pointer"
                                        />
                                    </label>
                                </div>

                                {/* Row 8: Publishing Schedule & Expiry */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                                    <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                                        <label className="flex items-center justify-between cursor-pointer">
                                            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                                <i className="fa-solid fa-clock text-blue-500"></i>
                                                Schedule for Later
                                            </span>
                                            <input
                                                type="checkbox"
                                                checked={isScheduled}
                                                onChange={(e) => setIsScheduled(e.target.checked)}
                                                className="w-4 h-4 text-[#0056cf] rounded border-slate-300 focus:ring-0"
                                            />
                                        </label>
                                        {isScheduled && (
                                            <input
                                                type="datetime-local"
                                                value={publishAt}
                                                onChange={(e) => setPublishAt(e.target.value)}
                                                required={isScheduled}
                                                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                                            />
                                        )}
                                    </div>

                                    <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                                        <label className="flex items-center justify-between cursor-pointer">
                                            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                                <i className="fa-solid fa-calendar-xmark text-rose-500"></i>
                                                Set Expiry Date
                                            </span>
                                            <input
                                                type="checkbox"
                                                checked={hasExpiry}
                                                onChange={(e) => setHasExpiry(e.target.checked)}
                                                className="w-4 h-4 text-[#0056cf] rounded border-slate-300 focus:ring-0"
                                            />
                                        </label>
                                        {hasExpiry && (
                                            <input
                                                type="datetime-local"
                                                value={expiresAt}
                                                onChange={(e) => setExpiresAt(e.target.value)}
                                                required={hasExpiry}
                                                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0056cf]"
                                            />
                                        )}
                                    </div>
                                </div>
                            </>
                        )}
                    </div>

                    {/* Footer Actions */}
                    <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>

                        <div className="flex items-center gap-2">
                            {activeTab === "compose" && (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab("preview")}
                                    className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                                >
                                    Preview
                                </button>
                            )}

                            <button
                                type="submit"
                                disabled={submitting}
                                className="px-6 py-2 text-xs font-semibold rounded-xl text-white bg-[#0056cf] hover:bg-blue-700 shadow-sm transition-all disabled:opacity-50 cursor-pointer flex items-center gap-2"
                            >
                                {submitting ? (
                                    <>
                                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                        <span>Saving...</span>
                                    </>
                                ) : (
                                    <>
                                        <i className="fa-solid fa-paper-plane text-xs"></i>
                                        <span>
                                            {isEdit
                                                ? "Save Changes"
                                                : isScheduled
                                                    ? "Schedule Announcement"
                                                    : "Publish Announcement"}
                                        </span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
