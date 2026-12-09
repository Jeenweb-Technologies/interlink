import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { ArrowLeft, CheckCircle2, XCircle, ClipboardCheck, Plus, ShieldAlert } from "lucide-react";
import {
    listAccessRequests,
    decideAccessRequest,
    listAccessReviews,
    createAccessReviewCampaign,
    getAccessReviewItems,
    decideAccessReviewItem
} from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import {
    ClassificationBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";

export default function AccessRequestsPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canManageReviews = isAdmin || hasPermission("document_policies", "read");

    const [tab, setTab] = useState("incoming"); // incoming | outgoing | reviews
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [incoming, setIncoming] = useState([]);
    const [outgoing, setOutgoing] = useState([]);
    const [campaigns, setCampaigns] = useState([]);
    const [selectedReviewId, setSelectedReviewId] = useState(null);
    const [reviewItems, setReviewItems] = useState([]);
    const [newCampaignName, setNewCampaignName] = useState("");

    const loadAll = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const reqRes = await listAccessRequests();
            setIncoming(reqRes.data?.incoming || []);
            setOutgoing(reqRes.data?.outgoing || []);

            if (canManageReviews) {
                const revRes = await listAccessReviews();
                setCampaigns(revRes.data?.campaigns || []);
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load access requests.");
            }
        } finally {
            setLoading(false);
        }
    }, [canManageReviews]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadAll();
        }, 0);
        return () => clearTimeout(t);
    }, [loadAll]);

    const handleDecision = async (reqId, decision) => {
        try {
            await decideAccessRequest(reqId, { decision });
            toast.success(`Request ${decision === "approve" ? "approved" : "denied"}.`);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Decision failed.");
        }
    };

    const handleCreateCampaign = async (e) => {
        e.preventDefault();
        if (!newCampaignName.trim()) return;
        try {
            await createAccessReviewCampaign({ campaignName: newCampaignName.trim() });
            toast.success("Periodic access review campaign created.");
            setNewCampaignName("");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create review campaign.");
        }
    };

    const openReviewItems = async (reviewId) => {
        try {
            setSelectedReviewId(reviewId);
            const res = await getAccessReviewItems(reviewId);
            setReviewItems(res.data?.items || []);
        } catch {
            toast.error("Failed to load review items.");
        }
    };

    const handleReviewItemDecision = async (itemId, decision) => {
        try {
            await decideAccessReviewItem(itemId, { decision });
            toast.success(decision === "revoke" ? "Access revoked immediately." : "Access confirmed.");
            openReviewItems(selectedReviewId);
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to record review decision.");
        }
    };

    if (permissionDenied) {
        return <DocPermissionDeniedState onBack={() => navigate("/documents")} />;
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="DOC-12">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to Document Center
                    </button>
                    <h1 className="text-lg font-bold text-[#17212F]">Sharing &amp; Access Requests</h1>
                </div>

                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => navigate("/workflows/inbox?process_type=ACCESS_REQUEST")}
                        className="px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17365D] cursor-pointer"
                    >
                        Open in Central Approvals
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab("incoming")}
                        className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            tab === "incoming" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                        }`}
                    >
                        Approvals ({incoming.filter((r) => r.status === "pending").length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab("outgoing")}
                        className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                            tab === "outgoing" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                        }`}
                    >
                        My Requests ({outgoing.length})
                    </button>
                    {canManageReviews && (
                        <button
                            type="button"
                            onClick={() => setTab("reviews")}
                            className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                                tab === "reviews" ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                            }`}
                        >
                            Access Reviews ({campaigns.length})
                        </button>
                    )}
                </div>
            </div>

            {error ? (
                <DocErrorState message={error} onRetry={loadAll} />
            ) : loading ? (
                <DocLoadingSkeleton count={3} />
            ) : tab === "incoming" ? (
                incoming.length === 0 ? (
                    <DocEmptyState
                        title="No Incoming Access Requests"
                        description="Requests from employees seeking access to your restricted documents will appear here."
                    />
                ) : (
                    <div className="space-y-3">
                        {incoming.map((r) => (
                            <div key={r.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-bold text-[#17212F]">{r.document_title}</span>
                                        <ClassificationBadge level={r.classification_key} />
                                        <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-[#17212F]">
                                            {r.status}
                                        </span>
                                    </div>
                                    <p className="text-xs text-[#5B6573]">
                                        Requester: <strong>{r.requester_name}</strong> ({r.requester_email}) • {r.doc_code}
                                    </p>
                                    <p className="text-xs text-[#17212F] bg-[#F6F8FB] p-2 rounded-xl border border-[#E2E8F0]">
                                        "{r.justification}"
                                    </p>
                                </div>
                                {r.status === "pending" && (
                                    <div className="flex items-center gap-2 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => handleDecision(r.id, "approve")}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDecision(r.id, "deny")}
                                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                                        >
                                            <XCircle className="w-3.5 h-3.5" /> Deny
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )
            ) : tab === "outgoing" ? (
                outgoing.length === 0 ? (
                    <DocEmptyState
                        title="No Outgoing Requests"
                        description="When you request access to a restricted document, its approval status will show here."
                    />
                ) : (
                    <div className="space-y-3">
                        {outgoing.map((r) => (
                            <div key={r.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="text-sm font-bold text-[#17212F]">{r.document_title}</span>
                                        <ClassificationBadge level={r.classification_key} />
                                    </div>
                                    <p className="text-xs text-[#5B6573]">Owner: {r.owner_name} • Justification: {r.justification}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold uppercase px-2.5 py-1 rounded-full bg-[#F6F8FB] border border-[#E2E8F0] text-[#17212F]">
                                        {r.status}
                                    </span>
                                    {r.status === "approved" && (
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/documents/${r.document_id}`)}
                                            className="px-3 py-1.5 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                                        >
                                            Open
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )
            ) : (
                <div className="space-y-4">
                    <form onSubmit={handleCreateCampaign} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col sm:flex-row gap-2">
                        <input
                            type="text"
                            required
                            value={newCampaignName}
                            onChange={(e) => setNewCampaignName(e.target.value)}
                            placeholder="New periodic review campaign (e.g. Q4 Restricted Document Access Audit)"
                            className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <button
                            type="submit"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" /> Start Access Review
                        </button>
                    </form>

                    {campaigns.length === 0 ? (
                        <DocEmptyState
                            title="No Periodic Access Review Campaigns"
                            description="Start an access review campaign to audit and revoke stale document permissions."
                            icon={ClipboardCheck}
                        />
                    ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                            <div className="lg:col-span-5 space-y-2">
                                {campaigns.map((c) => (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => openReviewItems(c.id)}
                                        className={`w-full text-left p-4 rounded-2xl border cursor-pointer ${
                                            selectedReviewId === c.id
                                                ? "bg-blue-50 border-[#2878C7]"
                                                : "bg-white border-[#E2E8F0]"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-[#17212F]">{c.campaign_name}</span>
                                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100">{c.status}</span>
                                        </div>
                                        <p className="text-[11px] text-[#5B6573] mt-1">
                                            Pending: {c.pending_items} / {c.total_items} grants
                                        </p>
                                    </button>
                                ))}
                            </div>

                            <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                                {!selectedReviewId ? (
                                    <p className="text-xs text-[#5B6573]">Select a campaign to review individual document grants.</p>
                                ) : reviewItems.length === 0 ? (
                                    <p className="text-xs text-[#5B6573]">No active permission grants captured in this campaign.</p>
                                ) : (
                                    reviewItems.map((it) => (
                                        <div key={it.id} className="p-3 rounded-xl border border-[#E2E8F0] flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-bold text-[#17212F] truncate">{it.document_title}</span>
                                                    <ClassificationBadge level={it.classification_key} />
                                                </div>
                                                <p className="text-[11px] text-[#5B6573]">
                                                    Principal: {it.user_name || it.department_name || it.team_name || it.project_name || `${it.principal_type} #${it.principal_id}`} • Decision: <strong>{it.decision}</strong>
                                                </p>
                                            </div>
                                            {it.decision === "pending" && (
                                                <div className="flex gap-1.5 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReviewItemDecision(it.id, "keep")}
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold cursor-pointer"
                                                    >
                                                        Keep
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReviewItemDecision(it.id, "revoke")}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer"
                                                    >
                                                        <ShieldAlert className="w-3 h-3" /> Revoke
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
