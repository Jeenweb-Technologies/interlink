import { X } from "lucide-react";

export default function MetricDefinitionsModal({ open, onClose, definitions = [], freshness }) {
    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
                <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F6F8FB]">
                    <div>
                        <h2 className="text-base font-bold text-[#17212F]">Metric Formulas &amp; Data Freshness</h2>
                        {freshness && (
                            <p className="text-xs text-[#5B6573] mt-0.5">
                                Mode: <span className="font-semibold">{freshness.mode}</span> • Data As Of:{" "}
                                <span className="font-semibold">{new Date(freshness.data_as_of).toLocaleString()}</span>
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-[#5B6573] hover:bg-slate-200/70 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-3">
                    {freshness?.note && (
                        <div className="p-3 rounded-xl border border-[var(--org-rail-accent-border)] bg-[var(--org-rail-accent-soft)] text-xs org-accent-text">
                            {freshness.note}
                        </div>
                    )}

                    {definitions.length === 0 ? (
                        <p className="text-xs text-[#5B6573]">No metric definitions available for this view.</p>
                    ) : (
                        definitions.map((m) => (
                            <div key={m.key} className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-[#17212F]">{m.label}</span>
                                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-slate-200 text-[#17212F]">
                                        {m.domain} • {m.unit}
                                    </span>
                                </div>
                                <div className="text-xs font-mono bg-white border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 org-accent-text">
                                    {m.formula}
                                </div>
                                <div className="text-[11px] text-[#5B6573]">
                                    <span className="font-semibold text-[#17212F]">Includes:</span> {m.inclusions}
                                </div>
                                <div className="text-[11px] text-[#5B6573]">
                                    <span className="font-semibold text-[#17212F]">Excludes:</span> {m.exclusions}
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}
