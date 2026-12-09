import { useState, useEffect, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    ArrowLeft,
    CheckCircle2,
    XCircle,
    MessageSquareWarning,
    UserPlus,
    RotateCcw,
    ShieldAlert,
    Clock,
    GitBranch,
    History,
    ExternalLink,
    ChevronDown
} from "lucide-react";
import {
    getWorkflowInstanceDetail,
    getWorkflowMeta,
    approveWorkflowTask,
    rejectWorkflowTask,
    requestWorkflowChanges,
    reassignWorkflowTask,
    resubmitWorkflowInstance
} from "../../api/workflowApi";
import {
    APPROVER_SOURCE_LABEL_MAP,
    getSourceEntityRoute
} from "../../components/workflows/workflowTokens";
import {
    ProcessBadge,
    WorkflowStatusBadge,
    WorkflowLoadingSkeleton,
    WorkflowErrorState,
    WorkflowPermissionDenied,
    WorkflowSuccessBanner,
    WorkflowNavHeader
} from "../../components/workflows/workflowUi";

const AUDIT_ACTION_LABELS = {
    TRIGGERED: "Submitted",
    STEP_ACTIVATED: "Stage Started",
    APPROVED: "Approved",
    REJECTED: "Rejected",
    CHANGES_REQUESTED: "Changes Requested",
    RESUBMITTED: "Resubmitted",
    DELEGATED: "Backed Up",
    REASSIGNED: "Transferred",
    ESCALATED: "Escalated",
    SOD_BLOCKED: "Conflict Blocked",
    LIMIT_EXCEEDED: "Limit Exceeded",
    COMPLETED: "Completed",
    CANCELLED: "Cancelled"
};

const formatExecutionLabel = (mode, rule) => {
    if (mode === "PARALLEL") {
        return rule === "ANY" ? "Parallel · Any 1 approves" : "Parallel · All must approve";
    }
    return "In order";
};

export default function WorkflowRequestDetailPage() {
    const { id } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [successMsg, setSuccessMsg] = useState("");

    const [instance, setInstance] = useState(null);
    const [steps, setSteps] = useState([]);
    const [auditLogs, setAuditLogs] = useState([]);
    const [actionGuard, setActionGuard] = useState({});
    const [users, setUsers] = useState([]);

    const [comment, setComment] = useState("");
    const [reassignUserId, setReassignUserId] = useState("");
    const [showReassign, setShowReassign] = useState(false);
    const [showActivity, setShowActivity] = useState(true);
    const [acting, setActing] = useState(false);

    const loadDetail = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const [detailRes, metaRes] = await Promise.all([
                getWorkflowInstanceDetail(id),
                getWorkflowMeta().catch(() => ({ data: { data: { users: [] } } }))
            ]);
            setInstance(detailRes.data?.instance || null);
            setSteps(detailRes.data?.steps || []);
            setAuditLogs(detailRes.data?.auditLogs || []);
            setActionGuard(detailRes.data?.actionGuard || {});
            setUsers(metaRes.data?.data?.users || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load workflow request.");
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        const t = setTimeout(() => loadDetail(), 0);
        return () => clearTimeout(t);
    }, [loadDetail]);

    const runAction = async (mode) => {
        if (!actionGuard.activeTaskId && mode !== "RESUBMIT") return;
        if ((mode === "REJECT" || mode === "REQUEST_CHANGES") && !comment.trim()) {
            toast.error("Please add a comment explaining your decision.");
            return;
        }
        if (mode === "REASSIGN" && !reassignUserId) {
            toast.error("Select a colleague to reassign this task to.");
            return;
        }

        try {
            setActing(true);
            if (mode === "APPROVE") {
                await approveWorkflowTask(instance.id, actionGuard.activeTaskId, comment);
                setSuccessMsg("Approval recorded.");
            } else if (mode === "REJECT") {
                await rejectWorkflowTask(instance.id, actionGuard.activeTaskId, comment);
                setSuccessMsg("Request rejected.");
            } else if (mode === "REQUEST_CHANGES") {
                await requestWorkflowChanges(instance.id, actionGuard.activeTaskId, comment);
                setSuccessMsg("Changes requested from requester.");
            } else if (mode === "REASSIGN") {
                await reassignWorkflowTask(instance.id, actionGuard.activeTaskId, Number(reassignUserId), comment);
                setSuccessMsg("Task reassigned.");
                setShowReassign(false);
            } else if (mode === "RESUBMIT") {
                await resubmitWorkflowInstance(instance.id, { comment });
                setSuccessMsg("Request resubmitted under pinned workflow version.");
            }
            toast.success("Action completed.");
            setComment("");
            loadDetail();
        } catch (err) {
            toast.error(err.response?.data?.message || "Workflow action failed.");
        } finally {
            setActing(false);
        }
    };

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/workflows/inbox")} />;
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-03">
            <WorkflowNavHeader
                title={instance ? `${instance.instance_code} — ${instance.request_title}` : "Request Details"}
                subtitle="Check where this request stands and take action."
                activePath={`/workflows/requests/${id}`}
                onNavigate={navigate}
                rightSlot={
                    <div className="flex items-center gap-2">
                        {instance && getSourceEntityRoute(instance.source_entity_type, instance.source_entity_id) && (
                            <button
                                type="button"
                                onClick={() =>
                                    navigate(getSourceEntityRoute(instance.source_entity_type, instance.source_entity_id).path)
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#2878C7]/30 bg-blue-50/50 text-xs font-bold text-[#17365D] hover:bg-blue-50 cursor-pointer"
                            >
                                <ExternalLink className="w-3.5 h-3.5 text-[#2878C7]" />
                                {getSourceEntityRoute(instance.source_entity_type, instance.source_entity_id).label}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => navigate("/workflows/inbox")}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-bold text-[#17212F] hover:bg-slate-50 cursor-pointer"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Back to Approvals
                        </button>
                    </div>
                }
            />

            <WorkflowSuccessBanner message={successMsg} onDismiss={() => setSuccessMsg("")} />

            {loading ? (
                <WorkflowLoadingSkeleton count={3} />
            ) : error || !instance ? (
                <WorkflowErrorState message={error || "Request not found."} onRetry={loadDetail} />
            ) : (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    {/* Left 2 Columns: Visual Flowchart + Decision Bar */}
                    <div className="xl:col-span-2 space-y-4">
                        {/* Request Summary Card */}
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <ProcessBadge processType={instance.process_type} />
                                    <WorkflowStatusBadge status={instance.status} />
                                </div>
                                <span className="text-[11px] text-[#5B6573]">
                                    Rule: <strong className="text-[#17212F]">{instance.workflow_name}</strong> (v{instance.version_number})
                                </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F6F8FB] rounded-xl border border-[#E2E8F0] p-3.5 text-xs">
                                <div>
                                    <div className="text-[#5B6573]">Submitted by</div>
                                    <div className="font-bold text-[#17212F] mt-0.5">{instance.requester_name}</div>
                                </div>
                                <div>
                                    <div className="text-[#5B6573]">Department</div>
                                    <div className="font-bold text-[#17212F] mt-0.5">{instance.department_name || "—"}</div>
                                </div>
                                <div>
                                    <div className="text-[#5B6573]">Amount / Hours</div>
                                    <div className="font-bold text-[#17212F] mt-0.5">
                                        {instance.request_amount !== null && instance.request_amount !== undefined
                                            ? `${instance.currency} ${Number(instance.request_amount).toLocaleString()}`
                                            : instance.request_quantity !== null && instance.request_quantity !== undefined
                                            ? `${instance.request_quantity} ${instance.currency}`
                                            : "—"}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[#5B6573]">Submitted on</div>
                                    <div className="font-bold text-[#17212F] mt-0.5">
                                        {instance.started_at ? new Date(instance.started_at).toLocaleDateString() : "—"}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Approval Progress */}
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                            <div className="flex items-center gap-2">
                                <GitBranch className="w-4 h-4 text-[#2878C7]" />
                                <h2 className="text-sm font-bold text-[#17212F]">Approval Progress</h2>
                            </div>

                            {/* At-a-Glance Horizontal Stepper */}
                            {steps.length > 0 && (
                                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                                    {steps.map((st, idx) => (
                                        <div key={st.id} className="flex items-center gap-2 shrink-0">
                                            <div
                                                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                                                    st.status === "COMPLETED"
                                                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                                        : st.status === "ACTIVE"
                                                        ? "bg-blue-50 border-[#2878C7] text-[#17365D]"
                                                        : st.status === "REJECTED"
                                                        ? "bg-rose-50 border-rose-200 text-rose-700"
                                                        : "bg-[#F6F8FB] border-[#E2E8F0] text-[#5B6573]"
                                                }`}
                                            >
                                                <span className="font-bold">{st.step_order}.</span>
                                                <span>{st.step_name}</span>
                                            </div>
                                            {idx < steps.length - 1 && (
                                                <span className="text-[#5B6573] text-xs font-bold">→</span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="space-y-4">
                                {steps.map((step, sIdx) => (
                                    <div key={step.id} className="relative">
                                        <div
                                            className={`rounded-2xl border p-4 space-y-3 ${
                                                step.status === "ACTIVE"
                                                    ? "border-[#2878C7] bg-blue-50/30"
                                                    : step.status === "COMPLETED"
                                                    ? "border-emerald-200 bg-emerald-50/20"
                                                    : "border-[#E2E8F0] bg-[#F6F8FB]/50"
                                            }`}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="w-6 h-6 rounded-full bg-[#17365D] text-white text-xs font-bold flex items-center justify-center">
                                                        {step.step_order}
                                                    </span>
                                                    <span className="text-sm font-bold text-[#17212F]">{step.step_name}</span>
                                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[#5B6573]">
                                                        {formatExecutionLabel(step.execution_mode, step.completion_rule)}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {step.sla_hours && (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B6573]">
                                                            <Clock className="w-3 h-3" />
                                                            {step.sla_hours}h target
                                                        </span>
                                                    )}
                                                    <WorkflowStatusBadge status={step.status} />
                                                </div>
                                            </div>

                                            {/* Branch Tasks Grid (side-by-side for parallel approvals) */}
                                            <div className={`grid gap-2.5 ${step.tasks.length > 1 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
                                                {step.tasks.length === 0 ? (
                                                    <div className="text-xs text-[#5B6573] italic">
                                                        Waiting for previous step to finish.
                                                    </div>
                                                ) : (
                                                    step.tasks.map((task) => (
                                                        <div
                                                            key={task.id}
                                                            className="bg-white rounded-xl border border-[#E2E8F0] p-3 flex flex-col justify-between gap-2"
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div>
                                                                    <div className="text-xs font-bold text-[#17212F]">
                                                                        {task.assigned_user_name || task.assigned_role_name || APPROVER_SOURCE_LABEL_MAP[task.approver_source_type] || task.approver_source_type}
                                                                    </div>
                                                                    <div className="text-[11px] text-[#5B6573]">
                                                                        {APPROVER_SOURCE_LABEL_MAP[task.approver_source_type] || task.approver_source_type.replace(/_/g, " ")}
                                                                        {task.delegated_from_name && (
                                                                            <span className="text-indigo-700 font-semibold">
                                                                                {" "}· Covering for {task.delegated_from_name}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                <WorkflowStatusBadge status={task.status} />
                                                            </div>
                                                            {task.decision_comment && (
                                                                <div className="text-[11px] bg-[#F6F8FB] rounded-lg px-2.5 py-1.5 text-[#17212F] border border-[#E2E8F0]">
                                                                    “{task.decision_comment}”
                                                                </div>
                                                            )}
                                                            {task.acted_at && (
                                                                <div className="text-[10px] text-[#5B6573]">
                                                                    Acted by {task.acted_by_name || "User"} on {new Date(task.acted_at).toLocaleString()}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))
                                                )}
                                            </div>
                                        </div>

                                        {sIdx < steps.length - 1 && (
                                            <div className="flex justify-center py-1">
                                                <div className="w-0.5 h-4 bg-[#E2E8F0]" />
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Contextual Decision / Resubmit Bar */}
                        {(actionGuard.hasPendingTask || actionGuard.canResubmit) && (
                            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4">
                                <h2 className="text-sm font-bold text-[#17212F]">
                                    {actionGuard.canResubmit ? "Resubmit Request" : "Take Action"}
                                </h2>

                                {(actionGuard.sodBlockReason || actionGuard.limitBlockReason) && (
                                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5 text-xs text-amber-800">
                                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                                        <div className="space-y-1">
                                            {actionGuard.sodBlockReason && <div className="font-semibold">{actionGuard.sodBlockReason}</div>}
                                            {actionGuard.limitBlockReason && <div className="font-semibold">{actionGuard.limitBlockReason}</div>}
                                        </div>
                                    </div>
                                )}

                                <textarea
                                    rows={3}
                                    value={comment}
                                    onChange={(e) => setComment(e.target.value)}
                                    placeholder="Add review notes, rejection reason, or change instructions..."
                                    className="w-full rounded-xl border border-[#E2E8F0] p-3 text-xs text-[#17212F] focus:outline-none focus:border-[#2878C7]"
                                />

                                <div className="flex flex-wrap items-center gap-2">
                                    {actionGuard.hasPendingTask && (
                                        <>
                                            <button
                                                type="button"
                                                disabled={!actionGuard.canApprove || acting}
                                                onClick={() => runAction("APPROVE")}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                                            >
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                Approve
                                            </button>
                                            <button
                                                type="button"
                                                disabled={!actionGuard.canRequestChanges || acting}
                                                onClick={() => runAction("REQUEST_CHANGES")}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold disabled:opacity-40 cursor-pointer"
                                            >
                                                <MessageSquareWarning className="w-3.5 h-3.5" />
                                                Request Changes
                                            </button>
                                            <button
                                                type="button"
                                                disabled={!actionGuard.canReject || acting}
                                                onClick={() => runAction("REJECT")}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold disabled:opacity-40 cursor-pointer"
                                            >
                                                <XCircle className="w-3.5 h-3.5" />
                                                Reject
                                            </button>
                                            <button
                                                type="button"
                                                disabled={!actionGuard.canReassign || acting}
                                                onClick={() => setShowReassign((v) => !v)}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] hover:bg-slate-200/70 text-[#17212F] text-xs font-bold disabled:opacity-40 cursor-pointer"
                                            >
                                                <UserPlus className="w-3.5 h-3.5" />
                                                Reassign
                                            </button>
                                        </>
                                    )}

                                    {actionGuard.canResubmit && (
                                        <button
                                            type="button"
                                            disabled={acting}
                                            onClick={() => runAction("RESUBMIT")}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                                        >
                                            <RotateCcw className="w-3.5 h-3.5" />
                                            Resubmit Request
                                        </button>
                                    )}
                                </div>

                                {showReassign && (
                                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
                                        <select
                                            value={reassignUserId}
                                            onChange={(e) => setReassignUserId(e.target.value)}
                                            className="px-3 py-2 rounded-xl border border-[#E2E8F0] text-xs text-[#17212F] min-w-[220px]"
                                        >
                                            <option value="">Select new approver...</option>
                                            {users.map((u) => (
                                                <option key={u.id} value={u.id}>
                                                    {u.name} ({u.designation || u.email})
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            disabled={acting}
                                            onClick={() => runAction("REASSIGN")}
                                            className="px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                        >
                                            Confirm Reassign
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Right Column: Activity Log */}
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-4 h-fit">
                        <button
                            type="button"
                            onClick={() => setShowActivity((v) => !v)}
                            className="w-full flex items-center justify-between gap-2 cursor-pointer"
                        >
                            <span className="flex items-center gap-2">
                                <History className="w-4 h-4 text-[#2878C7]" />
                                <h2 className="text-sm font-bold text-[#17212F]">Activity Log ({auditLogs.length})</h2>
                            </span>
                            <ChevronDown className={`w-4 h-4 text-[#5B6573] transition-transform ${showActivity ? "rotate-180" : ""}`} />
                        </button>

                        {showActivity && (
                            <div className="space-y-3">
                                {auditLogs.map((log) => (
                                    <div key={log.id} className="border-l-2 border-[#2878C7]/40 pl-3 py-0.5 space-y-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-bold text-[#17365D]">
                                                {AUDIT_ACTION_LABELS[log.action_type] || log.action_type.replace(/_/g, " ")}
                                            </span>
                                            <span className="text-[10px] text-[#5B6573]">
                                                {new Date(log.created_at).toLocaleString()}
                                            </span>
                                        </div>
                                        <div className="text-xs text-[#17212F]">
                                            {log.actor_name || "System"}
                                            {log.on_behalf_of_name && (
                                                <span className="text-indigo-700 font-semibold"> (covering for {log.on_behalf_of_name})</span>
                                            )}
                                        </div>
                                        {log.comment && (
                                            <div className="text-[11px] text-[#5B6573]">{log.comment}</div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
