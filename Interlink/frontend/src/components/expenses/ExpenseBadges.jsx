import React from "react";
import * as XLSX from "xlsx";
import { resolveBackendOrigin } from "../../utils/socketConfig";

export const getReceiptUrl = (filePath) => {
    if (!filePath) return "";
    if (filePath.startsWith("http://") || filePath.startsWith("https://")) return filePath;
    const originBase = resolveBackendOrigin();
    const cleanPath = filePath.startsWith("/") ? filePath : `/${filePath}`;
    return `${originBase}${cleanPath}`;
};

export const formatMoney = (amount, currency = "INR") => {
    const num = Number(amount || 0);
    if (String(currency).toUpperCase() === "INR") {
        return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return `${currency} ${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const exportRowsToXlsx = (rows = [], filename = "expenses-export.xlsx", sheetName = "Expenses") => {
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    XLSX.writeFile(workbook, filename);
};

export const CLAIM_STATUS_META = {
    DRAFT: { label: "Draft", cls: "bg-slate-100 text-slate-700 border-slate-200", icon: "fa-regular fa-file-lines" },
    SUBMITTED: { label: "Submitted", cls: "bg-blue-50 text-blue-700 border-blue-200", icon: "fa-solid fa-paper-plane" },
    IN_REVIEW: { label: "In Review", cls: "bg-indigo-50 text-indigo-700 border-indigo-200", icon: "fa-solid fa-hourglass-half" },
    CLARIFICATION_REQUESTED: { label: "Clarification Needed", cls: "bg-amber-50 text-amber-800 border-amber-200", icon: "fa-solid fa-circle-question" },
    FINANCE_REVIEW: { label: "Finance Review", cls: "bg-purple-50 text-purple-700 border-purple-200", icon: "fa-solid fa-scale-balanced" },
    APPROVED: { label: "Approved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: "fa-solid fa-circle-check" },
    REIMBURSEMENT_PROCESSING: { label: "Processing Payout", cls: "bg-cyan-50 text-cyan-700 border-cyan-200", icon: "fa-solid fa-money-bill-transfer" },
    PAID: { label: "Paid", cls: "bg-teal-50 text-teal-800 border-teal-200", icon: "fa-solid fa-badge-check" },
    REJECTED: { label: "Rejected", cls: "bg-rose-50 text-rose-700 border-rose-200", icon: "fa-solid fa-circle-xmark" },
    CANCELLED: { label: "Cancelled", cls: "bg-slate-100 text-slate-500 border-slate-200", icon: "fa-solid fa-ban" }
};

export const REIMBURSEMENT_STATUS_META = {
    UNPAID: { label: "Unpaid", cls: "bg-slate-100 text-slate-600 border-slate-200" },
    SCHEDULED: { label: "Scheduled", cls: "bg-blue-50 text-blue-700 border-blue-200" },
    PROCESSING: { label: "Processing", cls: "bg-cyan-50 text-cyan-700 border-cyan-200" },
    PAID: { label: "Paid", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    FAILED: { label: "Failed", cls: "bg-rose-50 text-rose-700 border-rose-200" }
};

export function ClaimStatusBadge({ status }) {
    const meta = CLAIM_STATUS_META[status] || { label: status, cls: "bg-slate-100 text-slate-600 border-slate-200", icon: "fa-solid fa-tag" };
    return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.cls}`}>
            <i className={`${meta.icon} text-[10px]`}></i>
            <span>{meta.label}</span>
        </span>
    );
}

export function ReimbursementStatusBadge({ status }) {
    const meta = REIMBURSEMENT_STATUS_META[status] || REIMBURSEMENT_STATUS_META.UNPAID;
    return (
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.cls}`}>
            {meta.label}
        </span>
    );
}

export function ExpenseSubNav() {
    // Expense navigation now lives in the permanent ModuleSubSidebar.
    return null;
}
