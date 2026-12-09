import { SKILL_LEVELS } from "./perfLabels";

export default function SkillLevelPills({
    label,
    value = 0,
    onChange,
    disabled = false,
    allowUnset = false
}) {
    const current = Number(value || 0);

    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#5B6573]">{label}</span>
                <span className="text-[11px] font-bold text-[#17365D]">
                    {current > 0
                        ? SKILL_LEVELS.find((s) => s.level === current)?.label || `Level ${current}`
                        : "Not set"}
                </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
                {SKILL_LEVELS.map((item) => {
                    const active = current === item.level;
                    return (
                        <button
                            key={item.level}
                            type="button"
                            disabled={disabled}
                            title={item.short}
                            onClick={() => {
                                if (allowUnset && active) onChange("");
                                else onChange(item.level);
                            }}
                            className={`py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                                active
                                    ? "bg-[#2878C7] text-white border-[#2878C7] shadow-xs"
                                    : "bg-[#F6F8FB] text-[#17212F] border-[#E2E8F0] hover:border-[#2878C7]"
                            }`}
                        >
                            {item.level}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
