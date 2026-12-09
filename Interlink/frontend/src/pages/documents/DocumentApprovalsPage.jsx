import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, CheckCircle2, XCircle, MessageSquareWarning, Eye } from "lucide-react";
import { listDocumentApprovals, decideDocumentApproval } from "../../api/documentApi";
import {
    ClassificationBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

export default function DocumentApprovalsPage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);
    const [workflows, setWorkflows] = useState([]);
    const [filter, setFilter] = useState("pending"); // pending | all
    const [noteMap, setNoteMap] = useState({});

    const loadWorkflows = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await listDocumentApprovals();
            setWorkflows(res.data?.workflows || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load approval center.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const t = setTimeout(() => {
            loadWorkflows();
        }, 0);
        return () => clearTimeout(t);
    }, [loadWorkflows]);

    const handleDecision = async (workflowId, decision) => {
        try {
            await decideDocumentApproval(workflowId, {
                decision,
                decisionNote: noteMap[workflowId] || ""
            });
            toast.success(`Decision recorded: ${decision.replace("_", " ")}`);
            loadWorkflows();
        } catch (err) {
            toast.error(err.response?.data?.message || "Decision failed.");
        }
    };

    if (permissionDenied) {
        return <DocPermissionDeniedState onBack={() => navigate("/documents")} />;
    }

    const visible = filter === "pending" ? workflows.filter((w) => w.status === "pending") : workflows;

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="DOC-10">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to Document Center
                    </button>
                    <h1 className="text-lg font-bold text-[#17212F]">Document Approvals</h1>
                </div>

                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/workflows/inbox?process_type=DOCUMENT_REVIEW")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17365D] cursor-pointer"
                    >
                        Open in Central Approvals
                    </button>
                    <button
                        type="button"
                        onClick={() => setFilter("pending")}
                        className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            filter === "pending" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                        }`}
                    >
                        Pending ({workflows.filter((w) => w.status === "pending").length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setFilter("all")}
                        className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            filter === "all" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                        }`}
                    >
                        All ({workflows.length})
                    </button>
                </div>
            </div>

            {error ? (
                <DocErrorState message={error} onRetry={loadWorkflows} />
            ) : loading ? (
                <DocLoadingSkeleton count={3} />
            ) : visible.length === 0 ? (
                <DocEmptyState
                    title="No Approvals Found"
                    description="Documents submitted for multi-stage review will appear in this queue."
                />
            ) : (
                <div className="space-y-3">
                    {visible.map((wf) => (
                        <div key={wf.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h2 className="text-sm font-bold text-[#17212F]">{wf.document_title}</h2>
                                        <ClassificationBadge level={wf.classification_key} />
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-[#17212F]">
                                            {wf.status}
                                        </span>
                                    </div>
                                    <p className="text-xs text-[#5B6573]">
                                        {wf.doc_code} • Submitted by <strong>{wf.submitted_by_name}</strong> • Stage {wf.current_step} of {wf.total_steps}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => navigate(`/documents/${wf.document_id}/view`)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] hover:border-[#2878C7] text-xs font-bold text-[#17365D] cursor-pointer shrink-0"
                                >
                                    <Eye className="w-3.5 h-3.5 text-[#2878C7]" /> Open Secure Viewer
                                </button>
                            </div>

                            {/* Multi-stage Stepper */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                {(wf.steps || []).map((st) => (
                                    <div
                                        key={st.id}
                                        className={`p-3 rounded-xl border text-xs ${
                                            st.step_order === wf.current_step && wf.status === "pending"
                                                ? "border-[#2878C7] bg-blue-50/50"
                                                : "border-[#E2E8F0] bg-[#F6F8FB]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between font-bold text-[#17212F]">
                                            <span>{st.step_label || `Stage ${st.step_order}`}</span>
                                            <span className="uppercase text-[10px]">{st.status}</span>
                                        </div>
                                        <div className="text-[11px] text-[#5B6573] mt-0.5">
                                            Approver: {st.approver_name || `User #${st.approver_id}`}
                                        </div>
                                        {st.decision_note && (
                                            <div className="text-[11px] text-[#17212F] mt-1 italic">&ldquo;{st.decision_note}&rdquo;</div>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {wf.status === "pending" && (
                                <div className="pt-2 border-t border-[#E2E8F0] flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
                                    <input
                                        type="text"
                                        value={noteMap[wf.id] || ""}
                                        onChange={(e) => setNoteMap((m) => ({ ...m, [wf.id]: e.target.value }))}
                                        placeholder="Optional review note or reason..."
                                        className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                    />
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleDecision(wf.id, "approved")}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve Stage
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDecision(wf.id, "changes_requested")}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
                                        >
                                            <MessageSquareWarning className="w-3.5 h-3.5" /> Request Changes
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDecision(wf.id, "rejected")}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                                        >
                                            <XCircle className="w-3.5 h-3.5" /> Reject
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
