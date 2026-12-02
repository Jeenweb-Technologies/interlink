import { useEffect, useState } from "react";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { ShieldAlert, FileWarning, Lock, Loader2, Download } from "lucide-react";
import { fetchDocumentStreamBlob } from "../../api/documentApi";
import { formatBytes } from "./docTokens";

const sanitizeHtmlBasic = (html = "") => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(html), "text/html");
    doc.querySelectorAll("script, iframe, object, embed, link, style").forEach((el) => el.remove());
    doc.querySelectorAll("*").forEach((el) => {
        for (const attr of Array.from(el.attributes)) {
            if (attr.name.toLowerCase().startsWith("on") || String(attr.value).trim().toLowerCase().startsWith("javascript:")) {
                el.removeAttribute(attr.name);
            }
        }
    });
    return doc.body.innerHTML;
};

export default function DocumentPreviewPane({ documentItem, onDownload }) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [blobUrl, setBlobUrl] = useState("");
    const [previewKind, setPreviewKind] = useState(""); // pdf | image | docx | sheet | text | unsupported | quarantined
    const [htmlContent, setHtmlContent] = useState("");
    const [textContent, setTextContent] = useState("");
    const [sheetRows, setSheetRows] = useState([]);
    const [sheetName, setSheetName] = useState("");

    const ext = String(documentItem?.extension || "").toLowerCase();
    const mime = String(documentItem?.mime_type || "").toLowerCase();
    const scanStatus = documentItem?.scan_status;
    const isRestricted =
        documentItem?.classification_key === "restricted" ||
        documentItem?.classification_key === "highly_confidential";

    useEffect(() => {
        let active = true;
        let createdUrl = "";

        const loadPreview = async () => {
            if (!documentItem?.id) return;
            setError("");
            setHtmlContent("");
            setTextContent("");
            setSheetRows([]);
            setBlobUrl("");

            if (scanStatus === "infected" || documentItem.status === "quarantined") {
                setPreviewKind("quarantined");
                return;
            }
            if (!documentItem.is_preview_supported) {
                setPreviewKind("unsupported");
                return;
            }

            try {
                setLoading(true);
                const res = await fetchDocumentStreamBlob(documentItem.id, "preview");
                if (!active) return;

                const blob = res.data;
                if (ext === ".pdf" || mime === "application/pdf") {
                    createdUrl = URL.createObjectURL(blob);
                    setBlobUrl(createdUrl);
                    setPreviewKind("pdf");
                } else if (mime.startsWith("image/") || [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
                    createdUrl = URL.createObjectURL(blob);
                    setBlobUrl(createdUrl);
                    setPreviewKind("image");
                } else if (ext === ".docx") {
                    const buf = await blob.arrayBuffer();
                    const result = await mammoth.convertToHtml({ arrayBuffer: buf });
                    if (!active) return;
                    setHtmlContent(sanitizeHtmlBasic(result.value || "<p>Empty document.</p>"));
                    setPreviewKind("docx");
                } else if ([".xlsx", ".xls", ".csv"].includes(ext)) {
                    const buf = await blob.arrayBuffer();
                    const wb = XLSX.read(buf, { type: "array" });
                    const firstSheet = wb.SheetNames[0];
                    const rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { header: 1 }).slice(0, 120);
                    if (!active) return;
                    setSheetName(firstSheet || "Sheet1");
                    setSheetRows(rows);
                    setPreviewKind("sheet");
                } else if ([".txt", ".md"].includes(ext) || mime.startsWith("text/")) {
                    const txt = await blob.text();
                    if (!active) return;
                    setTextContent(txt.slice(0, 100000));
                    setPreviewKind("text");
                } else {
                    setPreviewKind("unsupported");
                }
            } catch (err) {
                if (!active) return;
                setError(err.response?.data?.message || "Unable to render secure preview for this document.");
            } finally {
                if (active) setLoading(false);
            }
        };

        loadPreview();

        return () => {
            active = false;
            if (createdUrl) URL.revokeObjectURL(createdUrl);
        };
    }, [documentItem?.id, documentItem?.current_version_id, ext, mime, scanStatus, documentItem?.status, documentItem?.is_preview_supported]);

    if (loading) {
        return (
            <div className="h-96 flex flex-col items-center justify-center bg-[#F6F8FB] rounded-2xl border border-[#E2E8F0] gap-2">
                <Loader2 className="w-7 h-7 animate-spin text-[#2878C7]" />
                <p className="text-xs font-semibold text-[#5B6573]">Loading authenticated preview from private vault...</p>
            </div>
        );
    }

    if (previewKind === "quarantined") {
        return (
            <div className="h-80 flex flex-col items-center justify-center bg-rose-50 rounded-2xl border border-rose-200 p-6 text-center space-y-2">
                <ShieldAlert className="w-10 h-10 text-rose-600" />
                <h3 className="text-sm font-bold text-rose-800">File Quarantined</h3>
                <p className="text-xs text-rose-700 max-w-md">
                    {documentItem.scan_detail || "This file failed malware/signature inspection and cannot be previewed or downloaded."}
                </p>
            </div>
        );
    }

    if (previewKind === "unsupported") {
        return (
            <div className="h-80 flex flex-col items-center justify-center bg-[#F6F8FB] rounded-2xl border border-[#E2E8F0] p-6 text-center space-y-3">
                <FileWarning className="w-10 h-10 text-amber-600" />
                <div>
                    <h3 className="text-sm font-bold text-[#17212F]">Preview Not Supported for {ext || mime || "this format"}</h3>
                    <p className="text-xs text-[#5B6573] max-w-md mt-1">
                        For security, unsupported binary formats are never executed in the browser.
                    </p>
                </div>
                <div className="text-[11px] text-[#5B6573]">
                    File: <strong>{documentItem.original_filename}</strong> ({formatBytes(documentItem.size_bytes)})
                </div>
                {onDownload && !isRestricted && (
                    <button
                        type="button"
                        onClick={onDownload}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        Download Original Safely
                    </button>
                )}
            </div>
        );
    }

    if (error) {
        return (
            <div className="h-72 flex flex-col items-center justify-center bg-amber-50 rounded-2xl border border-amber-200 p-6 text-center space-y-2">
                <Lock className="w-8 h-8 text-amber-600" />
                <p className="text-xs font-semibold text-amber-900">{error}</p>
            </div>
        );
    }

    return (
        <div className="space-y-2">
            {isRestricted && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-[11px] font-semibold text-amber-900">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                        {documentItem.classification_label || documentItem.classification_key} content: raw download disabled; served via authenticated session stream.
                    </span>
                </div>
            )}

            <div
                onContextMenu={(e) => isRestricted && e.preventDefault()}
                className={`rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden ${isRestricted ? "select-none" : ""}`}
            >
                {previewKind === "pdf" && blobUrl && (
                    <iframe
                        title={documentItem.title}
                        src={isRestricted ? `${blobUrl}#toolbar=0&navpanes=0` : blobUrl}
                        className="w-full h-[520px] bg-slate-100"
                    />
                )}

                {previewKind === "image" && blobUrl && (
                    <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[520px] overflow-auto">
                        <img
                            src={blobUrl}
                            alt={documentItem.title}
                            draggable={!isRestricted}
                            className="max-h-[480px] rounded-xl shadow-sm object-contain"
                        />
                    </div>
                )}

                {previewKind === "docx" && (
                    <div
                        className="p-6 max-h-[520px] overflow-y-auto prose prose-sm max-w-none text-[#17212F]"
                        dangerouslySetInnerHTML={{ __html: htmlContent }}
                    />
                )}

                {previewKind === "sheet" && (
                    <div className="p-4 max-h-[520px] overflow-auto space-y-2">
                        <div className="text-[11px] font-bold text-[#5B6573]">Sheet: {sheetName} (showing up to 120 rows)</div>
                        <table className="w-full text-xs border-collapse">
                            <tbody>
                                {sheetRows.map((row, rIdx) => (
                                    <tr key={rIdx} className={rIdx === 0 ? "bg-[#F6F8FB] font-bold" : "border-t border-[#E2E8F0]"}>
                                        {(Array.isArray(row) ? row : []).map((cell, cIdx) => (
                                            <td key={cIdx} className="px-2.5 py-1.5 border border-[#E2E8F0] whitespace-nowrap">
                                                {String(cell ?? "")}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {previewKind === "text" && (
                    <pre className="p-5 max-h-[520px] overflow-auto text-xs font-mono text-[#17212F] whitespace-pre-wrap bg-[#F6F8FB]">
                        {textContent}
                    </pre>
                )}
            </div>
        </div>
    );
}
