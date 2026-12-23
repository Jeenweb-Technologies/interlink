import { useEffect, useState, useMemo } from "react";
import DataTable from "../../components/DataTable";
import { ThemedButton } from "../../components/ui/ThemedControls";
import { fetchActivityLogs } from "../../api/authApi";
import toast from "react-hot-toast";

// ─── Modal to view detailed change data ──────────────────────────────────────────
function DetailModal({ isOpen, row, onClose }) {
  if (!isOpen || !row) return null;

  const beforeObj = row.before_data || {};
  const afterObj = row.after_data || {};

  // Get all unique keys and sort them alphabetically, excluding device_id
  const allKeys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]))
    .filter(key => key !== 'device_id')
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
              {row.master_name} — {row.change_type.toUpperCase()} by {row.username}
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
          {/* Metadata Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 20, background: "#fff", padding: 16, borderRadius: 12, border: "1px solid #e2e8f0" }}>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>User</span>
              <p style={{ margin: "2px 0 0", fontSize: 14, fontWeight: 600, color: "#1e293b" }}>{row.username || "System"}</p>
            </div>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>Action Type</span>
              <p style={{ margin: "2px 0 0" }}>
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${
                  row.change_type === 'created' || row.change_type === 'approved' ? 'bg-green-100 text-green-800' :
                  row.change_type === 'updated' ? 'bg-amber-100 text-amber-800' :
                  row.change_type === 'deleted' || row.change_type === 'rejected' ? 'bg-rose-100 text-rose-800' :
                  'bg-slate-100 text-slate-800'
                }`}>
                  {row.change_type.toUpperCase()}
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

          {/* Table View */}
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

// ─── Main Activity Report Component ──────────────────────────────────────────────
export default function ActivityReport() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRow, setSelectedRow] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const res = await fetchActivityLogs();
      if (res.data?.success) {
        const rawLogs = res.data.logs || [];
        setLogs(rawLogs);
      } else {
        toast.error(res.data?.message || "Failed to fetch activity logs");
      }
    } catch (err) {
      console.error("Error fetching activity logs:", err);
      toast.error("Failed to load activity logs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const columns = useMemo(() => [
    {
      key: "username",
      label: "Username",
      render: (row) => <span className="font-semibold text-slate-800">{row.username || "System"}</span>
    },
    {
      key: "master_name",
      label: "Module / Master",
      render: (row) => <span className="text-slate-700">{row.master_name}</span>
    },
    {
      key: "change_type",
      label: "Action",
      render: (row) => {
        const displayAction = row.change_type;
        return (
          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold tracking-wide ${
            displayAction === 'created' || displayAction === 'approved' ? 'bg-green-50 text-green-700 border border-green-200' :
            displayAction === 'updated' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
            displayAction === 'deleted' || displayAction === 'rejected' || displayAction === 'closed' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
            'bg-slate-50 text-slate-700 border border-slate-200'
          }`}>
            {displayAction.toUpperCase()}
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
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center text-base shadow-2xs shrink-0">
          <i className="fa-solid fa-clock-rotate-left"></i>
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
            Activity Report
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
            Inspect system audit logs and track configuration or user record changes.
          </p>
        </div>
      </div>
      <div className="flex-1 flex flex-col mb-8">
          <DataTable
            tableId="user_activity_report"
            title="User Activity Report"
            data={logs}
            columns={columns}
            loading={loading}
            searchPlaceholder="Search by username, module or action..."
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
