import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import DataTable from "../../components/DataTable";
import { ThemedButton } from "../../components/ui/ThemedControls";
import { fetchActivityLogs } from "../../api/authApi";
import { TENANT_MODULES } from "../../config/moduleRegistry";
import { usePermission } from "../../context/PermissionContext";
import toast from "react-hot-toast";

const CORE_MODULE_OPTION = {
  key: "core_masters",
  label: "Core & Admin Masters",
};

const MODULE_LABEL_MAP = new Map([
  ...TENANT_MODULES.map((m) => [m.key, m.label]),
  [CORE_MODULE_OPTION.key, CORE_MODULE_OPTION.label],
]);

const resolveClientModuleKey = (masterName) => {
  const m = String(masterName || "").trim().toLowerCase();
  if (!m) return "core_masters";
  if (m === "projects" || m === "project report") return "projects";
  if (m === "tasks") return "tasks";
  if (m === "tickets" || m.startsWith("ticket ")) return "tickets";
  if (m === "chat" || m === "chat settings master") return "chat";
  if (m === "meetings") return "meetings";
  if (m === "expenses" || m === "allowance settings" || m.startsWith("expense ")) return "expenses";
  if (m === "notes") return "notes";
  if (m === "calendar") return "calendar";
  if (m === "documents" || m === "document_policies" || m.startsWith("document")) return "documents";
  if (m === "knowledge base" || m === "knowledge_base") return "knowledge_base";
  if (m === "analytics_export" || m === "scheduled_reports" || m === "analytics") return "analytics";
  if (m === "mail" || m.startsWith("mail")) return "mail";
  if (m === "attendance") return "attendance";
  if (m === "timesheets") return "timesheets";
  if (m === "performance" || m.startsWith("performance")) return "performance";
  if (m === "workflows") return "workflows";
  if (m === "reminders") return "reminders";
  if (m === "announcements") return "announcements";
  if (m === "polls") return "polls";
  return "core_masters";
};

// ─── Modal to view detailed change data ──────────────────────────────────────────
function DetailModal({ isOpen, row, onClose }) {
  if (!isOpen || !row) return null;

  const beforeObj = row.before_data || {};
  const afterObj = row.after_data || {};

  const allKeys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]))
    .filter((key) => key !== "device_id")
    .sort();

  const isFieldChanged = (key) => {
    const vBefore = beforeObj[key];
    const vAfter = afterObj[key];
    if (typeof vBefore === "object" || typeof vAfter === "object") {
      return JSON.stringify(vBefore) !== JSON.stringify(vAfter);
    }
    return vBefore !== vAfter;
  };

  const formatValue = (val) => {
    if (val === null || val === undefined) return <span style={{ color: "#94a3b8" }}>—</span>;
    if (typeof val === "boolean") return val ? "True" : "False";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
  };

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1000,
      background: "rgba(15,23,42,0.55)", backdropFilter: "blur(4px)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 16
    }}>
      <div style={{
        background: "#fff", borderRadius: 18, width: "100%", maxWidth: 700, margin: "0 auto",
        boxShadow: "0 25px 60px rgba(0,0,0,0.2)", overflow: "hidden", display: "flex", flexDirection: "column",
        maxHeight: "90vh"
      }}>
        {/* Modal Header */}
        <div style={{ padding: "20px 28px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", justifyContent: "space-between", background: "linear-gradient(135deg, var(--org-rail-accent), color-mix(in srgb, var(--org-rail-accent) 75%, #0f172a))" }}>
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#fff" }}>Activity Log Detail</h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#d9e2ec" }}>
              {row.master_name} — {String(row.change_type || "").toUpperCase()} by {row.username || "System"}
            </p>
          </div>
          <button onClick={onClose} style={{ background: "rgba(255,255,255,0.15)", border: "none", borderRadius: 8, width: 34, height: 34, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" style={{ width: 18, height: 18 }}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: "20px 28px", overflowY: "auto", flex: 1, background: "#f8fafc" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 20, background: "#fff", padding: 16, borderRadius: 12, border: "1px solid #e2e8f0" }}>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>User</span>
              <p style={{ margin: "2px 0 0", fontSize: 14, fontWeight: 600, color: "#1e293b" }}>{row.username || "System"}</p>
            </div>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Action Type</span>
              <p style={{ margin: "2px 0 0" }}>
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${
                  row.change_type === "created" || row.change_type === "approved" ? "bg-green-100 text-green-800" :
                  row.change_type === "updated" ? "bg-amber-100 text-amber-800" :
                  row.change_type === "deleted" || row.change_type === "rejected" ? "bg-rose-100 text-rose-800" :
                  "bg-slate-100 text-slate-800"
                }`}>
                  {String(row.change_type || "").toUpperCase()}
                </span>
              </p>
            </div>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Timestamp</span>
              <p style={{ margin: "2px 0 0", fontSize: 14, color: "#1e293b" }}>{new Date(row.created_at).toLocaleString()}</p>
            </div>
          </div>

          {afterObj.close_reason && (
            <div style={{ marginBottom: 20, background: "#fef2f2", border: "1px solid #fee2e2", padding: "14px 18px", borderRadius: 12, color: "#991b1b" }}>
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", display: "block", color: "#b91c1c" }}>Inquiry Close Reason</span>
              <p style={{ margin: "4px 0 0", fontSize: 14, fontWeight: 600 }}>{afterObj.close_reason}</p>
            </div>
          )}

          <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #e2e8f0", overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "10px 14px", fontWeight: 600, color: "#475569" }}>Field</th>
                  <th style={{ padding: "10px 14px", fontWeight: 600, color: "#475569" }}>Before</th>
                  <th style={{ padding: "10px 14px", fontWeight: 600, color: "#475569" }}>After</th>
                </tr>
              </thead>
              <tbody>
                {allKeys.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ padding: 14, textAlign: "center", color: "#64748b" }}>No details available</td>
                  </tr>
                ) : (
                  allKeys.map((key) => {
                    const changed = isFieldChanged(key);
                    return (
                      <tr key={key} style={{
                        borderBottom: "1px solid #f1f5f9",
                        background: changed ? "rgba(254, 243, 199, 0.4)" : "transparent"
                      }}>
                        <td style={{ padding: "10px 14px", fontWeight: 550, color: "#1e293b", width: "30%" }}>{key}</td>
                        <td style={{ padding: "10px 14px", color: "#475569", width: "35%", wordBreak: "break-all" }}>{formatValue(beforeObj[key])}</td>
                        <td style={{
                          padding: "10px 14px",
                          color: changed ? "#92400e" : "#475569",
                          fontWeight: changed ? 600 : 400,
                          width: "35%",
                          wordBreak: "break-all"
                        }}>
                          {formatValue(afterObj[key])}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal Footer */}
        <div style={{ padding: "16px 28px", borderTop: "1px solid #f1f5f9", display: "flex", justifyContent: "flex-end", background: "#fafafa" }}>
          <button type="button" onClick={onClose}
            style={{ padding: "9px 24px", borderRadius: 8, border: "1.5px solid #cbd5e1", color: "#475569", background: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Multi-Select Filter Popover (Reference Screenshot Design) ─────────────────
function ActivityFilterPopover({
  moduleOptions,
  actionOptions,
  appliedModules,
  appliedActions,
  onApply,
}) {
  const [open, setOpen] = useState(false);
  const [draftModules, setDraftModules] = useState(appliedModules);
  const [draftActions, setDraftActions] = useState(appliedActions);
  const [moduleSearch, setModuleSearch] = useState("");
  const [actionSearch, setActionSearch] = useState("");
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const handleToggleOpen = () => {
    if (!open) {
      setDraftModules(appliedModules);
      setDraftActions(appliedActions);
      setModuleSearch("");
      setActionSearch("");
    }
    setOpen((v) => !v);
  };

  const filteredModuleOpts = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    if (!q) return moduleOptions;
    return moduleOptions.filter((m) => m.label.toLowerCase().includes(q));
  }, [moduleOptions, moduleSearch]);

  const filteredActionOpts = useMemo(() => {
    const q = actionSearch.trim().toLowerCase();
    if (!q) return actionOptions;
    return actionOptions.filter((a) => a.label.toLowerCase().includes(q));
  }, [actionOptions, actionSearch]);

  const toggleItem = (list, setList, key) => {
    setList((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const activeFilterCount = appliedModules.length + appliedActions.length;
  const draftFilterCount = draftModules.length + draftActions.length;

  const moduleBadgeText =
    draftModules.length === 0 || draftModules.length === moduleOptions.length
      ? "All"
      : `${draftModules.length}`;

  const actionBadgeText =
    draftActions.length === 0 || (actionOptions.length > 0 && draftActions.length === actionOptions.length)
      ? "All"
      : `${draftActions.length}`;

  const handleApply = () => {
    const normalizedModules =
      draftModules.length === moduleOptions.length ? [] : draftModules;
    const normalizedActions =
      actionOptions.length > 0 && draftActions.length === actionOptions.length
        ? []
        : draftActions;
    onApply({ modules: normalizedModules, actions: normalizedActions });
    setOpen(false);
  };

  const handleReset = () => {
    setDraftModules([]);
    setDraftActions([]);
    onApply({ modules: [], actions: [] });
    setOpen(false);
  };

  return (
    <div className="relative" ref={containerRef}>
      {/* Filters Trigger Button */}
      <button
        type="button"
        onClick={handleToggleOpen}
        style={
          open || activeFilterCount > 0
            ? {
                borderColor: "var(--org-table-accent, #17365D)",
                color: "var(--org-table-accent, #17365D)",
              }
            : undefined
        }
        className={`inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
          open || activeFilterCount > 0
            ? "bg-slate-50"
            : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
        }`}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={1.8}
          stroke="currentColor"
          className="h-4 w-4 shrink-0"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z"
          />
        </svg>
        <span>Filters</span>
        {activeFilterCount > 0 && (
          <span
            style={{
              backgroundColor: "var(--org-table-accent, #17365D)",
              color: "var(--org-table-accent-text, #FFFFFF)",
            }}
            className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold leading-none"
          >
            {activeFilterCount}
          </span>
        )}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
        </svg>
      </button>

      {/* Multi-Column Filter Options Popover */}
      {open && (
        <div className="absolute right-0 top-12 z-30 w-[min(640px,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 text-slate-800">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.8}
                stroke="currentColor"
                style={{ color: "var(--org-table-accent, #17365D)" }}
                className="h-4 w-4 shrink-0"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z"
                />
              </svg>
              <span className="text-sm font-bold tracking-tight">Filter Options</span>
            </div>
            {(activeFilterCount > 0 || draftFilterCount > 0) && (
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Reset All
              </button>
            )}
          </div>

          {/* 2-Column Filter Body */}
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 px-2 py-4">
            {/* Column 1: MODULES */}
            <div className="px-3.5 pb-3 md:pb-0 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Modules
                </span>
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                  style={
                    moduleBadgeText === "All"
                      ? { backgroundColor: "#F1F5F9", color: "#475569" }
                      : {
                          backgroundColor: "color-mix(in srgb, var(--org-table-accent, #17365D) 12%, transparent)",
                          color: "var(--org-table-accent, #17365D)",
                        }
                  }
                >
                  {moduleBadgeText}
                </span>
              </div>

              <div className="relative">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                  className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input
                  type="text"
                  value={moduleSearch}
                  onChange={(e) => setModuleSearch(e.target.value)}
                  placeholder="Search modules..."
                  className="w-full h-9 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-700 placeholder:text-slate-400 outline-none focus:border-[#2878C7]"
                />
              </div>

              <div className="flex items-center justify-between px-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setDraftModules(moduleOptions.map((m) => m.key))}
                  style={{ color: "var(--org-table-accent, #17365D)" }}
                  className="hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setDraftModules([])}
                  style={{ color: "var(--org-table-accent, #17365D)" }}
                  className="hover:underline cursor-pointer"
                >
                  Deselect All
                </button>
              </div>

              <div className="h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 space-y-0.5">
                {filteredModuleOpts.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">No matching modules</p>
                ) : (
                  filteredModuleOpts.map((opt) => {
                    const checked = draftModules.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer select-none"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(draftModules, setDraftModules, opt.key)}
                            style={{ accentColor: "var(--org-table-accent, #17365D)" }}
                            className="h-4 w-4 rounded border-slate-300 shrink-0"
                          />
                          <span className="truncate font-medium">{opt.label}</span>
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {opt.count}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Column 2: ACTIONS */}
            <div className="px-3.5 pt-3 md:pt-0 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Actions
                </span>
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                  style={
                    actionBadgeText === "All"
                      ? { backgroundColor: "#F1F5F9", color: "#475569" }
                      : {
                          backgroundColor: "color-mix(in srgb, var(--org-table-accent, #17365D) 12%, transparent)",
                          color: "var(--org-table-accent, #17365D)",
                        }
                  }
                >
                  {actionBadgeText}
                </span>
              </div>

              <div className="relative">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                  className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input
                  type="text"
                  value={actionSearch}
                  onChange={(e) => setActionSearch(e.target.value)}
                  placeholder="Search actions..."
                  className="w-full h-9 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-700 placeholder:text-slate-400 outline-none focus:border-[#2878C7]"
                />
              </div>

              <div className="flex items-center justify-between px-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setDraftActions(actionOptions.map((a) => a.key))}
                  style={{ color: "var(--org-table-accent, #17365D)" }}
                  className="hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setDraftActions([])}
                  style={{ color: "var(--org-table-accent, #17365D)" }}
                  className="hover:underline cursor-pointer"
                >
                  Deselect All
                </button>
              </div>

              <div className="h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 space-y-0.5">
                {filteredActionOpts.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">No matching actions</p>
                ) : (
                  filteredActionOpts.map((opt) => {
                    const checked = draftActions.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer select-none"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(draftActions, setDraftActions, opt.key)}
                            style={{ accentColor: "var(--org-table-accent, #17365D)" }}
                            className="h-4 w-4 rounded border-slate-300 shrink-0"
                          />
                          <span className="truncate font-medium">{opt.label}</span>
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {opt.count}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 px-5 py-3 border-t border-slate-100 bg-white">
            <button
              type="button"
              onClick={handleApply}
              style={{
                backgroundColor: "var(--org-table-accent, #17365D)",
                color: "var(--org-table-accent-text, #FFFFFF)",
              }}
              className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity cursor-pointer"
            >
              Apply Filters
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Activity Report Component ──────────────────────────────────────────────
export default function ActivityReport() {
  const { hasModule, enabledModules } = usePermission();

  // Audit Activity Log State
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [serverEnabledModules, setServerEnabledModules] = useState(null);
  const [appliedModules, setAppliedModules] = useState([]);
  const [appliedActions, setAppliedActions] = useState([]);
  const [selectedRow, setSelectedRow] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);

  const fetchLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await fetchActivityLogs();
      if (res.data?.success) {
        const rawLogs = res.data.logs || [];
        setLogs(rawLogs);
        if (Array.isArray(res.data.enabledModules)) {
          setServerEnabledModules(res.data.enabledModules);
        }
      } else {
        toast.error(res.data?.message || "Failed to fetch activity logs");
      }
    } catch (err) {
      console.error("Error fetching activity logs:", err);
      toast.error("Failed to load activity logs");
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  // Normalize logs with module_key & module_label
  const enrichedLogs = useMemo(() => {
    return logs.map((row) => {
      const mKey = row.module_key || resolveClientModuleKey(row.master_name);
      return {
        ...row,
        module_key: mKey,
        module_label: MODULE_LABEL_MAP.get(mKey) || CORE_MODULE_OPTION.label,
      };
    });
  }, [logs]);

  // Build module filter options aligned strictly with all present/enabled modules in the workspace
  const activeModuleKeysSet = useMemo(() => {
    if (Array.isArray(serverEnabledModules)) return new Set(serverEnabledModules);
    if (Array.isArray(enabledModules)) return new Set(enabledModules);
    return new Set(TENANT_MODULES.map((m) => m.key));
  }, [serverEnabledModules, enabledModules]);

  const moduleCounts = useMemo(() => {
    const counts = new Map();
    for (const row of enrichedLogs) {
      counts.set(row.module_key, (counts.get(row.module_key) || 0) + 1);
    }
    return counts;
  }, [enrichedLogs]);

  const presentModuleOptions = useMemo(() => {
    const opts = TENANT_MODULES
      .filter((m) => activeModuleKeysSet.has(m.key) && hasModule(m.key))
      .map((m) => ({
        key: m.key,
        label: m.label,
        count: moduleCounts.get(m.key) || 0,
      }));
    opts.push({
      key: CORE_MODULE_OPTION.key,
      label: CORE_MODULE_OPTION.label,
      count: moduleCounts.get(CORE_MODULE_OPTION.key) || 0,
    });
    return opts;
  }, [activeModuleKeysSet, hasModule, moduleCounts]);

  const actionOptions = useMemo(() => {
    const counts = new Map();
    for (const row of enrichedLogs) {
      if (!row.change_type) continue;
      const key = String(row.change_type);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, count]) => ({
        key,
        label: key.replace(/_/g, " ").toUpperCase(),
        count,
      }));
  }, [enrichedLogs]);

  const filteredLogs = useMemo(() => {
    const modSet = appliedModules.length > 0 ? new Set(appliedModules) : null;
    const actSet = appliedActions.length > 0 ? new Set(appliedActions) : null;
    return enrichedLogs.filter((row) => {
      if (modSet && !modSet.has(row.module_key)) return false;
      if (actSet && !actSet.has(String(row.change_type || ""))) return false;
      return true;
    });
  }, [enrichedLogs, appliedModules, appliedActions]);

  const logColumns = useMemo(() => [
    {
      key: "username",
      label: "Username",
      render: (row) => <span className="font-semibold text-slate-800">{row.username || "System"}</span>
    },
    {
      key: "module_label",
      label: "Module",
      render: (row) => (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#17365D] border border-blue-200/80">
          {row.module_label}
        </span>
      )
    },
    {
      key: "master_name",
      label: "Record / Master",
      render: (row) => <span className="text-slate-700">{row.master_name}</span>
    },
    {
      key: "change_type",
      label: "Action",
      render: (row) => {
        const displayAction = String(row.change_type || "");
        const lower = displayAction.toLowerCase();
        const isPositive = ["created", "approved", "activated", "created_scheduled", "group_created", "broadcast_created", "exported", "member_added", "milestone_created", "baseline_created"].includes(lower);
        const isWarning = ["updated", "status_changed", "assigned", "reopened", "escalated", "milestone_updated", "recording_saved", "report_emailed"].includes(lower);
        const isDanger = ["deleted", "rejected", "closed", "cancelled", "deactivated", "revoked", "member_removed", "milestone_deleted", "export_denied"].includes(lower);
        return (
          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold tracking-wide ${
            isPositive ? "bg-green-50 text-green-700 border border-green-200" :
            isWarning ? "bg-amber-50 text-amber-700 border border-amber-200" :
            isDanger ? "bg-rose-50 text-rose-700 border border-rose-200" :
            "bg-slate-50 text-slate-700 border border-slate-200"
          }`}>
            {displayAction.replace(/_/g, " ").toUpperCase()}
          </span>
        );
      }
    },
    {
      key: "details",
      label: "Details",
      sortable: false,
      render: (row) => (row.before_data || row.after_data) ? (
        <ThemedButton
          onClick={() => {
            setSelectedRow(row);
            setModalOpen(true);
          }}
          variant="soft"
          size="xs"
          className="rounded"
        >
          View Details
        </ThemedButton>
      ) : <span className="text-slate-400">—</span>
    },
    {
      key: "created_at",
      label: "Date & Time",
      render: (row) => <span className="text-xs text-slate-500">{new Date(row.created_at).toLocaleString()}</span>
    }
  ], []);

  return (
    <div className="w-full max-w-7xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6 bg-[#F6F8FB] min-h-full">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center text-base shadow-2xs shrink-0">
          <i className="fa-solid fa-clock-rotate-left"></i>
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
            Activity Report
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
            Inspect system audit logs and track configuration or user record changes across modules.
          </p>
        </div>
      </div>

      <div className="flex-1 flex flex-col mb-8">
        <DataTable
          tableId="user_activity_report"
          title="Module Activity Log"
          data={filteredLogs}
          columns={logColumns}
          loading={logsLoading}
          searchPlaceholder="Search by username, module or action..."
          filterControls={
            <ActivityFilterPopover
              moduleOptions={presentModuleOptions}
              actionOptions={actionOptions}
              appliedModules={appliedModules}
              appliedActions={appliedActions}
              onApply={({ modules, actions }) => {
                setAppliedModules(modules);
                setAppliedActions(actions);
              }}
            />
          }
        />
      </div>

      {/* Detail Modal */}
      <DetailModal
        isOpen={modalOpen}
        row={selectedRow}
        onClose={() => {
          setModalOpen(false);
          setSelectedRow(null);
        }}
      />
    </div>
  );
}
