export default function GoalProgressSlider({ value = 0, onChange, disabled = false, label = "Progress" }) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(value || 0))));
    const barColor = pct >= 75 ? "bg-emerald-500" : pct >= 40 ? "bg-[#2878C7]" : "bg-amber-500";

    return (
        <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#17212F]">
                <span>{label}</span>
                <span className="text-[#2878C7] font-bold">{pct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className={`h-full transition-all duration-200 ${barColor}`} style={{ width: `${pct}%` }} />
            </div>
            {onChange && (
                <input
                    type="range"
                    min="0"
                    max="100"
                    value={pct}
                    disabled={disabled}
                    onChange={(e) => onChange(Number(e.target.value))}
                    className="w-full accent-[#2878C7] cursor-pointer"
                />
            )}
        </div>
    );
}
