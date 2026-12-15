import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import * as pdfjsLib from "pdfjs-dist";
import DOMPurify from "dompurify";
import { io as socketIoClient } from "socket.io-client";
import toast from "react-hot-toast";
import {
    ArrowLeft,
    ChevronLeft,
    ChevronRight,
    ZoomIn,
    ZoomOut,
    Download,
    Printer,
    Lock,
    ShieldAlert,
    Info,
    X,
    KeyRound,
    Loader2
} from "lucide-react";
import {
    createViewerSession,
    fetchViewerPage,
    heartbeatViewerSession,
    closeViewerSession,
    sendViewerTelemetry,
    fetchDocumentStreamBlob,
    requestDocumentMfa,
    verifyDocumentMfa
} from "../../api/documentApi";
import DynamicWatermarkOverlay from "../../components/documents/DynamicWatermarkOverlay";
import DocumentCommentsPanel from "../../components/documents/DocumentCommentsPanel";
import {
    ClassificationBadge,
    PriorityBadge,
    DocLoadingSkeleton,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";
import { formatBytes } from "../../components/documents/docTokens";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

const getSocketBaseUrl = () => {
    if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "");
    if (typeof window !== "undefined") {
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:5000";
        }
        if (window.location.origin && window.location.origin !== "null") {
            return window.location.origin;
        }
    }
    return "https://myinterlink.in";
};

export default function SecureViewerPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const sessionRef = useRef({ sessionId: null, viewerToken: null });
    const pdfPageCacheRef = useRef(new Map());
    const pdfRenderTaskRef = useRef(null);

    const [loading, setLoading] = useState(true);
    const [pageLoading, setPageLoading] = useState(false);
    const [error, setError] = useState("");
    const [deniedState, setDeniedState] = useState(null);

    const [sessionData, setSessionData] = useState(null);
    const [pageNum, setPageNum] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [zoom, setZoom] = useState(1.1);
    const [selectedSheet, setSelectedSheet] = useState("");
    const [showDrawer, setShowDrawer] = useState(false);
    const [tamperBlur, setTamperBlur] = useState(false);

    // Rendered page content states
    const [imageBlobUrl, setImageBlobUrl] = useState("");
    const [htmlPage, setHtmlPage] = useState("");
    const [sheetData, setSheetData] = useState(null);
    const [textPage, setTextPage] = useState("");

    // MFA Challenge
    const [otpSent, setOtpSent] = useState(false);
    const [otpCode, setOtpCode] = useState("");

    const logTelemetry = useCallback((eventType, detail = {}) => {
        const { sessionId, viewerToken } = sessionRef.current;
        if (!sessionId || !viewerToken) return;
        sendViewerTelemetry(sessionId, viewerToken, eventType, detail).catch(() => {});
    }, []);

    const initSession = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setDeniedState(null);
            const res = await createViewerSession(id);
            const data = res.data;
            pdfPageCacheRef.current.clear();
            sessionRef.current = { sessionId: data.sessionId, viewerToken: data.viewerToken };
            setSessionData(data);
            setTotalPages(Math.max(1, Number(data.manifest?.pageCount || 1)));
            setPageNum(1);
            if (data.manifest?.sheets?.length) {
                setSelectedSheet(data.manifest.sheets[0]);
            }
        } catch (err) {
            if (err.response?.status === 403) {
                const d = err.response?.data || {};
                setDeniedState({
                    code: d.code || "PERMISSION_DENIED",
                    message: d.message || "Access denied."
                });
            } else {
                setError(err.response?.data?.message || "Unable to open secure viewer.");
            }
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        const t = setTimeout(() => {
            initSession();
        }, 0);
        return () => {
            clearTimeout(t);
            const sid = sessionRef.current.sessionId;
            if (sid) closeViewerSession(sid).catch(() => {});
        };
    }, [initSession]);

    // Render current page from tokenized viewer endpoint
    useEffect(() => {
        if (!sessionData) return;
        const { sessionId, viewerToken } = sessionData;
        const mode = sessionData.manifest?.mode;
        if (!sessionId || !viewerToken || mode === "unsupported") return;

        let active = true;
        let revokableUrl = "";

        const loadPage = async () => {
            try {
                setPageLoading(true);
                const isJson = mode === "html" || mode === "sheet" || mode === "text";
                const cacheKey = `${sessionId}:${pageNum}`;
                let rawPdfBytes = mode === "pdf" ? pdfPageCacheRef.current.get(cacheKey) : null;

                let res = null;
                if (!rawPdfBytes) {
                    res = await fetchViewerPage(sessionId, pageNum, viewerToken, {
                        sheet: selectedSheet,
                        responseType: isJson ? "json" : "arraybuffer"
                    });
                    if (!active) return;
                    if (mode === "pdf") {
                        rawPdfBytes = new Uint8Array(res.data);
                        pdfPageCacheRef.current.set(cacheKey, rawPdfBytes);
                    }
                }

                if (mode === "pdf") {
                    const pdfTask = pdfjsLib.getDocument({ data: rawPdfBytes.slice(0) });
                    const pdfDoc = await pdfTask.promise;
                    if (!active) return;
                    const page = await pdfDoc.getPage(1);
                    if (!active) return;
                    const viewport = page.getViewport({ scale: zoom * 1.35 });
                    const canvas = canvasRef.current;
                    if (canvas) {
                        if (pdfRenderTaskRef.current) {
                            try {
                                pdfRenderTaskRef.current.cancel();
                            } catch {
                                // ignore cancel error
                            }
                        }
                        const ctx = canvas.getContext("2d");
                        canvas.width = viewport.width;
                        canvas.height = viewport.height;
                        const renderTask = page.render({ canvasContext: ctx, viewport });
                        pdfRenderTaskRef.current = renderTask;
                        await renderTask.promise;
                    }
                } else if (mode === "image") {
                    const ctype = res.headers["content-type"] || "image/png";
                    const blob = new Blob([res.data], { type: ctype });
                    revokableUrl = URL.createObjectURL(blob);
                    setImageBlobUrl(revokableUrl);
                } else if (mode === "html") {
                    setHtmlPage(DOMPurify.sanitize(res.data?.html || ""));
                    if (res.data?.totalPages) setTotalPages(res.data.totalPages);
                } else if (mode === "sheet") {
                    setSheetData(res.data);
                    if (res.data?.totalPages) setTotalPages(res.data.totalPages);
                } else if (mode === "text") {
                    setTextPage(res.data?.text || "");
                    if (res.data?.totalPages) setTotalPages(res.data.totalPages);
                }
            } catch (err) {
                if (!active || err?.name === "RenderingCancelledException") return;
                if (err.response?.status === 401 || err.response?.status === 403) {
                    setSessionData(null);
                    setDeniedState({
                        code: "SESSION_REVOKED",
                        message: "Your secure viewing session expired or permission was revoked."
                    });
                } else {
                    toast.error("Failed to load page.");
                }
            } finally {
                if (active) setPageLoading(false);
            }
        };

        loadPage();

        return () => {
            active = false;
            if (revokableUrl) URL.revokeObjectURL(revokableUrl);
        };
    }, [sessionData, pageNum, zoom, selectedSheet]);

    // Heartbeat & real-time revocation socket
    useEffect(() => {
        if (!sessionData?.sessionId) return;
        const interval = setInterval(() => {
            heartbeatViewerSession(sessionData.sessionId, sessionData.viewerToken).catch(() => {
                setSessionData(null);
                setDeniedState({ code: "SESSION_REVOKED", message: "Viewer session invalidated." });
            });
        }, 30000);

        const token = localStorage.getItem("token");
        const sock = token
            ? socketIoClient(getSocketBaseUrl(), {
                  path: import.meta.env.VITE_SOCKET_PATH || "/api/socket.io",
                  auth: { token },
                  withCredentials: true,
                  transports: ["polling", "websocket"]
              })
            : null;
        if (sock) {
            sock.on("doc_access_revoked", (payload) => {
                if (Number(payload.documentId) === Number(id)) {
                    setSessionData(null);
                    setDeniedState({ code: "SESSION_REVOKED", message: "Access to this document was immediately revoked." });
                    toast.error("Access revoked.");
                }
            });
        }

        return () => {
            clearInterval(interval);
            sock?.disconnect();
        };
    }, [sessionData?.sessionId, sessionData?.viewerToken, id]);

    // Anti-exfiltration keyboard & visibility guards
    useEffect(() => {
        if (!sessionData) return;
        const caps = sessionData.capabilities || {};

        const onKeyDown = (e) => {
            const ctrl = e.ctrlKey || e.metaKey;
            const key = String(e.key || "").toLowerCase();
            if (ctrl && key === "p" && !caps.print) {
                e.preventDefault();
                logTelemetry("print_attempt");
                toast.error("Printing is disabled by document security policy.");
            } else if (ctrl && key === "s" && !caps.download) {
                e.preventDefault();
                logTelemetry("copy_attempt", { shortcut: "save" });
                toast.error("Saving original file is disabled.");
            } else if (ctrl && key === "c" && !caps.copyText) {
                e.preventDefault();
                logTelemetry("copy_attempt");
                toast.error("Copying text is disabled.");
            } else if (e.key === "F12" || (ctrl && e.shiftKey && ["i", "j", "c"].includes(key))) {
                logTelemetry("devtools_shortcut");
            }
        };

        const onVisibility = () => {
            if (document.hidden) {
                logTelemetry("visibility_blur");
            }
        };

        window.addEventListener("keydown", onKeyDown);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [sessionData, logTelemetry]);

    const handleDownload = async () => {
        if (!sessionData?.capabilities?.download) {
            toast.error("Download is disabled for your permission/classification level.");
            return;
        }
        try {
            const res = await fetchDocumentStreamBlob(id, "download");
            const url = URL.createObjectURL(res.data);
            const a = document.createElement("a");
            a.href = url;
            a.download = sessionData.document?.original_filename || sessionData.document?.title || "document";
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err) {
            toast.error(err.response?.data?.message || "Download blocked.");
        }
    };

    const handlePrint = () => {
        if (!sessionData?.capabilities?.print) {
            logTelemetry("print_attempt");
            toast.error("Printing is disabled by security policy.");
            return;
        }
        window.print();
    };

    if (deniedState?.code === "MFA_REQUIRED") {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center" data-screen-id="DOC-04">
                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 w-full max-w-md space-y-4">
                    <div className="flex items-center gap-2 text-[#17365D]">
                        <KeyRound className="w-5 h-5 text-[#2878C7]" />
                        <h2 className="text-base font-bold">MFA Verification Required</h2>
                    </div>
                    <p className="text-xs text-[#5B6573]">{deniedState.message}</p>
                    {!otpSent ? (
                        <button
                            type="button"
                            onClick={async () => {
                                const res = await requestDocumentMfa(id, "secure_view");
                                setOtpSent(true);
                                toast.success(res.data?.message || "Verification OTP sent.");
                            }}
                            className="w-full py-2 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                        >
                            Send OTP to My Email
                        </button>
                    ) : (
                        <form
                            onSubmit={async (e) => {
                                e.preventDefault();
                                try {
                                    await verifyDocumentMfa(id, otpCode);
                                    toast.success("Verified.");
                                    initSession();
                                } catch (err) {
                                    toast.error(err.response?.data?.message || "Invalid OTP.");
                                }
                            }}
                            className="space-y-3"
                        >
                            <input
                                type="text"
                                required
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value)}
                                placeholder="Enter 6-digit OTP"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                            <button type="submit" className="w-full py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Unlock Secure Viewer
                            </button>
                        </form>
                    )}
                </div>
            </div>
        );
    }

    if (deniedState) {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6">
                <DocPermissionDeniedState
                    message={deniedState.message}
                    onBack={() => navigate(deniedState.code === "ACCESS_REQUEST_REQUIRED" ? `/documents/${id}` : "/documents")}
                />
            </div>
        );
    }

    if (loading) {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6">
                <DocLoadingSkeleton count={2} />
            </div>
        );
    }

    if (error || !sessionData) {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6">
                <DocErrorState message={error || "Viewer unavailable."} onRetry={initSession} />
            </div>
        );
    }

    const { document: doc, capabilities, manifest, watermark } = sessionData;
    const disableCopy = !capabilities.copyText;

    return (
        <div
            className="min-h-full bg-[#F6F8FB] flex flex-col"
            data-screen-id="DOC-04"
            onContextMenu={(e) => {
                if (disableCopy || !capabilities.download) {
                    e.preventDefault();
                    logTelemetry("context_menu");
                }
            }}
        >
            {/* Top Toolbar */}
            <header className="bg-[#17365D] text-white px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                    <button
                        type="button"
                        onClick={() => navigate(`/documents/${id}`)}
                        className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        title="Back to Document Details"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#2878C7]">DOC-04</span>
                            <h1 className="text-sm font-bold truncate">{doc.title}</h1>
                            <ClassificationBadge level={doc.classification_key} />
                        </div>
                        <p className="text-[11px] text-slate-300 truncate">
                            {doc.doc_code} • {capabilities.renderedPreviewOnly ? "Controlled Rendered Preview" : "Authenticated Session"}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Pagination */}
                    {totalPages > 1 && (
                        <div className="flex items-center gap-1 bg-white/10 rounded-xl px-2 py-1 text-xs">
                            <button
                                type="button"
                                disabled={pageNum <= 1}
                                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                                className="p-1 disabled:opacity-40 cursor-pointer"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="px-2 font-bold">
                                Page {pageNum} / {totalPages}
                            </span>
                            <button
                                type="button"
                                disabled={pageNum >= totalPages}
                                onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
                                className="p-1 disabled:opacity-40 cursor-pointer"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                    )}

                    {/* Zoom */}
                    <div className="flex items-center gap-1 bg-white/10 rounded-xl px-2 py-1 text-xs">
                        <button type="button" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))} className="p-1 cursor-pointer">
                            <ZoomOut className="w-4 h-4" />
                        </button>
                        <span className="px-1 font-bold">{Math.round(zoom * 100)}%</span>
                        <button type="button" onClick={() => setZoom((z) => Math.min(2.0, +(z + 0.15).toFixed(2)))} className="p-1 cursor-pointer">
                            <ZoomIn className="w-4 h-4" />
                        </button>
                    </div>

                    {capabilities.print ? (
                        <button type="button" onClick={handlePrint} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer">
                            <Printer className="w-3.5 h-3.5" /> Print
                        </button>
                    ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 text-slate-300 text-[11px]" title="Print disabled by policy">
                            <Lock className="w-3 h-3" /> Print Off
                        </span>
                    )}

                    {capabilities.download ? (
                        <button type="button" onClick={handleDownload} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#2878C7] hover:bg-blue-500 text-xs font-bold cursor-pointer">
                            <Download className="w-3.5 h-3.5" /> Download
                        </button>
                    ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 text-slate-300 text-[11px]" title="Download disabled by policy">
                            <Lock className="w-3 h-3" /> Download Off
                        </span>
                    )}

                    <button
                        type="button"
                        onClick={() => setShowDrawer((v) => !v)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
                    >
                        <Info className="w-3.5 h-3.5" /> Info
                    </button>
                </div>
            </header>

            {/* Viewer Workspace */}
            <div className="flex-1 flex relative overflow-hidden">
                <div className="flex-1 overflow-auto p-4 sm:p-6 flex justify-center">
                    <div
                        className={`relative bg-white rounded-2xl border border-[#E2E8F0] shadow-lg overflow-hidden max-w-5xl w-full min-h-[540px] ${
                            disableCopy ? "select-none" : ""
                        }`}
                    >
                        {tamperBlur && (
                            <div className="absolute inset-0 z-30 bg-slate-900/90 text-white flex flex-col items-center justify-center p-6 text-center space-y-2">
                                <ShieldAlert className="w-10 h-10 text-rose-400" />
                                <h2 className="text-base font-bold">Watermark Tampering Detected</h2>
                                <p className="text-xs text-slate-300 max-w-md">
                                    Content display has been obscured and this event has been logged to security telemetry.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setTamperBlur(false)}
                                    className="px-4 py-2 rounded-xl bg-[#2878C7] text-xs font-bold cursor-pointer"
                                >
                                    Restore Protected View
                                </button>
                            </div>
                        )}

                        {pageLoading && (
                            <div className="absolute inset-0 z-10 bg-white/70 flex items-center justify-center">
                                <Loader2 className="w-6 h-6 animate-spin text-[#2878C7]" />
                            </div>
                        )}

                        {manifest?.mode === "unsupported" ? (
                            <div className="h-full min-h-[420px] flex flex-col items-center justify-center p-8 text-center space-y-2">
                                <Lock className="w-10 h-10 text-amber-600" />
                                <h3 className="text-sm font-bold text-[#17212F]">Controlled Preview Not Available</h3>
                                <p className="text-xs text-[#5B6573] max-w-md">
                                    This format ({doc.extension || doc.mime_type}) cannot be rendered safely in the viewer.
                                </p>
                            </div>
                        ) : manifest?.mode === "pdf" ? (
                            <div className="p-4 bg-slate-100 flex justify-center overflow-auto min-h-[540px]">
                                <canvas ref={canvasRef} className="shadow-md bg-white rounded" />
                            </div>
                        ) : manifest?.mode === "image" ? (
                            <div className="p-6 bg-slate-100 flex justify-center items-center min-h-[540px]">
                                {imageBlobUrl && (
                                    <img
                                        src={imageBlobUrl}
                                        alt={doc.title}
                                        draggable={false}
                                        style={{ transform: `scale(${zoom})`, transformOrigin: "center" }}
                                        className="max-h-[70vh] object-contain rounded-xl shadow"
                                    />
                                )}
                            </div>
                        ) : manifest?.mode === "html" ? (
                            <div
                                style={{ fontSize: `${Math.round(14 * zoom)}px` }}
                                className="p-8 prose max-w-none text-[#17212F]"
                                dangerouslySetInnerHTML={{ __html: htmlPage }}
                            />
                        ) : manifest?.mode === "sheet" ? (
                            <div className="p-4 space-y-3 overflow-auto">
                                {manifest.sheets?.length > 1 && (
                                    <div className="flex gap-1.5 flex-wrap">
                                        {manifest.sheets.map((sName) => (
                                            <button
                                                key={sName}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedSheet(sName);
                                                    setPageNum(1);
                                                }}
                                                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                                                    selectedSheet === sName ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                                                }`}
                                            >
                                                {sName}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                <table style={{ fontSize: `${Math.round(12 * zoom)}px` }} className="w-full border-collapse">
                                    <tbody>
                                        {(sheetData?.rows || []).map((row, rIdx) => (
                                            <tr key={rIdx} className={rIdx === 0 && pageNum === 1 ? "bg-[#F6F8FB] font-bold" : "border-t border-[#E2E8F0]"}>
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
                        ) : (
                            <pre style={{ fontSize: `${Math.round(12 * zoom)}px` }} className="p-6 font-mono text-[#17212F] whitespace-pre-wrap">
                                {textPage}
                            </pre>
                        )}

                        <DynamicWatermarkOverlay
                            watermark={watermark}
                            onTamper={(reason) => {
                                setTamperBlur(true);
                                logTelemetry("watermark_tamper", { reason });
                            }}
                        />
                    </div>
                </div>

                {/* Metadata Side Drawer */}
                {showDrawer && (
                    <aside className="w-80 bg-white border-l border-[#E2E8F0] p-4 space-y-3 overflow-y-auto shrink-0">
                        <div className="flex items-center justify-between">
                            <h2 className="text-sm font-bold text-[#17212F]">Session &amp; Document Info</h2>
                            <button type="button" onClick={() => setShowDrawer(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="space-y-2 text-xs">
                            <div className="flex items-center gap-2">
                                <ClassificationBadge level={doc.classification_key} />
                                <PriorityBadge priority={doc.priority} />
                            </div>
                            <p className="text-[#5B6573]">Owner: <strong className="text-[#17212F]">{doc.owner_name}</strong></p>
                            <p className="text-[#5B6573]">Size: <strong className="text-[#17212F]">{formatBytes(doc.size_bytes)}</strong></p>
                            <p className="text-[#5B6573]">Session expires: <strong className="text-[#17212F]">{new Date(sessionData.expiresAt).toLocaleTimeString()}</strong></p>
                            <div className="p-3 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] space-y-1">
                                <div className="font-bold text-[#17212F]">Active Controls</div>
                                <div className="text-[#5B6573]">Watermark: {watermark?.active ? "Active" : "Off"}</div>
                                <div className="text-[#5B6573]">Download: {capabilities.download ? "Allowed" : "Blocked"}</div>
                                <div className="text-[#5B6573]">Print: {capabilities.print ? "Allowed" : "Blocked"}</div>
                                <div className="text-[#5B6573]">Copy Text: {capabilities.copyText ? "Allowed" : "Blocked"}</div>
                            </div>
                        </div>
                        <div className="pt-3 border-t border-[#E2E8F0]">
                            <DocumentCommentsPanel documentId={doc.id} canComment={!!capabilities.comment} />
                        </div>
                    </aside>
                )}
            </div>
        </div>
    );
}
