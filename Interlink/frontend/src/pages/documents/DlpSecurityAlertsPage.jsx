import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { io as socketIoClient } from "socket.io-client";
import toast from "react-hot-toast";
import {
    ArrowLeft,
    Laptop,
    ShieldAlert,
    ShieldCheck,
    Sliders,
    UserX,
    RotateCw,
    CheckCircle2,
    AlertTriangle
} from "lucide-react";
import {
    getDlpDashboard,
    updateDlpPolicy,
    updateSecurityAlertStatus,
    revokeUserDocSessions,
    syncMdmDevice
} from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import {
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

const getSocketBaseUrl = () => {
    if (import.meta.env.VITE_API_URL) {
        return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "");
    }
    if (typeof window !== "undefined") {
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return "http://localhost:5000";
        }
        if (window.location.origin && window.location.origin !== "null") {
            return window.location.origin;
        }
    }
    return "https://myinterlink.in";
};

const SEVERITY_BADGE = {
    critical: "bg-rose-100 text-rose-800 border-rose-300",
    high: "bg-rose-50 text-rose-700 border-rose-200",
    medium: "bg-amber-50 text-amber-800 border-amber-200",
    low: "bg-blue-50 text-[#2878C7] border-blue-200"
};

const ALERT_STATUS_BADGE = {
    open: "bg-rose-50 text-rose-700 border-rose-200",
    investigating: "bg-amber-50 text-amber-800 border-amber-200",
    resolved: "bg-emerald-50 text-emerald-700 border-emerald-200",
    false_positive: "bg-slate-100 text-slate-600 border-slate-200"
};

export default function DlpSecurityAlertsPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canRead = isAdmin || hasPermission("document_audit", "read");
    const canUpdate = isAdmin || hasPermission("document_audit", "update");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [alerts, setAlerts] = useState([]);
    const [policies, setPolicies] = useState([]);
    const [mdmDevices, setMdmDevices] = useState([]);
    const [statusFilter, setStatusFilter] = useState("all");
    const [busyId, setBusyId] = useState(null);

    const [mdmForm, setMdmForm] = useState({
        deviceId: "",
        userId: "",
        provider: "intune",
        deviceName: "",
        osVersion: "",
        isManaged: true,
        isCompliant: true,
        diskEncrypted: true,
        compromisedFlag: false
    });
    const [syncingMdm, setSyncingMdm] = useState(false);

    const loadDashboard = useCallback(async () => {
        if (!canRead) {
            setPermissionDenied(true);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const res = await getDlpDashboard();
            setAlerts(res.data?.alerts || []);
            setPolicies(res.data?.policies || []);
            setMdmDevices(res.data?.mdmDevices || []);
            setPermissionDenied(false);
        } catch (err) {
            if (err?.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err?.response?.data?.message || "Failed to load DLP rules and security alerts.");
            }
        } finally {
            setLoading(false);
        }
    }, [canRead]);

    useEffect(() => {
        const timer = setTimeout(() => {
            loadDashboard();
        }, 0);
        return () => clearTimeout(timer);
    }, [loadDashboard]);

    useEffect(() => {
        if (!canRead) return undefined;
        const token = localStorage.getItem("token");
        if (!token) return undefined;
        const socket = socketIoClient(getSocketBaseUrl(), {
            path: import.meta.env.VITE_SOCKET_PATH || "/api/socket.io",
            auth: { token },
            withCredentials: true,
            transports: ["polling", "websocket"]
        });
        socket.on("doc_security_alert", (payload) => {
            toast.error(`DLP Security Alert: ${payload?.summary || payload?.ruleType || "Policy violation"}`);
            loadDashboard();
        });
        return () => {
            socket.disconnect();
        };
    }, [canRead, loadDashboard]);

    const filteredAlerts = useMemo(() => {
        if (statusFilter === "all") return alerts;
        return alerts.filter((a) => a.status === statusFilter);
    }, [alerts, statusFilter]);

    const handleAlertStatusChange = async (alertId, nextStatus) => {
        if (!canUpdate) {
            toast.error("Update permission on document_audit is required.");
            return;
        }
        setBusyId(`alert-${alertId}`);
        try {
            await updateSecurityAlertStatus(alertId, { status: nextStatus });
            toast.success(`Alert marked as ${nextStatus.replace("_", " ")}.`);
            await loadDashboard();
        } catch (err) {
            toast.error(err?.response?.data?.message || "Failed to update alert status.");
        } finally {
            setBusyId(null);
        }
    };

    const handleRevokeUserSessions = async (userId, userName) => {
        if (!canUpdate || !userId) return;
        setBusyId(`revoke-${userId}`);
        try {
            await revokeUserDocSessions(userId);
            toast.success(`Active viewer sessions revoked for ${userName || `User #${userId}`}.`);
        } catch (err) {
            toast.error(err?.response?.data?.message || "Failed to revoke sessions.");
        } finally {
            setBusyId(null);
        }
    };

    const handlePolicySave = async (policyId, patch) => {
        if (!canUpdate) {
            toast.error("Update permission on document_audit is required.");
            return;
        }
        setBusyId(`pol-${policyId}`);
        try {
            await updateDlpPolicy(policyId, patch);
            toast.success("DLP policy rule saved.");
            await loadDashboard();
        } catch (err) {
            toast.error(err?.response?.data?.message || "Failed to update DLP rule.");
        } finally {
            setBusyId(null);
        }
    };

    const handleMdmSync = async (e) => {
        e.preventDefault();
        if (!mdmForm.deviceId.trim()) {
            toast.error("Device ID is required.");
            return;
        }
        setSyncingMdm(true);
        try {
            await syncMdmDevice({
                ...mdmForm,
                deviceId: mdmForm.deviceId.trim(),
                userId: mdmForm.userId ? Number(mdmForm.userId) : undefined
            });
            toast.success("Endpoint MDM posture synced.");
            setMdmForm({
                deviceId: "",
                userId: "",
                provider: "intune",
                deviceName: "",
                osVersion: "",
                isManaged: true,
                isCompliant: true,
                diskEncrypted: true,
                compromisedFlag: false
            });
            await loadDashboard();
        } catch (err) {
            toast.error(err?.response?.data?.message || "MDM sync failed.");
        } finally {
            setSyncingMdm(false);
        }
    };

    if (permissionDenied) {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6">
                <DocPermissionDeniedState
                    message="Security Alert & DLP Triage requires the Document Audit, DLP & Reports permission."
                    onBack={() => navigate("/documents")}
                />
            </div>
        );
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-[#E2E8F0] rounded-2xl p-5 shadow-xs">
                <div className="flex items-start gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="p-2 rounded-xl border border-[#E2E8F0] text-[#5B6573] hover:text-[#17212F] hover:bg-slate-50 cursor-pointer"
                    >
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#17365D] text-white tracking-wider">
                                DOC-14
                            </span>
                            <h1 className="text-lg sm:text-xl font-bold text-[#17212F]">
                                DLP Policies, Security Alerts &amp; MDM Posture
                            </h1>
                        </div>
                        <p className="text-xs text-[#5B6573] mt-1">
                            Real-time anomaly detection, one-click viewer session revocation, configurable DLP enforcement, and endpoint compliance sync.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/documents/audit")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        Audit Center
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate("/documents/reports")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer"
                    >
                        Enterprise Reports
                    </button>
                    <button
                        type="button"
                        onClick={loadDashboard}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                    >
                        <RotateCw className="w-3.5 h-3.5" />
                        Refresh
                    </button>
                </div>
            </div>

            {loading ? (
                <DocLoadingSkeleton count={4} />
            ) : error ? (
                <DocErrorState message={error} onRetry={loadDashboard} />
            ) : (
                <div className="space-y-6">
                    {/* Security Alerts Queue */}
                    <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <ShieldAlert className="w-4 h-4 text-rose-600" />
                                <h2 className="text-sm font-bold text-[#17212F]">Security Incident Triage Queue</h2>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                    {alerts.filter((a) => a.status === "open").length} Open
                                </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {["all", "open", "investigating", "resolved", "false_positive"].map((st) => (
                                    <button
                                        key={st}
                                        type="button"
                                        onClick={() => setStatusFilter(st)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize cursor-pointer border ${
                                            statusFilter === st
                                                ? "bg-[#17365D] text-white border-[#17365D]"
                                                : "bg-white text-[#5B6573] border-[#E2E8F0] hover:bg-slate-50"
                                        }`}
                                    >
                                        {st.replace("_", " ")}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {filteredAlerts.length === 0 ? (
                            <DocEmptyState
                                icon={ShieldCheck}
                                title={statusFilter === "all" ? "No DLP security incidents detected" : "No alerts match this status"}
                                description="Real-time DLP velocity, external share, and unmanaged device triggers will surface here automatically."
                                actionLabel={statusFilter !== "all" ? "Show All Alerts" : undefined}
                                onAction={statusFilter !== "all" ? () => setStatusFilter("all") : undefined}
                            />
                        ) : (
                            <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
                                {filteredAlerts.map((a) => (
                                    <div key={a.id} className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[#F6F8FB]/50">
                                        <div className="space-y-1.5">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${SEVERITY_BADGE[a.severity] || SEVERITY_BADGE.medium}`}>
                                                    {a.severity}
                                                </span>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${ALERT_STATUS_BADGE[a.status] || ALERT_STATUS_BADGE.open}`}>
                                                    {a.status.replace("_", " ")}
                                                </span>
                                                <span className="text-[11px] font-mono font-bold text-[#17365D]">{a.rule_type}</span>
                                                <span className="text-[11px] text-[#5B6573]">
                                                    {a.created_at ? new Date(a.created_at).toLocaleString() : ""}
                                                </span>
                                            </div>
                                            <p className="text-xs font-semibold text-[#17212F]">{a.summary}</p>
                                            <div className="text-[11px] text-[#5B6573] flex flex-wrap gap-3">
                                                <span>User: <strong className="text-[#17212F]">{a.user_name || `User #${a.user_id || "?"}`}</strong></span>
                                                {a.doc_code && (
                                                    <span>
                                                        Doc: <strong className="text-[#2878C7]">{a.document_title || a.doc_code}</strong> ({a.doc_code})
                                                    </span>
                                                )}
                                                <span>IP: {a.ip_address || "Unknown"}</span>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                            {a.user_id && canUpdate && (
                                                <button
                                                    type="button"
                                                    disabled={busyId === `revoke-${a.user_id}`}
                                                    onClick={() => handleRevokeUserSessions(a.user_id, a.user_name)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                                                >
                                                    <UserX className="w-3.5 h-3.5" />
                                                    Revoke Sessions
                                                </button>
                                            )}
                                            {canUpdate && a.status !== "investigating" && (
                                                <button
                                                    type="button"
                                                    disabled={busyId === `alert-${a.id}`}
                                                    onClick={() => handleAlertStatusChange(a.id, "investigating")}
                                                    className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold cursor-pointer"
                                                >
                                                    Investigate
                                                </button>
                                            )}
                                            {canUpdate && a.status !== "resolved" && (
                                                <button
                                                    type="button"
                                                    disabled={busyId === `alert-${a.id}`}
                                                    onClick={() => handleAlertStatusChange(a.id, "resolved")}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold cursor-pointer"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    Resolve
                                                </button>
                                            )}
                                            {canUpdate && a.status !== "false_positive" && (
                                                <button
                                                    type="button"
                                                    disabled={busyId === `alert-${a.id}`}
                                                    onClick={() => handleAlertStatusChange(a.id, "false_positive")}
                                                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#5B6573] text-[11px] font-semibold cursor-pointer"
                                                >
                                                    False Positive
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* DLP Rules Configuration */}
                    <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
                        <div className="flex items-center gap-2">
                            <Sliders className="w-4 h-4 text-[#2878C7]" />
                            <h2 className="text-sm font-bold text-[#17212F]">Configurable DLP &amp; Anomaly Detection Rules</h2>
                        </div>
                        <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead className="org-themed-thead">
                                    <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold text-[#5B6573] uppercase">
                                        <th className="py-2.5 px-3">Rule</th>
                                        <th className="py-2.5 px-3">Enabled</th>
                                        <th className="py-2.5 px-3">Min Classification</th>
                                        <th className="py-2.5 px-3">Threshold</th>
                                        <th className="py-2.5 px-3">Window (min)</th>
                                        <th className="py-2.5 px-3">Enforcement</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E2E8F0]">
                                    {policies.map((p) => (
                                        <tr key={p.id} className="hover:bg-[#F6F8FB]/50">
                                            <td className="py-3 px-3">
                                                <div className="font-bold text-[#17212F]">{p.rule_name}</div>
                                                <div className="text-[11px] font-mono text-[#5B6573]">{p.rule_type}</div>
                                            </td>
                                            <td className="py-3 px-3">
                                                <input
                                                    type="checkbox"
                                                    checked={!!p.enabled}
                                                    disabled={!canUpdate || busyId === `pol-${p.id}`}
                                                    onChange={(e) => handlePolicySave(p.id, { enabled: e.target.checked })}
                                                    className="w-4 h-4 accent-[#2878C7] cursor-pointer"
                                                />
                                            </td>
                                            <td className="py-3 px-3">
                                                <select
                                                    value={p.min_classification || "confidential"}
                                                    disabled={!canUpdate || busyId === `pol-${p.id}`}
                                                    onChange={(e) => handlePolicySave(p.id, { min_classification: e.target.value })}
                                                    className="px-2 py-1 border border-[#E2E8F0] rounded-lg bg-white text-xs"
                                                >
                                                    <option value="public">Public+</option>
                                                    <option value="internal">Internal+</option>
                                                    <option value="confidential">Confidential+</option>
                                                    <option value="highly_confidential">Highly Confidential+</option>
                                                    <option value="restricted">Restricted Only</option>
                                                </select>
                                            </td>
                                            <td className="py-3 px-3">
                                                <input
                                                    type="number"
                                                    min={1}
                                                    defaultValue={p.threshold_count || 1}
                                                    disabled={!canUpdate || busyId === `pol-${p.id}`}
                                                    onBlur={(e) => {
                                                        const val = Number(e.target.value);
                                                        if (val > 0 && val !== Number(p.threshold_count)) {
                                                            handlePolicySave(p.id, { threshold_count: val });
                                                        }
                                                    }}
                                                    className="w-20 px-2 py-1 border border-[#E2E8F0] rounded-lg text-xs"
                                                />
                                            </td>
                                            <td className="py-3 px-3">
                                                <input
                                                    type="number"
                                                    min={1}
                                                    defaultValue={p.window_minutes || 15}
                                                    disabled={!canUpdate || busyId === `pol-${p.id}`}
                                                    onBlur={(e) => {
                                                        const val = Number(e.target.value);
                                                        if (val > 0 && val !== Number(p.window_minutes)) {
                                                            handlePolicySave(p.id, { window_minutes: val });
                                                        }
                                                    }}
                                                    className="w-20 px-2 py-1 border border-[#E2E8F0] rounded-lg text-xs"
                                                />
                                            </td>
                                            <td className="py-3 px-3">
                                                <select
                                                    value={p.enforcement_action || "allow_with_alert"}
                                                    disabled={!canUpdate || busyId === `pol-${p.id}`}
                                                    onChange={(e) => handlePolicySave(p.id, { enforcement_action: e.target.value })}
                                                    className="px-2 py-1 border border-[#E2E8F0] rounded-lg bg-white text-xs"
                                                >
                                                    <option value="allow_with_alert">Allow with Alert</option>
                                                    <option value="require_mfa">Require MFA</option>
                                                    <option value="block_and_alert">Block &amp; Alert</option>
                                                    <option value="auto_revoke_session">Auto Revoke Sessions</option>
                                                </select>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    {/* MDM Endpoint Posture & Sync */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        <section className="lg:col-span-2 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
                            <div className="flex items-center gap-2">
                                <Laptop className="w-4 h-4 text-[#2878C7]" />
                                <h2 className="text-sm font-bold text-[#17212F]">Enterprise MDM Endpoint Posture Registry</h2>
                            </div>
                            {mdmDevices.length === 0 ? (
                                <DocEmptyState
                                    icon={AlertTriangle}
                                    title="No MDM endpoints synced yet"
                                    description="Sync Intune, Jamf, Kandji, or custom MDM posture snapshots on the right to evaluate managed device trust."
                                />
                            ) : (
                                <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                                    <table className="w-full text-left border-collapse text-xs">
                                        <thead className="org-themed-thead">
                                            <tr className="bg-[#F6F8FB] border-b border-[#E2E8F0] text-[11px] font-bold text-[#5B6573] uppercase">
                                                <th className="py-2.5 px-3">Device ID / Name</th>
                                                <th className="py-2.5 px-3">User</th>
                                                <th className="py-2.5 px-3">Provider</th>
                                                <th className="py-2.5 px-3">Posture</th>
                                                <th className="py-2.5 px-3">Synced</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#E2E8F0]">
                                            {mdmDevices.map((d) => (
                                                <tr key={d.id}>
                                                    <td className="py-2.5 px-3">
                                                        <div className="font-semibold text-[#17212F]">{d.device_name || d.device_id}</div>
                                                        <div className="text-[11px] font-mono text-[#5B6573]">{d.device_id}</div>
                                                    </td>
                                                    <td className="py-2.5 px-3">{d.user_name || (d.user_id ? `User #${d.user_id}` : "Unassigned")}</td>
                                                    <td className="py-2.5 px-3 uppercase font-mono text-[11px]">{d.provider}</td>
                                                    <td className="py-2.5 px-3">
                                                        <div className="flex flex-wrap gap-1">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${d.is_managed ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-800 border-amber-200"}`}>
                                                                {d.is_managed ? "Managed" : "Unmanaged"}
                                                            </span>
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${d.is_compliant ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-rose-50 text-rose-700 border-rose-200"}`}>
                                                                {d.is_compliant ? "Compliant" : "Non-Compliant"}
                                                            </span>
                                                            {!!d.compromised_flag && (
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                                                    Compromised
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[#5B6573]">
                                                        {d.synced_at ? new Date(d.synced_at).toLocaleString() : "—"}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>

                        {/* MDM Sync Form */}
                        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
                            <h3 className="text-sm font-bold text-[#17212F]">Sync Endpoint MDM Posture</h3>
                            <form onSubmit={handleMdmSync} className="space-y-3 text-xs">
                                <div>
                                    <label className="block font-semibold text-[#5B6573] mb-1">Device ID *</label>
                                    <input
                                        type="text"
                                        value={mdmForm.deviceId}
                                        onChange={(e) => setMdmForm((p) => ({ ...p, deviceId: e.target.value }))}
                                        placeholder="e.g. corp-laptop-042"
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-xl"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block font-semibold text-[#5B6573] mb-1">MDM Provider</label>
                                        <select
                                            value={mdmForm.provider}
                                            onChange={(e) => setMdmForm((p) => ({ ...p, provider: e.target.value }))}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-xl bg-white"
                                        >
                                            <option value="intune">Intune</option>
                                            <option value="jamf">Jamf</option>
                                            <option value="kandji">Kandji</option>
                                            <option value="workspace_one">Workspace ONE</option>
                                            <option value="custom_mdm">Custom MDM</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block font-semibold text-[#5B6573] mb-1">User ID (optional)</label>
                                        <input
                                            type="number"
                                            value={mdmForm.userId}
                                            onChange={(e) => setMdmForm((p) => ({ ...p, userId: e.target.value }))}
                                            placeholder="e.g. 12"
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-xl"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block font-semibold text-[#5B6573] mb-1">Device Name</label>
                                    <input
                                        type="text"
                                        value={mdmForm.deviceName}
                                        onChange={(e) => setMdmForm((p) => ({ ...p, deviceName: e.target.value }))}
                                        placeholder="MacBook Pro Finance-01"
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-xl"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-2 pt-1">
                                    <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={mdmForm.isManaged}
                                            onChange={(e) => setMdmForm((p) => ({ ...p, isManaged: e.target.checked }))}
                                            className="accent-[#2878C7]"
                                        />
                                        <span>MDM Managed</span>
                                    </label>
                                    <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={mdmForm.isCompliant}
                                            onChange={(e) => setMdmForm((p) => ({ ...p, isCompliant: e.target.checked }))}
                                            className="accent-[#2878C7]"
                                        />
                                        <span>Compliant</span>
                                    </label>
                                    <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={mdmForm.diskEncrypted}
                                            onChange={(e) => setMdmForm((p) => ({ ...p, diskEncrypted: e.target.checked }))}
                                            className="accent-[#2878C7]"
                                        />
                                        <span>Disk Encrypted</span>
                                    </label>
                                    <label className="inline-flex items-center gap-2 cursor-pointer text-rose-700">
                                        <input
                                            type="checkbox"
                                            checked={mdmForm.compromisedFlag}
                                            onChange={(e) => setMdmForm((p) => ({ ...p, compromisedFlag: e.target.checked }))}
                                            className="accent-rose-600"
                                        />
                                        <span>Compromised</span>
                                    </label>
                                </div>
                                <button
                                    type="submit"
                                    disabled={syncingMdm || !canUpdate}
                                    className="w-full py-2.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] disabled:opacity-50 text-white font-bold cursor-pointer"
                                >
                                    {syncingMdm ? "Syncing..." : "Sync MDM Posture"}
                                </button>
                            </form>
                        </section>
                    </div>
                </div>
            )}
        </div>
    );
}
