import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { History, Upload, RotateCcw, GitCompare, X, Loader2 } from "lucide-react";
import {
    getDocumentVersions,
    uploadNewDocumentVersion,
    compareDocumentVersions,
    restoreDocumentVersion
} from "../../api/documentApi";
import { ScanBadge } from "./docConstants";
import { formatBytes } from "./docTokens";

export default function VersionHistoryPanel({ documentId, canUploadVersion, canRestore, onVersionChanged }) {
    const [loading, setLoading] = useState(true);
    const [versions, setVersions] = useState([]);
    const [file, setFile] = useState(null);
    const [revisionNotes, setRevisionNotes] = useState("");
    const [majorVersion, setMajorVersion] = useState(false);
    const [uploading, setUploading] = useState(false);

    const [compareIds, setCompareIds] = useState({ v1: "", v2: "" });
    const [compareResult, setCompareResult] = useState(null);
    const [comparing, setComparing] = useState(false);

    const loadVersions = useCallback(async () => {
        try {
            setLoading(true);
            const res = await getDocumentVersions(documentId);
            const list = res.data?.versions || [];
            setVersions(list);
            if (list.length >= 2) {
                setCompareIds({ v1: String(list[1].id), v2: String(list[0].id) });
            }
        } catch {
            toast.error("Failed to load version history.");
        } finally {
            setLoading(false);
        }
    }, [documentId]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadVersions();
        }, 0);
        return () => clearTimeout(t);
    }, [loadVersions]);

    const handleUploadVersion = async (e) => {
        e.preventDefault();
        if (!file) return toast.error("Select a file for the new revision.");
        const fd = new FormData();
        fd.append("file", file);
        fd.append("revisionNotes", revisionNotes.trim() || "Updated revision");
        fd.append("majorVersion", String(majorVersion));

        try {
            setUploading(true);
            const res = await uploadNewDocumentVersion(documentId, fd);
            toast.success(res.data?.message || "New version uploaded.");
            setFile(null);
            setRevisionNotes("");
            setMajorVersion(false);
            await loadVersions();
            onVersionChanged?.();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to upload version.");
        } finally {
            setUploading(false);
        }
    };

    const handleRestore = async (versionId) => {
        try {
            const res = await restoreDocumentVersion(documentId, versionId);
            toast.success(res.data?.message || "Version restored.");
            await loadVersions();
            onVersionChanged?.();
        } catch (err) {
            toast.error(err.response?.data?.message || "Restore failed.");
        }
    };

    const handleCompare = async () => {
        if (!compareIds.v1 || !compareIds.v2 || compareIds.v1 === compareIds.v2) {
            return toast.error("Select two different versions to compare.");
        }
        try {
            setComparing(true);
            const res = await compareDocumentVersions(documentId, compareIds.v1, compareIds.v2);
            setCompareResult(res.data);
        } catch (err) {
            toast.error(err.response?.data?.message || "Comparison failed.");
        } finally {
            setComparing(false);
        }
    };

    if (loading) {
        return (
            <div className="p-6 flex items-center justify-center gap-2 text-xs text-[#5B6573]">
                <Loader2 className="w-4 h-4 animate-spin text-[#2878C7]" /> Loading version timeline...
            </div>
        );
    }

    return (
        <div className="space-y-4" data-screen-id="DOC-09">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-09</span>
                    <h3 className="text-sm font-bold text-[#17212F]">Version History ({versions.length})</h3>
                </div>

                {versions.length >= 2 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                            value={compareIds.v1}
                            onChange={(e) => setCompareIds((p) => ({ ...p, v1: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] bg-white"
                        >
                            {versions.map((v) => (
                                <option key={v.id} value={v.id}>
                                    v{v.version_number}
                                </option>
                            ))}
                        </select>
                        <span className="text-[#5B6573] font-bold">vs</span>
                        <select
                            value={compareIds.v2}
                            onChange={(e) => setCompareIds((p) => ({ ...p, v2: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-xl border border-[#E2E8F0] bg-white"
                        >
                            {versions.map((v) => (
                                <option key={v.id} value={v.id}>
                                    v{v.version_number}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            disabled={comparing}
                            onClick={handleCompare}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#2878C7] text-white font-bold cursor-pointer"
                        >
                            <GitCompare className="w-3.5 h-3.5" />
                            {comparing ? "Comparing..." : "Compare"}
                        </button>
                    </div>
                )}
            </div>

            {canUploadVersion && (
                <form onSubmit={handleUploadVersion} className="bg-[#F6F8FB] rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                    <div className="text-xs font-bold text-[#17212F] flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-[#2878C7]" />
                        Upload New Revision
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                        <input
                            type="file"
                            onChange={(e) => setFile(e.target.files?.[0] || null)}
                            className="text-xs file:mr-2 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#17365D] file:text-white file:font-bold"
                        />
                        <input
                            type="text"
                            value={revisionNotes}
                            onChange={(e) => setRevisionNotes(e.target.value)}
                            placeholder="Revision notes (e.g. Updated clause 4.2)"
                            className="px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                        />
                        <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#17212F] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={majorVersion}
                                    onChange={(e) => setMajorVersion(e.target.checked)}
                                    className="accent-[#2878C7]"
                                />
                                Major (v+1.0)
                            </label>
                            <button
                                type="submit"
                                disabled={uploading || !file}
                                className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                                {uploading ? "Uploading..." : "Upload"}
                            </button>
                        </div>
                    </div>
                </form>
            )}

            {/* Version Timeline */}
            <div className="space-y-2">
                {versions.map((v) => (
                    <div
                        key={v.id}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            v.is_current ? "bg-blue-50/40 border-[#2878C7]" : "bg-white border-[#E2E8F0]"
                        }`}
                    >
                        <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#17365D]">
                                    <History className="w-3.5 h-3.5" /> v{v.version_number}
                                </span>
                                {v.is_current && (
                                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#2878C7] text-white">
                                        Current
                                    </span>
                                )}
                                <ScanBadge scanStatus={v.scan_status} />
                            </div>
                            <p className="text-xs text-[#17212F] font-semibold">
                                {v.original_filename} ({formatBytes(v.size_bytes)})
                            </p>
                            <p className="text-[11px] text-[#5B6573]">
                                Uploaded by <strong>{v.uploaded_by_name || "User"}</strong> on{" "}
                                {new Date(v.created_at).toLocaleString()} • {v.revision_notes || "No notes"}
                            </p>
                        </div>

                        {!v.is_current && canRestore && (
                            <button
                                type="button"
                                onClick={() => handleRestore(v.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17365D] cursor-pointer shrink-0"
                            >
                                <RotateCcw className="w-3.5 h-3.5" /> Restore Version
                            </button>
                        )}
                    </div>
                ))}
            </div>

            {/* Side-by-Side Comparison Modal */}
            {compareResult && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden">
                        <div className="px-5 py-3 border-b border-[#E2E8F0] bg-[#F6F8FB] flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">
                                Side-by-Side Compare: v{compareResult.left?.version_number} vs v{compareResult.right?.version_number}
                            </h3>
                            <button type="button" onClick={() => setCompareResult(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#E2E8F0] overflow-y-auto flex-1">
                            {[compareResult.left, compareResult.right].map((side, idx) => (
                                <div key={idx} className="p-4 space-y-2">
                                    <div className="text-xs font-bold text-[#17365D]">
                                        v{side?.version_number} • {side?.original_filename} ({formatBytes(side?.size_bytes)})
                                    </div>
                                    <p className="text-[11px] text-[#5B6573]">
                                        {side?.uploaded_by_name} • {side?.revision_notes}
                                    </p>
                                    <pre className="p-3 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] text-[11px] font-mono whitespace-pre-wrap max-h-[55vh] overflow-auto">
                                        {side?.text}
                                    </pre>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
