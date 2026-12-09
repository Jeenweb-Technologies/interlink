export default function RatingScaleInput({ value = 0, onChange, disabled = false, scale = [] }) {
    const defaultScale = [
        { score: 1, label: "Needs Improvement" },
        { score: 2, label: "Developing" },
        { score: 3, label: "Meets Expectations" },
        { score: 4, label: "Exceeds Expectations" },
        { score: 5, label: "Outstanding" }
    ];
    const items = Array.isArray(scale) && scale.length > 0 ? scale : defaultScale;

    return (
        <div className="flex flex-wrap gap-2">
            {items.map((item) => {
                const selected = Number(value) === Number(item.score);
                return (
                    <button
                        key={item.score}
                        type="button"
                        disabled={disabled}
                        onClick={() => onChange(Number(item.score))}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                            selected
                                ? "bg-[#2878C7] text-white border-[#2878C7] shadow-xs"
                                : "bg-white text-[#17212F] border-[#E2E8F0] hover:border-[#2878C7]"
                        }`}
                    >
                        <span className="font-bold mr-1">{item.score}</span>
                        <span className={selected ? "text-blue-50" : "text-[#5B6573]"}>· {item.label}</span>
                    </button>
                );
            })}
        </div>
    );
}
