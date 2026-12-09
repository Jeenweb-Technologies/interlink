import { ShieldCheck, EyeOff, Eye } from "lucide-react";

export default function AnonymityBadge({ mode = "ANONYMOUS_TO_SUBJECT", minThreshold = 3 }) {
    if (mode === "DOUBLE_BLIND_AGGREGATE") {
        return (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <EyeOff className="w-3 h-3" />
                Strictly Confidential (Hidden from colleague & manager · Min {minThreshold} replies)
            </span>
        );
    }
    if (mode === "NAMED") {
        return (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Eye className="w-3 h-3" />
                Named (Your name is visible)
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-50 text-[#17365D] border border-sky-200">
            <ShieldCheck className="w-3 h-3 text-[#2878C7]" />
            Anonymous (Name hidden from colleague · Min {minThreshold} replies)
        </span>
    );
}
