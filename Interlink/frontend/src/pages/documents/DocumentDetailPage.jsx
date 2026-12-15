import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { io as socketIoClient } from "socket.io-client";
import toast from "react-hot-toast";
import {
    ArrowLeft,
    Download,
    Archive,
    Trash2,
    RotateCcw,
    Save,
    ShieldCheck,
    User,
    Calendar,
    HardDrive,
    Share2,
    KeyRound,
    Send,
    Eye,
    Scale,
    CheckSquare,
    X
} from "lucide-react";
import {
    getDocumentDetail,
    updateDocumentMetadata,
    archiveDocument,
    trashDocument,
    restoreDocument,
    purgeDocument,
    fetchDocumentStreamBlob,
    requestDocumentMfa,
    verifyDocumentMfa,
    submitAccessRequest,
    getPrincipalDirectory,
    submitDocumentApproval,
    listRetentionPolicies,
    assignDocumentRetention
} from "../../api/documentApi";
import DocumentPreviewPane from "../../components/documents/DocumentPreviewPane";
import DocumentPermissionsMatrix from "../../components/documents/DocumentPermissionsMatrix";
import DocumentShareDialog from "../../components/documents/DocumentShareDialog";
import VersionHistoryPanel from "../../components/documents/VersionHistoryPanel";
import DocumentCommentsPanel from "../../components/documents/DocumentCommentsPanel";
import {
    ClassificationBadge,
    PriorityBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";
import { CLASSIFICATION_CONFIG, formatBytes } from "../../components/documents/docTokens";

const getSocketBaseUrl = () => {
    if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "");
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

export default function DocumentDetailPage() {
    const { id } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [deniedState, setDeniedState] = useState(null); // { code, message, meta }
    const [doc, setDoc] = useState(null);
    const [permissions, setPermissions] = useState({});
    const [policy, setPolicy] = useState(null);

    const [activeTab, setActiveTab] = useState("overview"); // overview | permissions | versions | comments
    const [showShareModal, setShowShareModal] = useState(false);
    const [showApprovalModal, setShowApprovalModal] = useState(false);
    const [approverUsers, setApproverUsers] = useState([]);
    const [selectedApprovers, setSelectedApprovers] = useState([]);
    const [approvalNotes, setApprovalNotes] = useState("");
    const [retentionPolicies, setRetentionPolicies] = useState([]);
    const [selectedPolicyId, setSelectedPolicyId] = useState("");
    const [saving, setSaving] = useState(false);

    // MFA challenge state
    const [otpSent, setOtpSent] = useState(false);
    const [otpCode, setOtpCode] = useState("");

    // Access request state (DOC-12)
    const [reqJustification, setReqJustification] = useState("");
    const [reqPerms, setReqPerms] = useState(["view"]);
    const [reqSent, setReqSent] = useState(false);

    const [form, setForm] = useState({
        title: "",
        description: "",
        classificationKey: "internal",
        priority: "medium",
        labelsText: ""
    });

    const loadDetail = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setDeniedState(null);
            const res = await getDocumentDetail(id);
            const item = res.data?.document || null;
            setDoc(item);
            setPermissions(res.data?.permissions || {});
            setPolicy(res.data?.policy || null);
            if (item) {
                setSelectedPolicyId(item.retention_policy_id ? String(item.retention_policy_id) : "");
                setForm({
                    title: item.title || "",
                    description: item.description || "",
                    classificationKey: item.classification_key || "internal",
                    priority: item.priority || "medium",
                    labelsText: (item.labels || []).join(", ")
                });
                listRetentionPolicies()
                    .then((rp) => setRetentionPolicies(rp.data?.policies || []))
                    .catch(() => {});
            }
        } catch (err) {
            if (err.response?.status === 403) {
                const d = err.response?.data || {};
                setDoc(null);
                setDeniedState({
                    code: d.code || "PERMISSION_DENIED",
                    message: d.message || "Access denied.",
                    meta: d.documentPreviewMeta || null
                });
            } else if (err.response?.status === 404) {
                setDoc(null);
            } else {
                setError(err.response?.data?.message || "Unable to load document details.");
            }
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadDetail();
        }, 0);
        return () => clearTimeout(t);
    }, [loadDetail]);

    // Real-time immediate permission revocation listener
    useEffect(() => {
        const token = localStorage.getItem("token");
        if (!token) return;
        const sock = socketIoClient(getSocketBaseUrl(), {
            path: import.meta.env.VITE_SOCKET_PATH || "/api/socket.io",
            auth: { token },
            withCredentials: true,
            transports: ["polling", "websocket"]
        });
        sock.on("doc_access_revoked", (payload) => {
            if (Number(payload.documentId) === Number(id)) {
                setDoc(null);
                setPermissions({});
                setDeniedState({
                    code: "ACCESS_REQUEST_REQUIRED",
                    message: "Your permission to this document was just revoked.",
                    meta: null
                });
                toast.error("Access to this document was revoked.");
            }
        });
        return () => sock.disconnect();
    }, [id]);

    const handleSaveMetadata = async (e) => {
        e.preventDefault();
        try {
            setSaving(true);
            const res = await updateDocumentMetadata(id, {
                title: form.title,
                description: form.description,
                classificationKey: form.classificationKey,
                priority: form.priority,
                labels: form.labelsText.split(",").map((s) => s.trim()).filter(Boolean)
            });
            setDoc(res.data?.document || doc);
            toast.success("Metadata updated.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update metadata.");
        } finally {
            setSaving(false);
        }
    };

    const handleDownload = async () => {
        if (!doc) return;
        try {
            const res = await fetchDocumentStreamBlob(doc.id, "download");
            const url = URL.createObjectURL(res.data);
            const a = document.createElement("a");
            a.href = url;
            a.download = doc.original_filename || doc.title;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err) {
            toast.error(err.response?.data?.message || "Download blocked by policy.");
        }
    };

    const handleSubmitAccessRequest = async (e) => {
        e.preventDefault();
        try {
            await submitAccessRequest(id, {
                requestedPermissions: reqPerms,
                justification: reqJustification
            });
            setReqSent(true);
            toast.success("Access request sent to document owner.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit access request.");
        }
    };

    if (deniedState?.code === "MFA_REQUIRED") {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center">
                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 w-full max-w-md space-y-4">
                    <div className="flex items-center gap-2 text-[#17365D]">
                        <KeyRound className="w-5 h-5 text-[#2878C7]" />
                        <h2 className="text-base font-bold">MFA Re-Authentication Required</h2>
                    </div>
                    <p className="text-xs text-[#5B6573]">{deniedState.message}</p>
                    {!otpSent ? (
                        <button
                            type="button"
                            onClick={async () => {
                                const res = await requestDocumentMfa(id, "doc_view");
                                setOtpSent(true);
                                toast.success(res.data?.message || "OTP dispatched.");
                            }}
                            className="w-full py-2 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                        >
                            Send OTP to My Email
                        </button>
                    ) : (
                        <form
                            onSubmit={async (e) => {
                                e.preventDefault();
                                try {
                                    await verifyDocumentMfa(id, otpCode);
                                    toast.success("MFA verified.");
                                    loadDetail();
                                } catch (err) {
                                    toast.error(err.response?.data?.message || "Invalid OTP.");
                                }
                            }}
                            className="space-y-3"
                        >
                            <input
                                type="text"
                                required
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value)}
                                placeholder="Enter 6-digit verification code"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                            <button type="submit" className="w-full py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Verify &amp; Open Document
                            </button>
                        </form>
                    )}
                </div>
            </div>
        );
    }

    if (deniedState?.code === "ACCESS_REQUEST_REQUIRED") {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center" data-screen-id="DOC-12">
                <div className="bg-white rounded-2xl border border-amber-200 p-6 w-full max-w-lg space-y-4">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#17365D] text-white">DOC-12</span>
                        <button type="button" onClick={() => navigate("/documents")} className="text-xs font-bold text-[#2878C7] cursor-pointer">
                            Back to Document Center
                        </button>
                    </div>
                    <div>
                        <h2 className="text-base font-bold text-[#17212F]">Restricted Document — Request Access</h2>
                        <p className="text-xs text-[#5B6573] mt-1">{deniedState.message}</p>
                        {deniedState.meta && (
                            <div className="mt-2 p-3 rounded-xl bg-[#F6F8FB] border border-[#E2E8F0] text-xs space-y-1">
                                <div className="font-bold text-[#17212F]">{deniedState.meta.title}</div>
                                <div className="text-[#5B6573]">
                                    {deniedState.meta.doc_code} • Owner: {deniedState.meta.owner_name}
                                </div>
                            </div>
                        )}
                    </div>

                    {reqSent ? (
                        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold">
                            Your access request has been sent for approval. Track its status in{" "}
                            <button type="button" onClick={() => navigate("/documents/access-requests")} className="underline font-bold cursor-pointer">
                                Sharing &amp; Access Requests
                            </button>.
                        </div>
                    ) : (
                        <form onSubmit={handleSubmitAccessRequest} className="space-y-3">
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Requested Permissions</label>
                                <div className="flex flex-wrap gap-2">
                                    {[
                                        ["view", "View"],
                                        ["comment", "Comment"],
                                        ["download_original", "Download"],
                                        ["edit", "Edit"]
                                    ].map(([k, lbl]) => (
                                        <label key={k} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-xl border border-[#E2E8F0] cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={reqPerms.includes(k)}
                                                onChange={(e) =>
                                                    setReqPerms((prev) =>
                                                        e.target.checked ? [...prev, k] : prev.filter((x) => x !== k)
                                                    )
                                                }
                                                className="accent-[#2878C7]"
                                            />
                                            {lbl}
                                        </label>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Business Justification</label>
                                <textarea
                                    rows={3}
                                    required
                                    value={reqJustification}
                                    onChange={(e) => setReqJustification(e.target.value)}
                                    placeholder="Explain why you require access to this document..."
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            </div>
                            <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer">
                                <Send className="w-3.5 h-3.5" /> Submit Access Request
                            </button>
                        </form>
                    )}
                </div>
            </div>
        );
    }

    if (deniedState) {
        return <DocPermissionDeniedState message={deniedState.message} onBack={() => navigate("/documents")} />;
    }

    if (loading) {
        return (
            <div className="p-6 bg-[#F6F8FB] min-h-full">
                <DocLoadingSkeleton count={2} />
            </div>
        );
    }

    if (error) {
        return (
            <div className="p-6 bg-[#F6F8FB] min-h-full">
                <DocErrorState message={error} onRetry={loadDetail} />
            </div>
        );
    }

    if (!doc) {
        return (
            <div className="p-6 bg-[#F6F8FB] min-h-full">
                <DocEmptyState
                    title="Document Not Found"
                    description="This document may have been purged or moved to another company workspace."
                    actionLabel="Back to Document Center"
                    onAction={() => navigate("/documents")}
                />
            </div>
        );
    }

    const canEdit = !!permissions.edit;
    const canDownload = !!permissions.download_original;
    const canDelete = !!permissions.delete;
    const canRestore = !!permissions.restore;
    const canManagePermissions = !!permissions.manage_permissions;
    const canUploadVersion = !!permissions.upload_version;
    const canComment = !!permissions.comment;
    const canShare = !!permissions.share_internal || !!permissions.share_external || canManagePermissions;
    const customMetaEntries = Object.entries(doc.custom_metadata || {});

    const openApprovalModal = async () => {
        setShowApprovalModal(true);
        try {
            const res = await getPrincipalDirectory();
            setApproverUsers(res.data?.directory?.users || []);
        } catch {
            // ignore
        }
    };

    const handleSubmitApproval = async (e) => {
        e.preventDefault();
        if (selectedApprovers.length === 0) return toast.error("Select at least one approver.");
        try {
            await submitDocumentApproval(doc.id, {
                approverIds: selectedApprovers.map(Number),
                notes: approvalNotes
            });
            toast.success("Submitted for multi-stage approval.");
            setShowApprovalModal(false);
            setSelectedApprovers([]);
            setApprovalNotes("");
            loadDetail();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit approval.");
        }
    };

    const handleAssignRetention = async () => {
        try {
            await assignDocumentRetention(doc.id, {
                retentionPolicyId: selectedPolicyId ? Number(selectedPolicyId) : null
            });
            toast.success("Retention schedule updated.");
            loadDetail();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to assign retention.");
        }
    };

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="DOC-05">
            {/* Header */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="space-y-1">
                    <button
                        type="button"
                        onClick={() => navigate("/documents")}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2878C7] hover:underline cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to Document Center
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#17365D] text-white">
                            DOC-05
                        </span>
                        <h1 className="text-lg font-bold text-[#17212F]">{doc.title}</h1>
                        <ClassificationBadge level={doc.classification_key} />
                        <PriorityBadge priority={doc.priority} />
                        {doc.is_under_legal_hold && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                <Scale className="w-3 h-3" /> Legal Hold Active
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-[#5B6573]">
                        {doc.doc_code} • v{doc.version_number || "1.0"} • {doc.space_name}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {!doc.deleted_at && (
                        <button
                            type="button"
                            onClick={() => navigate(`/documents/${doc.id}/view`)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                        >
                            <Eye className="w-3.5 h-3.5" />
                            Secure Viewer
                        </button>
                    )}
                    {canShare && !doc.deleted_at && (
                        <button
                            type="button"
                            onClick={() => setShowShareModal(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#2878C7] bg-blue-50 text-[#17365D] text-xs font-bold cursor-pointer"
                        >
                            <Share2 className="w-3.5 h-3.5 text-[#2878C7]" />
                            Share
                        </button>
                    )}
                    {canDownload && !doc.deleted_at && (
                        <button
                            type="button"
                            onClick={handleDownload}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5" />
                            Download
                        </button>
                    )}
                    {canEdit && !doc.deleted_at && (
                        <button
                            type="button"
                            onClick={openApprovalModal}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-bold text-[#17365D] cursor-pointer"
                        >
                            <CheckSquare className="w-3.5 h-3.5 text-[#2878C7]" />
                            Submit for Approval
                        </button>
                    )}
                    {canEdit && !doc.deleted_at && (
                        <button
                            type="button"
                            onClick={async () => {
                                try {
                                    await archiveDocument(doc.id, !doc.is_archived);
                                    toast.success(doc.is_archived ? "Restored from archive." : "Archived.");
                                    loadDetail();
                                } catch (err) {
                                    toast.error(err.response?.data?.message || "Failed to update archive status.");
                                }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-white text-xs font-bold text-[#17212F] cursor-pointer"
                        >
                            <Archive className="w-3.5 h-3.5" />
                            {doc.is_archived ? "Unarchive" : "Archive"}
                        </button>
                    )}
                    {canDelete && !doc.deleted_at && (
                        <button
                            type="button"
                            onClick={async () => {
                                try {
                                    await trashDocument(doc.id);
                                    toast.success("Moved to trash.");
                                    navigate("/documents");
                                } catch (err) {
                                    toast.error(err.response?.data?.message || "Failed to move document to trash.");
                                }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-bold text-rose-700 cursor-pointer"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                            Trash
                        </button>
                    )}
                    {doc.deleted_at && canRestore && (
                        <>
                            <button
                                type="button"
                                onClick={async () => {
                                    try {
                                        await restoreDocument(doc.id);
                                        toast.success("Document restored.");
                                        loadDetail();
                                    } catch (err) {
                                        toast.error(err.response?.data?.message || "Failed to restore document.");
                                    }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restore
                            </button>
                            {canDelete && (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        try {
                                            await purgeDocument(doc.id);
                                            toast.success("Permanently destroyed.");
                                            navigate("/documents");
                                        } catch (err) {
                                            toast.error(err.response?.data?.message || "Failed to purge document.");
                                        }
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                                >
                                    Purge Forever
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* Detail Sub-tabs */}
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    onClick={() => setActiveTab("overview")}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        activeTab === "overview" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                    }`}
                >
                    Overview &amp; Preview
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("versions")}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        activeTab === "versions" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                    }`}
                >
                    Version History (DOC-09)
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("comments")}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        activeTab === "comments" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                    }`}
                >
                    Comments
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("permissions")}
                    className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        activeTab === "permissions" ? "bg-[#17365D] text-white" : "bg-white border border-[#E2E8F0] text-[#5B6573]"
                    }`}
                >
                    Permissions Matrix (DOC-06)
                </button>
            </div>

            {activeTab === "permissions" ? (
                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
                    <DocumentPermissionsMatrix documentId={doc.id} canManage={canManagePermissions && !doc.deleted_at} />
                </div>
            ) : activeTab === "versions" ? (
                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
                    <VersionHistoryPanel
                        documentId={doc.id}
                        canUploadVersion={canUploadVersion && !doc.deleted_at}
                        canRestore={(canEdit || canUploadVersion) && !doc.deleted_at}
                        onVersionChanged={loadDetail}
                    />
                </div>
            ) : activeTab === "comments" ? (
                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5">
                    <DocumentCommentsPanel documentId={doc.id} canComment={canComment && !doc.deleted_at} />
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Preview Pane */}
                    <div className="lg:col-span-8 bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                        <h2 className="text-sm font-bold text-[#17212F]">Protected Preview</h2>
                        {doc.deleted_at ? (
                            <div className="h-64 flex flex-col items-center justify-center bg-[#F6F8FB] rounded-2xl border border-[#E2E8F0] p-6 text-center space-y-2">
                                <p className="text-sm font-bold text-[#17212F]">Document is in Trash</p>
                                <p className="text-xs text-[#5B6573]">Restore this document to preview or edit its contents.</p>
                            </div>
                        ) : (
                            <DocumentPreviewPane
                                documentItem={doc}
                                permissions={permissions}
                                policy={policy}
                                onDownload={canDownload ? handleDownload : null}
                            />
                        )}
                    </div>

                    {/* Metadata & Lifecycle Inspector */}
                    <div className="lg:col-span-4 space-y-4">
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h2 className="text-sm font-bold text-[#17212F]">File Details</h2>
                            <dl className="space-y-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <dt className="text-[#5B6573] flex items-center gap-1.5">
                                        <User className="w-3.5 h-3.5" /> Owner
                                    </dt>
                                    <dd className="font-semibold text-[#17212F]">{doc.owner_name}</dd>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <dt className="text-[#5B6573] flex items-center gap-1.5">
                                        <HardDrive className="w-3.5 h-3.5" /> Size &amp; Format
                                    </dt>
                                    <dd className="font-semibold text-[#17212F]">
                                        {formatBytes(doc.size_bytes)} ({doc.extension || doc.mime_type})
                                    </dd>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <dt className="text-[#5B6573] flex items-center gap-1.5">
                                        <Calendar className="w-3.5 h-3.5" /> Updated
                                    </dt>
                                    <dd className="font-semibold text-[#17212F]">
                                        {doc.updated_at ? new Date(doc.updated_at).toLocaleString() : "-"}
                                    </dd>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <dt className="text-[#5B6573] flex items-center gap-1.5">
                                        <ShieldCheck className="w-3.5 h-3.5" /> Vault Security
                                    </dt>
                                    <dd className="font-semibold text-emerald-700">
                                        Private Vault Isolated
                                    </dd>
                                </div>
                            </dl>

                            {customMetaEntries.length > 0 && (
                                <div className="pt-2 border-t border-[#E2E8F0] space-y-1.5">
                                    <h3 className="text-xs font-bold text-[#17212F]">Custom Metadata</h3>
                                    {customMetaEntries.map(([k, v]) => (
                                        <div key={k} className="flex justify-between text-xs">
                                            <span className="text-[#5B6573]">{k}</span>
                                            <span className="font-semibold text-[#17212F]">{String(v)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Metadata Editor */}
                        <form onSubmit={handleSaveMetadata} className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                            <h2 className="text-sm font-bold text-[#17212F]">Metadata &amp; Classification</h2>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Title</label>
                                <input
                                    type="text"
                                    disabled={!canEdit}
                                    value={form.title}
                                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] disabled:bg-slate-50"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-xs font-bold text-[#17212F] mb-1">Classification</label>
                                    <select
                                        disabled={!canEdit}
                                        value={form.classificationKey}
                                        onChange={(e) => setForm((f) => ({ ...f, classificationKey: e.target.value }))}
                                        className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white disabled:bg-slate-50"
                                    >
                                        {Object.entries(CLASSIFICATION_CONFIG).map(([k, cfg]) => (
                                            <option key={k} value={k}>
                                                {cfg.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-[#17212F] mb-1">Priority</label>
                                    <select
                                        disabled={!canEdit}
                                        value={form.priority}
                                        onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                                        className="w-full px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white disabled:bg-slate-50"
                                    >
                                        <option value="low">Low</option>
                                        <option value="medium">Medium</option>
                                        <option value="high">High</option>
                                        <option value="urgent">Urgent</option>
                                    </select>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Labels</label>
                                <input
                                    type="text"
                                    disabled={!canEdit}
                                    value={form.labelsText}
                                    onChange={(e) => setForm((f) => ({ ...f, labelsText: e.target.value }))}
                                    placeholder="comma separated"
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] disabled:bg-slate-50"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Description</label>
                                <textarea
                                    rows={3}
                                    disabled={!canEdit}
                                    value={form.description}
                                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] disabled:bg-slate-50"
                                />
                            </div>
                            {canEdit && !doc.deleted_at && (
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#2878C7] hover:bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                                >
                                    <Save className="w-3.5 h-3.5" />
                                    {saving ? "Saving..." : "Save Metadata"}
                                </button>
                            )}
                        </form>

                        {/* Retention Policy Assignment */}
                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-2.5">
                            <h2 className="text-sm font-bold text-[#17212F]">Retention &amp; Expiry</h2>
                            <p className="text-xs text-[#5B6573]">
                                Current expiry: <strong>{doc.expires_at ? new Date(doc.expires_at).toLocaleDateString() : "None"}</strong>
                            </p>
                            {canEdit && !doc.deleted_at && (
                                <div className="flex gap-2">
                                    <select
                                        value={selectedPolicyId}
                                        onChange={(e) => setSelectedPolicyId(e.target.value)}
                                        className="flex-1 px-2.5 py-2 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                    >
                                        <option value="">No Retention Policy</option>
                                        {retentionPolicies.map((rp) => (
                                            <option key={rp.id} value={rp.id}>
                                                {rp.name} ({rp.retention_days}d)
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={handleAssignRetention}
                                        className="px-3 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer"
                                    >
                                        Apply
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Submit for Multi-Stage Approval Modal */}
            {showApprovalModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSubmitApproval} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 w-full max-w-md space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">Submit for Multi-Stage Approval</h3>
                            <button type="button" onClick={() => setShowApprovalModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <p className="text-xs text-[#5B6573]">Select approvers in sequential review order:</p>
                        <div className="max-h-40 overflow-y-auto border border-[#E2E8F0] rounded-xl p-2 space-y-1">
                            {approverUsers.map((u) => {
                                const checked = selectedApprovers.includes(u.id);
                                return (
                                    <label key={u.id} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-[#F6F8FB] text-xs cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) =>
                                                setSelectedApprovers((prev) =>
                                                    e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                                                )
                                            }
                                            className="accent-[#2878C7]"
                                        />
                                        <span className="font-semibold text-[#17212F]">{u.name}</span>
                                        <span className="text-[#5B6573]">({u.email})</span>
                                    </label>
                                );
                            })}
                        </div>
                        <textarea
                            rows={2}
                            value={approvalNotes}
                            onChange={(e) => setApprovalNotes(e.target.value)}
                            placeholder="Review instructions / notes..."
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setShowApprovalModal(false)} className="px-3 py-2 text-xs font-bold text-[#5B6573] cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Submit Workflow
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <DocumentShareDialog
                isOpen={showShareModal}
                onClose={() => setShowShareModal(false)}
                documentItem={doc}
                policy={policy}
            />
        </div>
    );
}
