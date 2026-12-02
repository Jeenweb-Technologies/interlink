import React, { useState } from "react";
import { getReceiptUrl, formatMoney } from "./ExpenseBadges";

export default function ReceiptViewerModal({
    receipts = [],
    initialIndex = 0,
    lineItem = null,
    baseCurrency = "INR",
    onClose
}) {
    const [activeIdx, setActiveIdx] = useState(initialIndex);
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState(0);

    if (!receipts || receipts.length === 0) return null;
    const current = receipts[activeIdx] || receipts[0];
    const url = getReceiptUrl(current.file_path);
    const ext = (current.file_name || "").split(".").pop().toLowerCase();
    const isPdf = ext === "pdf" || (current.mime_type || "").includes("pdf");

    const dupMatches = Array.isArray(lineItem?.duplicate_details_json) ? lineItem.duplicate_details_json : [];

    return (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl h-[88vh] flex flex-col overflow-hidden">
                {/* Header Toolbar */}
                <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-400/30 text-blue-300 flex items-center justify-center shrink-0">
                            <i className="fa-solid fa-receipt"></i>
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold truncate">{current.file_name}</h3>
                            <p className="text-[11px] text-slate-400 font-mono truncate">
                                SHA-256: {current.sha256_hash?.slice(0, 16)}... &bull; {((current.file_size || 0) / 1024).toFixed(1)} KB
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {!isPdf && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                                    title="Zoom Out"
                                >
                                    <i className="fa-solid fa-magnifying-glass-minus"></i>
                                </button>
                                <span className="text-xs font-mono px-2 text-slate-300">{Math.round(zoom * 100)}%</span>
                                <button
                                    type="button"
                                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                                    title="Zoom In"
                                >
                                    <i className="fa-solid fa-magnifying-glass-plus"></i>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRotation((r) => (r + 90) % 360)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                                    title="Rotate 90°"
                                >
                                    <i className="fa-solid fa-rotate-right"></i>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setZoom(1); setRotation(0); }}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                                >
                                    Reset
                                </button>
                            </>
                        )}
                        <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            download={current.file_name}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
                        >
                            <i className="fa-solid fa-download"></i>
                            <span>Download</span>
                        </a>
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                </div>

                {/* Split Viewer Body */}
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
                    {/* Receipt Preview Canvas */}
                    <div className="lg:col-span-8 bg-slate-950/90 flex flex-col min-h-0 relative overflow-hidden">
                        <div className="flex-1 overflow-auto flex items-center justify-center p-6">
                            {isPdf ? (
                                <iframe
                                    src={url}
                                    title={current.file_name}
                                    className="w-full h-full min-h-[460px] rounded-xl bg-white"
                                />
                            ) : (
                                <img
                                    src={url}
                                    alt={current.file_name}
                                    style={{
                                        transform: `scale(${zoom}) rotate(${rotation}deg)`,
                                        transition: "transform 0.15s ease-out"
                                    }}
                                    className="max-w-full max-h-full object-contain rounded-lg shadow-2xl select-none"
                                />
                            )}
                        </div>

                        {receipts.length > 1 && (
                            <div className="px-4 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center gap-2 overflow-x-auto">
                                {receipts.map((rec, idx) => (
                                    <button
                                        key={rec.id || idx}
                                        type="button"
                                        onClick={() => { setActiveIdx(idx); setZoom(1); setRotation(0); }}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                                            idx === activeIdx
                                                ? "bg-blue-600 text-white"
                                                : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                                        }`}
                                    >
                                        Receipt #{idx + 1}: {rec.file_name}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Right Context Panel: Line Item Metadata & Duplicate Detection */}
                    <div className="lg:col-span-4 bg-slate-50 border-l border-slate-200 p-5 overflow-y-auto space-y-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                            Receipt Verification Details
                        </h4>

                        {lineItem ? (
                            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-500">Expense Date</span>
                                    <span className="font-bold text-slate-800">{String(lineItem.expense_date).slice(0, 10)}</span>
                                </div>
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-500">Category</span>
                                    <span className="font-bold text-slate-800">{lineItem.category_name || "—"}</span>
                                </div>
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-500">Merchant</span>
                                    <span className="font-bold text-slate-800">{lineItem.merchant_name || "—"}</span>
                                </div>
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-500">Claimed Amount</span>
                                    <span className="font-extrabold text-blue-700">{formatMoney(lineItem.amount, lineItem.currency)}</span>
                                </div>
                                <div className="flex justify-between gap-2">
                                    <span className="text-slate-500">Base Amount</span>
                                    <span className="font-bold text-slate-800">{formatMoney(lineItem.base_amount, baseCurrency)}</span>
                                </div>
                                {lineItem.project_name && (
                                    <div className="flex justify-between gap-2">
                                        <span className="text-slate-500">Project</span>
                                        <span className="font-semibold text-slate-700">{lineItem.project_name}</span>
                                    </div>
                                )}
                                <div className="pt-2 border-t border-slate-100">
                                    <span className="text-slate-500 block mb-1">Description</span>
                                    <p className="text-slate-700 leading-relaxed">{lineItem.description}</p>
                                </div>
                            </div>
                        ) : (
                            <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-600">
                                Uploaded by <span className="font-bold">{current.uploader_name || "Employee"}</span> on{" "}
                                {current.created_at ? new Date(current.created_at).toLocaleString() : "—"}
                            </div>
                        )}

                        {lineItem?.policy_warning && (
                            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                                <div className="font-bold flex items-center gap-1.5">
                                    <i className="fa-solid fa-triangle-exclamation text-amber-600"></i>
                                    <span>Policy Limit Warning</span>
                                </div>
                                <p>{lineItem.policy_warning}</p>
                            </div>
                        )}

                        {lineItem?.duplicate_flag && lineItem.duplicate_flag !== "NONE" && (
                            <div className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                                lineItem.duplicate_flag === "OVERRIDDEN"
                                    ? "bg-slate-100 border-slate-300 text-slate-700"
                                    : "bg-rose-50 border-rose-200 text-rose-900"
                            }`}>
                                <div className="font-bold flex items-center gap-1.5">
                                    <i className="fa-solid fa-clone"></i>
                                    <span>Duplicate Flag: {lineItem.duplicate_flag.replace(/_/g, " ")}</span>
                                </div>
                                {dupMatches.length > 0 && (
                                    <div className="space-y-1.5">
                                        <p className="text-[11px] font-semibold">Matching Claim(s):</p>
                                        {dupMatches.map((m, idx) => (
                                            <div key={idx} className="p-2 rounded-lg bg-white/80 border border-rose-200/80 text-[11px]">
                                                <div className="font-bold">{m.claim_code || `Claim #${m.claim_id}`}</div>
                                                <div className="text-slate-600">
                                                    {m.claim_title || m.file_name} ({m.claim_status})
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
