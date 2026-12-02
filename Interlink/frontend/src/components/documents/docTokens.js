import {
    FileText,
    FileSpreadsheet,
    Image as ImageIcon,
    FileArchive,
    File
} from "lucide-react";

export const CLASSIFICATION_CONFIG = {
    public: {
        label: "Public",
        bg: "bg-emerald-50",
        text: "text-emerald-700",
        border: "border-emerald-200",
        dot: "bg-emerald-500"
    },
    internal: {
        label: "Internal",
        bg: "bg-blue-50",
        text: "text-[#2878C7]",
        border: "border-blue-200",
        dot: "bg-[#2878C7]"
    },
    confidential: {
        label: "Confidential",
        bg: "bg-amber-50",
        text: "text-amber-800",
        border: "border-amber-200",
        dot: "bg-amber-500"
    },
    highly_confidential: {
        label: "Highly Confidential",
        bg: "bg-orange-50",
        text: "text-orange-800",
        border: "border-orange-200",
        dot: "bg-orange-500"
    },
    restricted: {
        label: "Restricted",
        bg: "bg-rose-50",
        text: "text-rose-700",
        border: "border-rose-200",
        dot: "bg-rose-600"
    }
};

export const PRIORITY_CONFIG = {
    low: { label: "Low", bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200" },
    medium: { label: "Medium", bg: "bg-sky-50", text: "text-sky-700", border: "border-sky-200" },
    high: { label: "High", bg: "bg-amber-50", text: "text-amber-700", border: "border-amber-200" },
    urgent: { label: "Urgent", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200" }
};

export const SCAN_STATUS_CONFIG = {
    pending: { label: "Scanning...", bg: "bg-sky-50", text: "text-sky-700", border: "border-sky-200" },
    clean: { label: "Verified Clean", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
    unsupported: { label: "No Preview", bg: "bg-slate-100", text: "text-slate-700", border: "border-slate-200" },
    infected: { label: "Quarantined", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200" }
};

export function formatBytes(bytes = 0) {
    const val = Number(bytes) || 0;
    if (val === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const idx = Math.min(Math.floor(Math.log(val) / Math.log(1024)), units.length - 1);
    const num = val / Math.pow(1024, idx);
    return `${num >= 10 || idx === 0 ? num.toFixed(0) : num.toFixed(1)} ${units[idx]}`;
}

export function getFileVisual(extension = "", mimeType = "") {
    const ext = String(extension || "").toLowerCase();
    const mime = String(mimeType || "").toLowerCase();
    if (ext === ".pdf" || mime === "application/pdf") {
        return { Icon: FileText, color: "text-rose-600", bg: "bg-rose-50" };
    }
    if (mime.startsWith("image/") || [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
        return { Icon: ImageIcon, color: "text-violet-600", bg: "bg-violet-50" };
    }
    if ([".xls", ".xlsx", ".csv"].includes(ext)) {
        return { Icon: FileSpreadsheet, color: "text-emerald-600", bg: "bg-emerald-50" };
    }
    if ([".doc", ".docx", ".ppt", ".pptx", ".txt", ".md"].includes(ext)) {
        return { Icon: FileText, color: "text-[#2878C7]", bg: "bg-blue-50" };
    }
    if ([".zip", ".rar", ".7z", ".tar", ".gz"].includes(ext)) {
        return { Icon: FileArchive, color: "text-amber-600", bg: "bg-amber-50" };
    }
    return { Icon: File, color: "text-[#5B6573]", bg: "bg-slate-100" };
}
