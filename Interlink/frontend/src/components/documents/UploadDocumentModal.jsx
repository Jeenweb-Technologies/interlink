import { useState, useRef, useEffect } from "react";
import { UploadCloud, X, FileText, ShieldCheck, AlertTriangle, Plus, Trash2, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { uploadDocumentsBatch } from "../../api/documentApi";
import { formatBytes, CLASSIFICATION_CONFIG } from "./docTokens";

export default function UploadDocumentModal({
    isOpen,
    onClose,
    spaceId,
    spaceName,
    folderId = null,
    initialFiles = [],
    onUploaded
}) {
    const fileInputRef = useRef(null);
    const [files, setFiles] = useState([]);
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [classificationKey, setClassificationKey] = useState("internal");
    const [priority, setPriority] = useState("medium");
    const [labelsText, setLabelsText] = useState("");
    const [revisionNotes, setRevisionNotes] = useState("Initial upload");
    const [metaPairs, setMetaPairs] = useState([{ key: "", value: "" }]);
    const [dragging, setDragging] = useState(false);

    const [uploading, setUploading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [scanStage, setScanStage] = useState(""); // "" | "uploading" | "scanning" | "done"
    const [rejectedFiles, setRejectedFiles] = useState([]);

    useEffect(() => {
        if (!isOpen || initialFiles.length === 0) return;
        const t = setTimeout(() => {
            setFiles((prev) => {
                const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
                const additions = initialFiles.filter((f) => !seen.has(`${f.name}:${f.size}`));
                return [...prev, ...additions].slice(0, 20);
            });
        }, 0);
        return () => clearTimeout(t);
    }, [isOpen, initialFiles]);

    if (!isOpen) return null;

    const addFiles = (incoming) => {
        const list = Array.from(incoming || []);
        if (list.length === 0) return;
        setFiles((prev) => {
            const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
            const merged = [...prev];
            for (const f of list) {
                if (!seen.has(`${f.name}:${f.size}`) && merged.length < 20) {
                    merged.push(f);
                }
            }
            return merged;
        });
        setRejectedFiles([]);
    };

    const removeFile = (idx) => {
        setFiles((prev) => prev.filter((_, i) => i !== idx));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!spaceId) {
            toast.error("Please select a target space before uploading.");
            return;
        }
        if (files.length === 0) {
            toast.error("Please select at least one file.");
            return;
        }

        const customMetadata = {};
        for (const pair of metaPairs) {
            const k = pair.key.trim();
            if (k) customMetadata[k] = pair.value.trim();
        }

        const formData = new FormData();
        formData.append("spaceId", String(spaceId));
        if (folderId) formData.append("folderId", String(folderId));
        if (files.length === 1 && title.trim()) formData.append("title", title.trim());
        if (description.trim()) formData.append("description", description.trim());
        formData.append("classificationKey", classificationKey);
        formData.append("priority", priority);
        formData.append("labels", JSON.stringify(labelsText.split(",").map((s) => s.trim()).filter(Boolean)));
        formData.append("customMetadata", JSON.stringify(customMetadata));
        formData.append("revisionNotes", revisionNotes.trim() || "Initial upload");
        for (const f of files) {
            formData.append("files", f);
        }

        try {
            setUploading(true);
            setProgress(0);
            setScanStage("uploading");
            setRejectedFiles([]);

            const res = await uploadDocumentsBatch(formData, (evt) => {
                if (evt.total) {
                    const pct = Math.round((evt.loaded * 100) / evt.total);
                    setProgress(pct);
                    if (pct >= 100) setScanStage("scanning");
                }
            });

            setScanStage("done");
            const data = res.data || {};
            if (data.rejected?.length) {
                setRejectedFiles(data.rejected);
            }
            if (data.uploaded?.length) {
                toast.success(`${data.uploaded.length} document(s) encrypted into private vault.`);
                onUploaded?.(data);
                if (!data.rejected?.length) {
                    setFiles([]);
                    setTitle("");
                    setDescription("");
                    setLabelsText("");
                    setMetaPairs([{ key: "", value: "" }]);
                    onClose();
                }
            }
        } catch (err) {
            const resp = err.response?.data;
            if (resp?.rejected?.length) {
                setRejectedFiles(resp.rejected);
            }
            toast.error(resp?.message || "Upload failed.");
            setScanStage("");
        } finally {
            setUploading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4" data-screen-id="DOC-03">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F6F8FB]">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-03</span>
                            <h2 className="text-base font-bold text-[#17212F]">Upload Documents to Private Vault</h2>
                        </div>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Target space: <span className="font-semibold text-[#17212F]">{spaceName || "Current Space"}</span>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={uploading}
                        className="p-2 rounded-xl text-[#5B6573] hover:text-[#17212F] hover:bg-slate-200/60 transition-colors cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
                    {/* Dropzone */}
                    <div
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={(e) => {
                            e.preventDefault();
                            setDragging(false);
                            addFiles(e.dataTransfer.files);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
                            dragging
                                ? "border-[#2878C7] bg-blue-50/70"
                                : "border-[#E2E8F0] hover:border-[#2878C7] bg-[#F6F8FB]"
                        }`}
                    >
                        <input
                            ref={fileInputRef}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(e) => addFiles(e.target.files)}
                        />
                        <UploadCloud className="w-9 h-9 text-[#2878C7] mx-auto mb-2" />
                        <p className="text-sm font-bold text-[#17212F]">Drag &amp; drop up to 20 files, or click to browse</p>
                        <p className="text-xs text-[#5B6573] mt-1">
                            Executable files are blocked. Files are hashed (SHA-256) and malware-scanned in private vault.
                        </p>
                    </div>

                    {/* Selected files list */}
                    {files.length > 0 && (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                            {files.map((file, idx) => (
                                <div key={`${file.name}-${idx}`} className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0]">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <FileText className="w-4 h-4 text-[#2878C7] shrink-0" />
                                        <span className="text-xs font-semibold text-[#17212F] truncate">{file.name}</span>
                                        <span className="text-[11px] text-[#5B6573] shrink-0">({formatBytes(file.size)})</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => removeFile(idx)}
                                        disabled={uploading}
                                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Upload & Scan Progress */}
                    {uploading && (
                        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
                            <div className="flex items-center justify-between text-xs font-bold text-[#17365D]">
                                <span className="flex items-center gap-2">
                                    {scanStage === "scanning" ? (
                                        <>
                                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2878C7]" />
                                            Verifying file signatures &amp; running malware scan...
                                        </>
                                    ) : (
                                        <>
                                            <ShieldCheck className="w-3.5 h-3.5 text-[#2878C7]" />
                                            Encrypting &amp; uploading to private vault...
                                        </>
                                    )}
                                </span>
                                <span>{progress}%</span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-blue-100 overflow-hidden">
                                <div className="h-full bg-[#2878C7] transition-all duration-200" style={{ width: `${progress}%` }} />
                            </div>
                        </div>
                    )}

                    {/* Policy Rejection Notice */}
                    {rejectedFiles.length > 0 && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700">
                                <AlertTriangle className="w-4 h-4" />
                                Some files were blocked by security/quota policy:
                            </div>
                            {rejectedFiles.map((r, i) => (
                                <p key={i} className="text-xs text-rose-700 pl-5">
                                    <strong>{r.filename}:</strong> {r.message}
                                </p>
                            ))}
                        </div>
                    )}

                    {/* Metadata Form */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {files.length <= 1 && (
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Document Title (Optional)</label>
                                <input
                                    type="text"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="Defaults to filename"
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                                />
                            </div>
                        )}

                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Classification Tier</label>
                            <select
                                value={classificationKey}
                                onChange={(e) => setClassificationKey(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white focus:outline-none focus:border-[#2878C7]"
                            >
                                {Object.entries(CLASSIFICATION_CONFIG).map(([key, cfg]) => (
                                    <option key={key} value={key}>
                                        {cfg.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Priority</label>
                            <select
                                value={priority}
                                onChange={(e) => setPriority(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white focus:outline-none focus:border-[#2878C7]"
                            >
                                <option value="low">Low</option>
                                <option value="medium">Medium</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                            </select>
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Labels (comma separated)</label>
                            <input
                                type="text"
                                value={labelsText}
                                onChange={(e) => setLabelsText(e.target.value)}
                                placeholder="e.g. compliance, q4-audit, hr-policy"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                            />
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Description</label>
                            <textarea
                                rows={2}
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Summary or context for reviewers and search..."
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                            />
                        </div>

                        <div className="sm:col-span-2">
                            <label className="block text-xs font-bold text-[#17212F] mb-1">Revision Notes</label>
                            <input
                                type="text"
                                value={revisionNotes}
                                onChange={(e) => setRevisionNotes(e.target.value)}
                                placeholder="Initial upload"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                            />
                        </div>
                    </div>

                    {/* Custom Metadata Pairs */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#17212F]">Custom Metadata Fields</span>
                            <button
                                type="button"
                                onClick={() => setMetaPairs((p) => [...p, { key: "", value: "" }])}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2878C7] hover:underline cursor-pointer"
                            >
                                <Plus className="w-3 h-3" /> Add Field
                            </button>
                        </div>
                        {metaPairs.map((pair, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={pair.key}
                                    onChange={(e) =>
                                        setMetaPairs((prev) => prev.map((it, i) => (i === idx ? { ...it, key: e.target.value } : it)))
                                    }
                                    placeholder="Key (e.g. Contract ID)"
                                    className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                                />
                                <input
                                    type="text"
                                    value={pair.value}
                                    onChange={(e) =>
                                        setMetaPairs((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)))
                                    }
                                    placeholder="Value"
                                    className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                                />
                                {metaPairs.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => setMetaPairs((prev) => prev.filter((_, i) => i !== idx))}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Footer */}
                    <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={uploading}
                            className="px-4 py-2 rounded-xl border border-[#E2E8F0] text-xs font-bold text-[#5B6573] hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={uploading || files.length === 0}
                            className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                            {uploading ? "Uploading..." : `Upload ${files.length || ""} File${files.length === 1 ? "" : "s"}`}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
