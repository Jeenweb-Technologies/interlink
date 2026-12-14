import { useState } from "react";
import { WIDGET_MAP, WIDGET_ACCENT_STYLES } from "./widgetRegistry";

/**
 * ProofHub-style "Manage Widgets" customization modal.
 * Supports toggling visibility, drag-and-drop or arrow reordering, width (1 vs 2 cols), and reset to defaults.
 */
function CustomizeDashboardModalInner({
    layout,
    onClose,
    onSave,
    onReset,
    saving = false
}) {
    const [draftWidgets, setDraftWidgets] = useState(() =>
        (layout?.widgets || []).map((w) => ({ ...w }))
    );
    const [dragIndex, setDragIndex] = useState(null);

    const toggleVisible = (key) => {
        setDraftWidgets((prev) =>
            prev.map((w) => (w.key === key ? { ...w, visible: !w.visible } : w))
        );
    };

    const toggleSpan = (key) => {
        setDraftWidgets((prev) =>
            prev.map((w) => (w.key === key ? { ...w, span: w.span === 2 ? 1 : 2 } : w))
        );
    };

    const moveItem = (fromIdx, toIdx) => {
        if (toIdx < 0 || toIdx >= draftWidgets.length || fromIdx === toIdx) return;
        setDraftWidgets((prev) => {
            const copy = [...prev];
            const [moved] = copy.splice(fromIdx, 1);
            copy.splice(toIdx, 0, moved);
            return copy.map((w, i) => ({ ...w, order: i }));
        });
    };

    const handleDrop = (targetIdx) => {
        if (dragIndex !== null && dragIndex !== targetIdx) {
            moveItem(dragIndex, targetIdx);
        }
        setDragIndex(null);
    };

    const enabledCount = draftWidgets.filter((w) => w.visible).length;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
            onClick={onClose}
        >
            <div
                className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                    <div>
                        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                            <i className="fa-solid fa-sliders text-[#0056cf]"></i>
                            <span>Customize Dashboard Widgets</span>
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Toggle widgets on/off, drag to reorder, or adjust column width ({enabledCount} active)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                {/* Widget List */}
                <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
                    {draftWidgets.map((w, idx) => {
                        const meta = WIDGET_MAP[w.key];
                        if (!meta) return null;
                        const accent = WIDGET_ACCENT_STYLES[meta.accent] || WIDGET_ACCENT_STYLES.blue;

                        return (
                            <div
                                key={w.key}
                                draggable
                                onDragStart={() => setDragIndex(idx)}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={() => handleDrop(idx)}
                                onDragEnd={() => setDragIndex(null)}
                                className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all ${
                                    w.visible
                                        ? "bg-white border-slate-200 shadow-2xs"
                                        : "bg-slate-50/70 border-slate-200/70 opacity-75"
                                } ${dragIndex === idx ? "ring-2 ring-blue-500/40" : ""}`}
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <span
                                        className="text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing px-1"
                                        title="Drag to reorder"
                                    >
                                        <i className="fa-solid fa-grip-vertical"></i>
                                    </span>
                                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm shrink-0 ${accent.iconBox}`}>
                                        <i className={meta.icon}></i>
                                    </span>
                                    <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-800">{meta.title}</div>
                                        <div className="text-[11px] text-slate-500 line-clamp-1">{meta.description}</div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    {/* Reorder Arrows */}
                                    <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
                                        <button
                                            type="button"
                                            disabled={idx === 0}
                                            onClick={() => moveItem(idx, idx - 1)}
                                            className="px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                            title="Move up"
                                        >
                                            <i className="fa-solid fa-arrow-up"></i>
                                        </button>
                                        <button
                                            type="button"
                                            disabled={idx === draftWidgets.length - 1}
                                            onClick={() => moveItem(idx, idx + 1)}
                                            className="px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 border-l border-slate-200 disabled:opacity-30 cursor-pointer"
                                            title="Move down"
                                        >
                                            <i className="fa-solid fa-arrow-down"></i>
                                        </button>
                                    </div>

                                    {/* Width toggle */}
                                    <button
                                        type="button"
                                        onClick={() => toggleSpan(w.key)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                            w.span === 2
                                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                                : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                        }`}
                                        title="Toggle card width"
                                    >
                                        {w.span === 2 ? "Wide (2 Cols)" : "Standard (1 Col)"}
                                    </button>

                                    {/* Visibility toggle */}
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={w.visible}
                                        onClick={() => toggleVisible(w.key)}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                                            w.visible ? "bg-[#0056cf]" : "bg-slate-300"
                                        }`}
                                    >
                                        <span
                                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                                w.visible ? "translate-x-6" : "translate-x-1"
                                            }`}
                                        />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={onReset}
                        disabled={saving}
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer disabled:opacity-50"
                    >
                        Reset to Default
                    </button>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => onSave({ ...layout, widgets: draftWidgets })}
                            className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-[#0056cf] hover:bg-blue-700 shadow-xs cursor-pointer disabled:opacity-50"
                        >
                            {saving ? "Saving..." : "Save Layout"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function CustomizeDashboardModal(props) {
    if (!props.isOpen) return null;
    return <CustomizeDashboardModalInner key={String(props.isOpen)} {...props} />;
}
