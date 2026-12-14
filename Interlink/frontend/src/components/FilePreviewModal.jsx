import { useState, useEffect, useMemo, useRef } from "react";
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import DOMPurify from "dompurify";
import JSZip from "jszip";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { fetchProtectedAttachmentBlobUrl } from "../api/chatApi";
import DiagonalWatermarkOverlay from "./chat/DiagonalWatermarkOverlay";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_PREVIEW_ROWS = 2000;
const MAX_PREVIEW_LINES = 5000;

const getExcelColumnLabel = (index) => {
    let label = "";
    let n = index;
    while (n >= 0) {
        label = String.fromCharCode(65 + (n % 26)) + label;
        n = Math.floor(n / 26) - 1;
    }
    return label;
};

// Best-effort readable paragraph extraction for legacy Word 97-2003 (.doc) binaries
const extractReadableTextFromLegacyDoc = (arrayBuffer) => {
    const bytes = new Uint8Array(arrayBuffer);
    const chunks = [];
    // Scan UTF-16LE runs first (modern .doc stores text as UTF-16LE)
    let cur16 = [];
    for (let i = 0; i + 1 < bytes.length; i += 2) {
        const lo = bytes[i];
        const hi = bytes[i + 1];
        const code = lo | (hi << 8);
        const isPrintable =
            (code >= 32 && code <= 126) ||
            code === 9 ||
            code === 10 ||
            code === 13 ||
            (code >= 160 && code <= 8250);
        if (isPrintable && hi < 32) {
            cur16.push(code === 13 ? "\n" : String.fromCharCode(code));
        } else {
            if (cur16.length >= 12) chunks.push(cur16.join(""));
            cur16 = [];
        }
    }
    if (cur16.length >= 12) chunks.push(cur16.join(""));

    // Fallback ASCII scan if minimal UTF-16LE text found
    if (chunks.join("").trim().length < 40) {
        let curAscii = [];
        for (let i = 0; i < bytes.length; i++) {
            const b = bytes[i];
            if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
                curAscii.push(b === 13 ? "\n" : String.fromCharCode(b));
            } else {
                if (curAscii.length >= 16) chunks.push(curAscii.join(""));
                curAscii = [];
            }
        }
        if (curAscii.length >= 16) chunks.push(curAscii.join(""));
    }

    const noisePattern = /^(Microsoft (Office )?Word|Normal\.dotm?|Times New Roman|Calibri|Cambria|Arial|Heading \d|Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|\d+Table)$/i;
    return chunks
        .join("\n")
        .split(/\r?\n+/)
        .map((line) => line.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "").trim())
        .filter((line) => line.length >= 2 && /[A-Za-z0-9]/.test(line) && !noisePattern.test(line));
};

// Lightweight RTF to clean paragraphs
const extractTextFromRtf = (raw) => {
    if (!raw) return "";
    return raw
        .replace(/\\par[d]?/g, "\n")
        .replace(/\\tab/g, "    ")
        .replace(/\\line/g, "\n")
        .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer|footnote)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, "")
        .replace(/\\[a-zA-Z]+-?\d* ?/g, "")
        .replace(/[{}]/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
};

const escapeHtmlText = (str) =>
    String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

function PdfCanvasPage({ pdfDoc, pageNum, scale }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        if (!pdfDoc || !canvasRef.current) return;
        let cancelled = false;
        let renderTask = null;

        const renderPage = async () => {
            try {
                const page = await pdfDoc.getPage(pageNum);
                if (cancelled || !canvasRef.current) return;

                const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
                const viewport = page.getViewport({ scale });
                const canvas = canvasRef.current;
                const context = canvas.getContext("2d");
                if (!context) return;

                canvas.width = Math.floor(viewport.width * dpr);
                canvas.height = Math.floor(viewport.height * dpr);
                canvas.style.width = `${Math.floor(viewport.width)}px`;
                canvas.style.height = `${Math.floor(viewport.height)}px`;

                context.setTransform(dpr, 0, 0, dpr, 0, 0);
                renderTask = page.render({ canvasContext: context, viewport });
                await renderTask.promise;
            } catch (err) {
                if (err?.name !== "RenderingCancelledException") {
                    console.warn(`PDF page ${pageNum} render warning:`, err?.message || err);
                }
            }
        };

        renderPage();
        return () => {
            cancelled = true;
            if (renderTask) {
                try { renderTask.cancel(); } catch (_) {}
            }
        };
    }, [pdfDoc, pageNum, scale]);

    return (
        <div className="bg-white rounded-xl shadow-md border border-slate-200 overflow-hidden mx-auto w-fit relative">
            <canvas ref={canvasRef} className="block max-w-full h-auto" />
            <div className="px-3 py-1 bg-slate-50 border-t border-slate-100 text-[10px] font-semibold text-slate-400 text-right">
                Page {pageNum}
            </div>
        </div>
    );
}

export default function FilePreviewModal({
    file,
    canDownload = true,
    watermarkEnabled = true,
    watermarkProps = null,
    onClose
}) {
    const [loading, setLoading] = useState(Boolean(file));
    const [error, setError] = useState(null);
    const [resolvedUrl, setResolvedUrl] = useState("");
    const [textContent, setTextContent] = useState("");
    const [docxHtml, setDocxHtml] = useState("");
    const [sheetsData, setSheetsData] = useState([]); // [{ name: "Sheet1", rows: [[]] }]
    const [activeSheetIndex, setActiveSheetIndex] = useState(0);
    const [filterQuery, setFilterQuery] = useState("");
    const [pdfDoc, setPdfDoc] = useState(null);
    const [pdfNumPages, setPdfNumPages] = useState(0);
    const [pdfScale, setPdfScale] = useState(1.15);
    const [imageScale, setImageScale] = useState(1);
    const [docxZoom, setDocxZoom] = useState(100);
    const [docxNotice, setDocxNotice] = useState("");
    const [slidesData, setSlidesData] = useState([]); // [{ slideNum, lines }]
    const [zipEntries, setZipEntries] = useState([]); // [{ name, size, dir }]
    const [textLoaded, setTextLoaded] = useState(false);
    const [wrapLines, setWrapLines] = useState(true);
    const [mediaFailed, setMediaFailed] = useState(false);

    const fileName = file?.name || "Attachment";
    const fileUrl = useMemo(() => {
        const raw = file?.url || "";
        if (!raw) return "";
        if (
            typeof window !== "undefined" &&
            (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
            /^https?:\/\/interlink\.jeenhost\.in\/uploads\//i.test(raw)
        ) {
            return raw.replace(/^https?:\/\/interlink\.jeenhost\.in\/uploads\//i, "http://localhost:5000/uploads/");
        }
        return raw;
    }, [file?.url]);
    const fileExt = useMemo(() => {
        const parts = fileName.split(".");
        return parts.length > 1 ? parts.pop().toLowerCase() : "";
    }, [fileName]);

    const fileMime = (file?.mime || "").toLowerCase();
    const isImage = useMemo(() => {
        return ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"].includes(fileExt) || fileMime.startsWith("image/") || Boolean(file?.isImage);
    }, [fileExt, fileMime, file?.isImage]);

    const isPdf = useMemo(() => {
        return fileExt === "pdf" || fileMime === "application/pdf" || Boolean(file?.isPdf);
    }, [fileExt, fileMime, file?.isPdf]);

    const isExcel = useMemo(() => {
        return ["xlsx", "xls", "csv", "tsv"].includes(fileExt);
    }, [fileExt]);

    const isDocx = useMemo(() => {
        return ["docx", "doc", "odt", "rtf"].includes(fileExt);
    }, [fileExt]);

    const isPptx = useMemo(() => {
        return fileExt === "pptx";
    }, [fileExt]);

    const isZipArchive = useMemo(() => {
        return fileExt === "zip";
    }, [fileExt]);

    const isTextOrCode = useMemo(() => {
        return ["xml", "json", "txt", "log", "sql", "html", "htm", "css", "js", "jsx", "ts", "tsx", "md", "py", "sh", "yml", "yaml", "ini", "env", "conf"].includes(fileExt);
    }, [fileExt]);

    const isAudio = useMemo(() => {
        if (fileMime.startsWith("audio/")) return true;
        if (["mp3", "wav", "ogg", "m4a", "aac"].includes(fileExt) && !fileMime.startsWith("video/")) return true;
        if (fileExt === "webm" && fileName.toLowerCase().includes("voice-note")) return true;
        return false;
    }, [fileExt, fileMime, fileName]);

    const isVideo = useMemo(() => {
        if (isAudio) return false;
        return fileMime.startsWith("video/") || ["mp4", "webm", "mov"].includes(fileExt);
    }, [fileExt, fileMime, isAudio]);

    useEffect(() => {
        if (!file || !onClose) return;
        const handleEsc = (e) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", handleEsc);
        return () => window.removeEventListener("keydown", handleEsc);
    }, [file, onClose]);

    // Format raw XML with basic indentation
    const formatXml = (xmlStr) => {
        try {
            let formatted = "";
            let pad = 0;
            const reg = /(>)(<)(\/*)/g;
            const xml = xmlStr.replace(reg, "$1\r\n$2$3");
            xml.split("\r\n").forEach((node) => {
                let indent = 0;
                if (node.match(/.+<\/\w[^>]*>$/)) {
                    indent = 0;
                } else if (node.match(/^<\/\w/)) {
                    if (pad !== 0) pad -= 1;
                } else if (node.match(/^<\w[^>]*[^/]>.*$/)) {
                    indent = 1;
                } else {
                    indent = 0;
                }
                formatted += "  ".repeat(pad) + node + "\r\n";
                pad += indent;
            });
            return formatted.trim();
        } catch {
            return xmlStr;
        }
    };

    // Load and parse file content securely (via permission-checked attachment endpoint when messageId exists)
    useEffect(() => {
        if (!file) return;
        let isMounted = true;
        let createdBlobUrl = null;
        let loadedPdfDoc = null;

        const loadAndParse = async () => {
            setLoading(true);
            setError(null);
            setResolvedUrl("");
            setTextContent("");
            setTextLoaded(false);
            setDocxHtml("");
            setDocxNotice("");
            setSheetsData([]);
            setSlidesData([]);
            setZipEntries([]);
            setActiveSheetIndex(0);
            setFilterQuery("");
            setPdfDoc(null);
            setPdfNumPages(0);
            setImageScale(1);
            setMediaFailed(false);

            try {
                let targetUrl = fileUrl;
                if (file.messageId) {
                    createdBlobUrl = await fetchProtectedAttachmentBlobUrl(file.messageId, "preview");
                    targetUrl = createdBlobUrl;
                    if (isMounted) setResolvedUrl(createdBlobUrl);
                }

                if (!targetUrl) {
                    if (isMounted) setLoading(false);
                    return;
                }

                // Images, Audio, Video render directly from resolved blob/URL; unknown binaries show fallback card
                if (isImage || isVideo || isAudio || (!isPdf && !isExcel && !isDocx && !isPptx && !isZipArchive && !isTextOrCode)) {
                    if (isMounted) setLoading(false);
                    return;
                }

                const response = await fetch(targetUrl);
                if (!response.ok) throw new Error(`HTTP ${response.status}: Failed to fetch file`);

                if (isPdf) {
                    const arrayBuffer = await response.arrayBuffer();
                    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
                    loadedPdfDoc = await loadingTask.promise;
                    if (isMounted) {
                        setPdfDoc(loadedPdfDoc);
                        setPdfNumPages(loadedPdfDoc.numPages || 0);
                        setLoading(false);
                    }
                } else if (isExcel) {
                    const arrayBuffer = await response.arrayBuffer();
                    const workbook = XLSX.read(arrayBuffer, { type: "array" });
                    const parsedSheets = workbook.SheetNames.map(sheetName => {
                        const worksheet = workbook.Sheets[sheetName];
                        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });
                        return { name: sheetName, rows };
                    });
                    if (isMounted) {
                        setSheetsData(parsedSheets);
                        setLoading(false);
                    }
                } else if (isDocx) {
                    const arrayBuffer = await response.arrayBuffer();
                    let safeHtml = "";
                    let noticeMsg = "";

                    if (fileExt === "docx") {
                        const result = await mammoth.convertToHtml(
                            { arrayBuffer },
                            {
                                styleMap: [
                                    "p[style-name='Title'] => h1.docx-doc-title:fresh",
                                    "p[style-name='Subtitle'] => p.docx-doc-subtitle:fresh",
                                    "p[style-name='Heading 1'] => h1:fresh",
                                    "p[style-name='Heading 2'] => h2:fresh",
                                    "p[style-name='Heading 3'] => h3:fresh"
                                ]
                            }
                        );
                        safeHtml = DOMPurify.sanitize(result.value || "", {
                            ADD_ATTR: ["target"],
                            ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|data:image\/):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i
                        });
                    } else if (fileExt === "odt") {
                        const zip = await JSZip.loadAsync(arrayBuffer);
                        const contentXml = await zip.file("content.xml")?.async("text");
                        if (contentXml) {
                            const xmlDoc = new DOMParser().parseFromString(contentXml, "application/xml");
                            const bodyNodes = xmlDoc.querySelectorAll("p, h");
                            const parts = [];
                            bodyNodes.forEach((node) => {
                                const txt = (node.textContent || "").trim();
                                if (!txt) return;
                                const isHeading = node.localName === "h";
                                parts.push(isHeading ? `<h2>${escapeHtmlText(txt)}</h2>` : `<p>${escapeHtmlText(txt)}</p>`);
                            });
                            safeHtml = DOMPurify.sanitize(parts.join("\n"));
                        }
                        noticeMsg = "OpenDocument (.odt) text preview";
                    } else if (fileExt === "rtf") {
                        const rawText = new TextDecoder("utf-8", { fatal: false }).decode(arrayBuffer);
                        const plain = extractTextFromRtf(rawText);
                        safeHtml = DOMPurify.sanitize(
                            plain.split(/\r?\n+/).filter(Boolean).map(p => `<p>${escapeHtmlText(p)}</p>`).join("\n")
                        );
                        noticeMsg = "Rich Text (.rtf) document preview";
                    } else {
                        const paragraphs = extractReadableTextFromLegacyDoc(arrayBuffer);
                        safeHtml = DOMPurify.sanitize(
                            paragraphs.map(p => `<p>${escapeHtmlText(p)}</p>`).join("\n")
                        );
                        noticeMsg = "Legacy .doc text-extracted view (save as .docx or .pdf for tables & layout)";
                    }

                    if (isMounted) {
                        setDocxHtml(safeHtml);
                        setDocxNotice(noticeMsg);
                        setLoading(false);
                    }
                } else if (isPptx) {
                    const arrayBuffer = await response.arrayBuffer();
                    const zip = await JSZip.loadAsync(arrayBuffer);
                    const slidePaths = Object.keys(zip.files)
                        .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
                        .sort((a, b) => {
                            const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
                            const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
                            return na - nb;
                        });
                    const parsedSlides = [];
                    for (const sp of slidePaths) {
                        const xmlText = await zip.file(sp).async("text");
                        const doc = new DOMParser().parseFromString(xmlText, "application/xml");
                        const pNodes = doc.getElementsByTagNameNS("*", "p");
                        const lines = [];
                        for (let i = 0; i < pNodes.length; i++) {
                            const tNodes = pNodes[i].getElementsByTagNameNS("*", "t");
                            let lineText = "";
                            for (let j = 0; j < tNodes.length; j++) {
                                lineText += tNodes[j].textContent || "";
                            }
                            if (lineText.trim()) lines.push(lineText.trim());
                        }
                        const slideNum = parseInt(sp.match(/slide(\d+)\.xml/i)?.[1] || String(parsedSlides.length + 1), 10);
                        parsedSlides.push({ slideNum, lines });
                    }
                    if (isMounted) {
                        setSlidesData(parsedSlides);
                        setLoading(false);
                    }
                } else if (isZipArchive) {
                    const arrayBuffer = await response.arrayBuffer();
                    const zip = await JSZip.loadAsync(arrayBuffer);
                    const entries = Object.values(zip.files)
                        .map((entry) => ({
                            name: entry.name,
                            dir: Boolean(entry.dir),
                            size: entry._data?.uncompressedSize ?? null
                        }))
                        .sort((a, b) => a.name.localeCompare(b.name));
                    if (isMounted) {
                        setZipEntries(entries);
                        setLoading(false);
                    }
                } else if (isTextOrCode) {
                    const text = await response.text();
                    let formattedText = text;
                    if (fileExt === "json") {
                        try {
                            formattedText = JSON.stringify(JSON.parse(text), null, 2);
                        } catch {
                            // keep raw text if invalid JSON
                        }
                    } else if (fileExt === "xml") {
                        formattedText = formatXml(text);
                    }
                    if (isMounted) {
                        setTextContent(formattedText);
                        setTextLoaded(true);
                        setLoading(false);
                    }
                }
            } catch (err) {
                console.error("In-app file viewer error:", err);
                if (isMounted) {
                    setError(err?.response?.data?.message || err.message || "Failed to parse document content for preview.");
                    setLoading(false);
                }
            }
        };

        loadAndParse();

        return () => {
            isMounted = false;
            if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
            if (loadedPdfDoc) {
                try { loadedPdfDoc.destroy(); } catch (_) {}
            }
        };
    }, [file, fileUrl, fileExt, isImage, isPdf, isExcel, isDocx, isPptx, isZipArchive, isTextOrCode, isVideo, isAudio]);

    // Keyboard shortcut to close (ESC) + disable Ctrl+P/Ctrl+S/Ctrl+C when downloads restricted
    useEffect(() => {
        if (!file) return;
        const handleKeyDown = (e) => {
            if (e.key === "Escape") onClose();
            if (!canDownload && (e.ctrlKey || e.metaKey) && ["p", "s", "c"].includes(e.key.toLowerCase())) {
                e.preventDefault();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [file, onClose, canDownload]);

    // Filtered rows for Excel spreadsheet view
    const currentSheet = sheetsData[activeSheetIndex] || null;
    const filteredRows = useMemo(() => {
        if (!currentSheet || !currentSheet.rows) return [];
        if (!filterQuery.trim()) return currentSheet.rows;
        const q = filterQuery.toLowerCase();
        return currentSheet.rows.filter(row =>
            row.some(cell => String(cell).toLowerCase().includes(q))
        );
    }, [currentSheet, filterQuery]);

    const excelMaxCols = useMemo(() => {
        return filteredRows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
    }, [filteredRows]);

    // Indexed text lines preserving original line numbers across search filters
    const textLines = useMemo(() => {
        if (!textContent) return [];
        return textContent.split("\n").map((text, idx) => ({ lineNum: idx + 1, text }));
    }, [textContent]);

    if (!file) return null;

    const effectiveUrl = resolvedUrl || fileUrl;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-2 sm:p-4 animate-in fade-in duration-150">
            <div
                className="bg-white rounded-2xl shadow-2xl flex flex-col w-full max-w-5xl h-[90vh] max-h-[850px] overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-4 py-3 sm:px-6 sm:py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2878C7] flex items-center justify-center text-lg shrink-0 border border-blue-100">
                            {isImage ? (
                                <i className="fa-solid fa-file-image text-blue-600"></i>
                            ) : isPdf ? (
                                <i className="fa-solid fa-file-pdf text-rose-500"></i>
                            ) : isExcel ? (
                                <i className="fa-solid fa-file-excel text-emerald-600"></i>
                            ) : isDocx ? (
                                <i className="fa-solid fa-file-word text-blue-600"></i>
                            ) : isPptx ? (
                                <i className="fa-solid fa-file-powerpoint text-orange-500"></i>
                            ) : isZipArchive ? (
                                <i className="fa-solid fa-file-zipper text-amber-600"></i>
                            ) : isTextOrCode ? (
                                <i className="fa-solid fa-file-code text-amber-600"></i>
                            ) : isVideo ? (
                                <i className="fa-solid fa-file-video text-purple-600"></i>
                            ) : isAudio ? (
                                <i className="fa-solid fa-file-audio text-purple-600"></i>
                            ) : (
                                <i className="fa-solid fa-file-lines text-slate-500"></i>
                            )}
                        </div>
                        <div className="min-w-0">
                            <h4 className="font-bold text-slate-900 text-sm truncate max-w-md sm:max-w-xl">
                                {fileName}
                            </h4>
                            <div className="flex items-center gap-2 text-[11px] text-slate-400">
                                <span className="uppercase font-semibold tracking-wider text-slate-500">
                                    {fileExt || "FILE"}
                                </span>
                                {file.size && (
                                    <>
                                        <span>•</span>
                                        <span>{(file.size / 1024).toFixed(1)} KB</span>
                                    </>
                                )}
                                <span className="hidden sm:inline">• In-App Secure Viewer</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {canDownload ? (
                            <a
                                href={effectiveUrl}
                                download={fileName}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#2878C7] hover:bg-[#1e63a8] text-white shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                                title="Download original file"
                            >
                                <i className="fa-solid fa-download"></i>
                                <span className="hidden sm:inline">Download</span>
                            </a>
                        ) : (
                            <span
                                className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200 flex items-center gap-1.5"
                                title="Download restricted by corporate governance policy"
                            >
                                <i className="fa-solid fa-lock text-[10px] text-amber-600"></i>
                                <span className="hidden sm:inline">Controlled Preview (Downloads Restricted)</span>
                                <span className="sm:hidden">Restricted</span>
                            </span>
                        )}
                        <button
                            onClick={onClose}
                            className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                            title="Close viewer (Esc)"
                        >
                            <i className="fa-solid fa-xmark text-lg"></i>
                        </button>
                    </div>
                </div>

                {/* Image Zoom Toolbar */}
                {isImage && !loading && !error && (
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0">
                        <span className="font-semibold text-slate-600">Image In-App Viewer</span>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setImageScale(s => Math.max(0.5, Number((s - 0.25).toFixed(2))))}
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer font-bold"
                                title="Zoom out"
                            >
                                -
                            </button>
                            <span className="px-2 font-mono text-[11px] font-bold text-slate-700 min-w-[46px] text-center">
                                {Math.round(imageScale * 100)}%
                            </span>
                            <button
                                type="button"
                                onClick={() => setImageScale(s => Math.min(2.5, Number((s + 0.25).toFixed(2))))}
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer font-bold"
                                title="Zoom in"
                            >
                                +
                            </button>
                            {imageScale !== 1 && (
                                <button
                                    type="button"
                                    onClick={() => setImageScale(1)}
                                    className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[#0056cf] hover:bg-blue-50 cursor-pointer font-semibold"
                                >
                                    Fit
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* Word Document Zoom Toolbar */}
                {isDocx && !loading && !error && (
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0 flex-wrap">
                        <div className="flex items-center gap-2 text-slate-600 font-semibold">
                            <span>Word Document Reader</span>
                            {docxNotice && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                    {docxNotice}
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setDocxZoom(z => Math.max(80, z - 10))}
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer font-bold"
                                title="Smaller text"
                            >
                                A-
                            </button>
                            <span className="px-2 font-mono text-[11px] font-bold text-slate-700 min-w-[44px] text-center">
                                {docxZoom}%
                            </span>
                            <button
                                type="button"
                                onClick={() => setDocxZoom(z => Math.min(140, z + 10))}
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer font-bold"
                                title="Larger text"
                            >
                                A+
                            </button>
                        </div>
                    </div>
                )}

                {/* PowerPoint / ZIP Search Toolbar */}
                {(isPptx || isZipArchive) && !loading && !error && (
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0">
                        <span className="font-semibold text-slate-600">
                            {isPptx
                                ? `${slidesData.length} ${slidesData.length === 1 ? "Slide" : "Slides"} • Presentation Viewer`
                                : `${zipEntries.filter(e => !e.dir).length} Files in Archive`}
                        </span>
                        <div className="relative w-48 sm:w-64">
                            <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                value={filterQuery}
                                onChange={(e) => setFilterQuery(e.target.value)}
                                placeholder={isPptx ? "Search slides..." : "Filter archive files..."}
                                className="w-full pl-7 pr-2.5 py-1 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                            />
                        </div>
                    </div>
                )}

                {/* PDF Zoom / Page Controls Toolbar */}
                {isPdf && pdfNumPages > 0 && (
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0">
                        <span className="font-semibold text-slate-600">
                            {pdfNumPages} {pdfNumPages === 1 ? "Page" : "Pages"} &bull; Protected Canvas View
                        </span>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setPdfScale(s => Math.max(0.65, Number((s - 0.15).toFixed(2))))}
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer font-bold"
                                title="Zoom out"
                            >
                                -
                            </button>
                            <span className="px-2 font-mono text-[11px] font-bold text-slate-700 min-w-[46px] text-center">
                                {Math.round(pdfScale * 100)}%
                            </span>
                            <button
                                type="button"
                                onClick={() => setPdfScale(s => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
                                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer font-bold"
                                title="Zoom in"
                            >
                                +
                            </button>
                        </div>
                    </div>
                )}

                {/* Sub-Header Toolbar for Searchable / Tabbed Content */}
                {isExcel && sheetsData.length > 0 && (
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0 flex-wrap">
                        {/* Sheet Selection Tabs */}
                        <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 scrollbar-none">
                            {sheetsData.map((s, idx) => (
                                <button
                                    key={idx}
                                    onClick={() => { setActiveSheetIndex(idx); setFilterQuery(""); }}
                                    className={`px-3 py-1 rounded-lg font-bold text-xs transition-all shrink-0 cursor-pointer ${
                                        activeSheetIndex === idx
                                            ? "bg-[#17365D] text-white shadow-xs"
                                            : "bg-white text-slate-600 hover:bg-slate-200 border border-slate-200"
                                    }`}
                                >
                                    <i className="fa-solid fa-table-cells text-[10px] mr-1 opacity-70"></i>
                                    {s.name}
                                </button>
                            ))}
                        </div>

                        {/* Search in Sheet */}
                        <div className="relative w-48 sm:w-60 ml-auto">
                            <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                value={filterQuery}
                                onChange={(e) => setFilterQuery(e.target.value)}
                                placeholder="Search cells..."
                                className="w-full pl-7 pr-2.5 py-1 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                            />
                        </div>
                    </div>
                )}

                {isTextOrCode && textLoaded && !loading && !error && (
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs shrink-0 flex-wrap">
                        <div className="text-slate-500 font-semibold flex items-center gap-2">
                            <span>{textLines.length} lines</span>
                            <span>•</span>
                            <span>{textContent.length} chars</span>
                            <span>•</span>
                            <span>UTF-8</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setWrapLines(w => !w)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                    wrapLines
                                        ? "bg-blue-50 text-[#0056cf] border-blue-200"
                                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                }`}
                            >
                                {wrapLines ? "Wrap: On" : "Wrap: Off"}
                            </button>
                            <div className="relative w-44 sm:w-60">
                                <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                                <input
                                    type="text"
                                    value={filterQuery}
                                    onChange={(e) => setFilterQuery(e.target.value)}
                                    placeholder="Filter lines..."
                                    className="w-full pl-7 pr-2.5 py-1 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-[#2878C7]"
                                />
                            </div>
                        </div>
                    </div>
                )}

                {/* Main Content Viewport with Persistent Anti-Leak Watermark Overlay */}
                <div
                    className={`relative flex-1 overflow-hidden bg-slate-100/70 flex flex-col ${
                        !canDownload ? "select-none" : ""
                    }`}
                    onContextMenu={canDownload ? undefined : (e) => e.preventDefault()}
                    onCopy={canDownload ? undefined : (e) => e.preventDefault()}
                >
                    {watermarkEnabled && (
                        <DiagonalWatermarkOverlay
                            enabled={watermarkEnabled}
                            userName={watermarkProps?.userName}
                            userHandle={watermarkProps?.userHandle}
                            userId={watermarkProps?.userId}
                            userEmail={watermarkProps?.userEmail}
                            deviceId={watermarkProps?.deviceId}
                            companyName={watermarkProps?.companyName}
                            contextRef={fileName}
                            zIndexClass="z-20"
                        />
                    )}
                    <div className="relative flex-1 overflow-auto p-4 sm:p-6 flex flex-col">
                    {loading ? (
                        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400 m-auto">
                            <i className="fa-solid fa-spinner fa-spin text-2xl text-[#2878C7]"></i>
                            <span className="text-xs font-semibold">Parsing document for in-app preview...</span>
                        </div>
                    ) : error ? (
                        <div className="text-center p-8 bg-white rounded-2xl border border-slate-200 shadow-xs max-w-md m-auto">
                            <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl mx-auto mb-3">
                                <i className="fa-solid fa-triangle-exclamation"></i>
                            </div>
                            <h5 className="font-bold text-slate-900 text-sm mb-1">In-App Preview Unavailable</h5>
                            <p className="text-xs text-slate-500 mb-4">{error}</p>
                            {canDownload && (
                                <a
                                    href={effectiveUrl}
                                    download={fileName}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2878C7] text-white text-xs font-semibold hover:bg-[#1e63a8] transition-colors"
                                >
                                    <i className="fa-solid fa-download"></i> Download Original File
                                </a>
                            )}
                        </div>
                    ) : isImage ? (
                        <div className="m-auto flex items-center justify-center min-h-full">
                            {mediaFailed ? (
                                <div className="text-center p-6 bg-white rounded-2xl border border-slate-200 shadow-xs">
                                    <i className="fa-regular fa-image text-2xl text-slate-300 mb-2 block"></i>
                                    <p className="text-xs font-semibold text-slate-600">Unable to display image preview.</p>
                                </div>
                            ) : (
                                <img
                                    src={effectiveUrl}
                                    alt={fileName}
                                    draggable={canDownload}
                                    onError={() => setMediaFailed(true)}
                                    style={{
                                        transform: imageScale !== 1 ? `scale(${imageScale})` : undefined,
                                        transformOrigin: "center center"
                                    }}
                                    className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-md border border-slate-200 bg-white transition-transform duration-150"
                                />
                            )}
                        </div>
                    ) : isPdf ? (
                        <div className="w-full space-y-4 pb-4">
                            {pdfDoc && pdfNumPages > 0 ? (
                                Array.from({ length: pdfNumPages }, (_, idx) => (
                                    <PdfCanvasPage
                                        key={`${fileName}-p-${idx + 1}`}
                                        pdfDoc={pdfDoc}
                                        pageNum={idx + 1}
                                        scale={pdfScale}
                                    />
                                ))
                            ) : (
                                <p className="text-center text-xs text-slate-400 py-12">Unable to render PDF pages.</p>
                            )}
                        </div>
                    ) : isExcel ? (
                        <div className="w-full h-full overflow-auto bg-white rounded-xl border border-slate-200 shadow-xs">
                            {filteredRows.length === 0 ? (
                                <div className="p-12 text-center text-slate-400 text-xs">
                                    No data found in this sheet matching "{filterQuery}"
                                </div>
                            ) : (
                                <>
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="sticky top-0 bg-slate-100 z-10 border-b border-slate-300">
                                        <tr>
                                            <th className="w-12 px-2 py-1.5 text-center text-[10px] font-bold text-slate-400 border-r border-slate-200 bg-slate-200/50">
                                                #
                                            </th>
                                            {Array.from({ length: excelMaxCols }, (_, colIdx) => {
                                                const colLetter = getExcelColumnLabel(colIdx);
                                                return (
                                                    <th
                                                        key={colIdx}
                                                        className="px-3 py-1.5 font-bold text-slate-700 border-r border-slate-200 text-xs whitespace-nowrap"
                                                    >
                                                        {colLetter}
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-mono">
                                        {filteredRows.slice(0, MAX_PREVIEW_ROWS).map((row, rowIdx) => (
                                            <tr key={rowIdx} className="hover:bg-blue-50/50 transition-colors">
                                                <td className="px-2 py-1 text-center text-[10px] text-slate-400 font-bold bg-slate-50 border-r border-slate-200 select-none">
                                                    {rowIdx + 1}
                                                </td>
                                                {Array.from({ length: excelMaxCols }, (_, colIdx) => {
                                                    const cell = row?.[colIdx];
                                                    return (
                                                        <td
                                                            key={colIdx}
                                                            className="px-3 py-1 text-slate-800 border-r border-slate-100 whitespace-nowrap text-xs"
                                                        >
                                                            {cell !== null && cell !== undefined ? String(cell) : ""}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {filteredRows.length > MAX_PREVIEW_ROWS && (
                                    <div className="px-4 py-2 bg-amber-50 border-t border-amber-200 text-[11px] font-semibold text-amber-800">
                                        Showing first {MAX_PREVIEW_ROWS} of {filteredRows.length} rows — use search to filter specific rows.
                                    </div>
                                )}
                                </>
                            )}
                        </div>
                    ) : isDocx ? (
                        <div className="w-full max-w-3xl mx-auto pb-6">
                            <div
                                className="w-full bg-white shadow-md p-6 sm:p-12 rounded-xl border border-slate-200 docx-preview-content"
                                style={{ fontSize: `${docxZoom}%` }}
                            >
                                {docxHtml ? (
                                    <div dangerouslySetInnerHTML={{ __html: docxHtml }} />
                                ) : (
                                    <p className="text-slate-400 text-xs italic">Document contains no readable text content.</p>
                                )}
                            </div>
                        </div>
                    ) : isPptx ? (
                        <div className="w-full max-w-4xl mx-auto space-y-4 pb-6">
                            {(() => {
                                const matchingSlides = !filterQuery.trim()
                                    ? slidesData
                                    : slidesData.filter((s) =>
                                          s.lines.some((l) => l.toLowerCase().includes(filterQuery.toLowerCase()))
                                      );
                                if (matchingSlides.length === 0) {
                                    return (
                                        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-400">
                                            No slides matched "{filterQuery}".
                                        </div>
                                    );
                                }
                                return matchingSlides.map((slide) => (
                                    <div
                                        key={slide.slideNum}
                                        className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
                                    >
                                        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                                            <span className="text-[11px] font-bold text-[#17365D] uppercase tracking-wider">
                                                Slide {slide.slideNum}
                                            </span>
                                            <span className="text-[10px] text-slate-400">
                                                {slide.lines.length} {slide.lines.length === 1 ? "block" : "blocks"}
                                            </span>
                                        </div>
                                        <div className="p-6 sm:p-8 space-y-2.5 min-h-[160px]">
                                            {slide.lines.length > 0 ? (
                                                slide.lines.map((line, idx) => (
                                                    <p
                                                        key={idx}
                                                        className={
                                                            idx === 0
                                                                ? "text-base sm:text-lg font-extrabold text-slate-900 pb-1 border-b border-slate-100"
                                                                : "text-xs sm:text-sm text-slate-700 leading-relaxed"
                                                        }
                                                    >
                                                        {line}
                                                    </p>
                                                ))
                                            ) : (
                                                <p className="text-xs italic text-slate-400">Visual / empty slide (no extracted text).</p>
                                            )}
                                        </div>
                                    </div>
                                ));
                            })()}
                        </div>
                    ) : isZipArchive ? (
                        <div className="w-full max-w-4xl mx-auto bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                            {(() => {
                                const matching = !filterQuery.trim()
                                    ? zipEntries
                                    : zipEntries.filter((e) => e.name.toLowerCase().includes(filterQuery.toLowerCase()));
                                if (matching.length === 0) {
                                    return (
                                        <div className="p-10 text-center text-xs text-slate-400">
                                            No archive entries matching "{filterQuery}".
                                        </div>
                                    );
                                }
                                return (
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead className="bg-slate-100 border-b border-slate-200 text-slate-600">
                                            <tr>
                                                <th className="px-4 py-2 font-bold">Entry Path</th>
                                                <th className="px-4 py-2 font-bold w-24 text-right">Type</th>
                                                <th className="px-4 py-2 font-bold w-28 text-right">Size</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 font-mono">
                                            {matching.slice(0, MAX_PREVIEW_ROWS).map((entry, idx) => (
                                                <tr key={idx} className="hover:bg-blue-50/40">
                                                    <td className="px-4 py-1.5 text-slate-800 break-all">
                                                        <i className={`fa-solid ${entry.dir ? "fa-folder text-amber-500" : "fa-file-lines text-slate-400"} mr-2 text-[11px]`}></i>
                                                        {entry.name}
                                                    </td>
                                                    <td className="px-4 py-1.5 text-right text-slate-500">
                                                        {entry.dir ? "Folder" : "File"}
                                                    </td>
                                                    <td className="px-4 py-1.5 text-right text-slate-500">
                                                        {entry.dir || entry.size === null
                                                            ? "—"
                                                            : entry.size >= 1024
                                                            ? `${(entry.size / 1024).toFixed(1)} KB`
                                                            : `${entry.size} B`}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                );
                            })()}
                        </div>
                    ) : isTextOrCode ? (
                        <div className="w-full flex-1 overflow-auto bg-[#1E1E1E] text-slate-200 rounded-xl p-4 font-mono text-xs shadow-inner border border-slate-800">
                            {textLines.length === 0 ? (
                                <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-slate-400 gap-2">
                                    <i className="fa-regular fa-file text-2xl opacity-50"></i>
                                    <span className="text-xs font-semibold">This file is empty (0 bytes).</span>
                                </div>
                            ) : (() => {
                                const matchingLines = textLines.filter(item => !filterQuery.trim() || item.text.toLowerCase().includes(filterQuery.toLowerCase()));
                                const sliced = matchingLines.slice(0, MAX_PREVIEW_LINES);
                                if (sliced.length === 0) {
                                    return (
                                        <div className="p-8 text-center text-slate-400 text-xs">
                                            No lines match "{filterQuery}".
                                        </div>
                                    );
                                }
                                return (
                                    <>
                                        {sliced.map((item) => (
                                            <div key={item.lineNum} className="flex hover:bg-white/5 py-0.5 rounded px-1">
                                                <span className="w-12 text-right pr-4 text-slate-500 select-none shrink-0 text-[11px]">
                                                    {item.lineNum}
                                                </span>
                                                <span className={`flex-1 text-slate-100 ${wrapLines ? "whitespace-pre-wrap break-all" : "whitespace-pre"}`}>
                                                    {item.text || "\u00A0"}
                                                </span>
                                            </div>
                                        ))}
                                        {matchingLines.length > MAX_PREVIEW_LINES && (
                                            <div className="mt-3 p-2 rounded bg-amber-950/60 border border-amber-700/60 text-amber-200 text-[11px]">
                                                Showing first {MAX_PREVIEW_LINES} of {matchingLines.length} lines — use Filter lines above.
                                            </div>
                                        )}
                                    </>
                                );
                            })()}
                        </div>
                    ) : isVideo ? (
                        <div className="m-auto flex items-center justify-center max-w-full">
                            <video
                                src={effectiveUrl}
                                controls
                                controlsList={canDownload ? undefined : "nodownload"}
                                className="max-h-[70vh] max-w-full rounded-xl shadow-lg border border-slate-200 bg-black"
                            >
                                Your browser does not support the video tag.
                            </video>
                        </div>
                    ) : isAudio ? (
                        <div className="m-auto w-full max-w-md bg-white p-6 rounded-2xl border border-slate-200 shadow-md text-center space-y-4">
                            <div className="w-16 h-16 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center text-2xl mx-auto shadow-xs">
                                <i className="fa-solid fa-music"></i>
                            </div>
                            <div>
                                <h5 className="font-bold text-slate-900 text-sm">{fileName}</h5>
                                <p className="text-xs text-slate-400 mt-0.5">Audio Attachment</p>
                            </div>
                            <audio
                                src={effectiveUrl}
                                controls
                                controlsList={canDownload ? undefined : "nodownload"}
                                className="w-full"
                            >
                                Your browser does not support the audio tag.
                            </audio>
                        </div>
                    ) : (
                        <div className="m-auto text-center p-8 bg-white rounded-2xl border border-slate-200 shadow-xs max-w-md">
                            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#2878C7] flex items-center justify-center text-xl mx-auto mb-3">
                                <i className="fa-solid fa-file-lines"></i>
                            </div>
                            <h5 className="font-bold text-slate-900 text-sm mb-1">{fileName}</h5>
                            <p className="text-xs text-slate-500 mb-4">
                                {fileExt === "ppt"
                                    ? "Legacy binary .ppt presentations do not support inline browser rendering. Save as .pptx or .pdf for controlled in-app slide view."
                                    : "Binary file preview is limited. You can download the file to view on your device."}
                            </p>
                            {canDownload ? (
                                <a
                                    href={effectiveUrl}
                                    download={fileName}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2878C7] text-white text-xs font-semibold hover:bg-[#1e63a8] transition-colors"
                                >
                                    <i className="fa-solid fa-download"></i> Download File
                                </a>
                            ) : (
                                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                                    <i className="fa-solid fa-lock text-amber-600 mr-1.5"></i>
                                    Download is restricted by corporate policy.
                                </div>
                            )}
                        </div>
                    )}
                    </div>
                </div>

                {/* Honest Security Notice Bar */}
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-400 flex items-center justify-between gap-2 shrink-0">
                    <span className="flex items-center gap-1.5">
                        <i className="fa-solid fa-shield-halved text-[#2878C7]"></i>
                        <span>
                            {canDownload
                                ? "Document rendered via authenticated session with dynamic watermark."
                                : "Controlled preview active (downloads, print & clipboard disabled by policy). Web browsers cannot guarantee 100% prevention of screenshots or external cameras."}
                        </span>
                    </span>
                    <span className="font-mono hidden sm:inline">{watermarkProps?.deviceId ? `DEV:${String(watermarkProps.deviceId).slice(0, 12)}` : ""}</span>
                </div>
            </div>
        </div>
    );
}
