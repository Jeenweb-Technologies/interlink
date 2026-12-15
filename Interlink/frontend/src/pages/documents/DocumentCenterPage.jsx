import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    Folder,
    FolderPlus,
    Upload,
    Search,
    Grid3X3,
    List,
    Archive,
    Trash2,
    RotateCcw,
    SlidersHorizontal,
    Users,
    Building2,
    FolderKanban,
    User,
    ChevronRight,
    Download,
    Eye,
    HardDrive,
    Plus,
    X,
    FileSearch,
    Share2,
    ShieldCheck,
    KeyRound
} from "lucide-react";
import {
    getDocumentOverview,
    getSharedWithMe,
    browseSpace,
    searchDocuments,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
    moveDocument,
    archiveDocument,
    trashDocument,
    restoreDocument,
    purgeDocument,
    createDocumentTeam,
    getStoragePolicies,
    upsertStoragePolicy,
    fetchDocumentStreamBlob
} from "../../api/documentApi";
import { usePermission } from "../../context/PermissionContext";
import UploadDocumentModal from "../../components/documents/UploadDocumentModal";
import {
    ClassificationBadge,
    PriorityBadge,
    DocLoadingSkeleton,
    DocEmptyState,
    DocErrorState,
    DocPermissionDeniedState
} from "../../components/documents/docConstants";
import {
    CLASSIFICATION_CONFIG,
    formatBytes,
    getFileVisual
} from "../../components/documents/docTokens";

export default function DocumentCenterPage() {
    const navigate = useNavigate();
    const { hasPermission, isAdmin } = usePermission();
    const canWrite = isAdmin || hasPermission("documents", "write");
    const canUpdate = isAdmin || hasPermission("documents", "update");
    const canDelete = isAdmin || hasPermission("documents", "delete");

    const [loadingOverview, setLoadingOverview] = useState(true);
    const [loadingItems, setLoadingItems] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [spaces, setSpaces] = useState([]);
    const [quota, setQuota] = useState(null);
    const [counts, setCounts] = useState({ active_count: 0, archived_count: 0, trash_count: 0 });

    const [selectedSpaceId, setSelectedSpaceId] = useState(null);
    const [currentFolderId, setCurrentFolderId] = useState(null);
    const [viewMode, setViewMode] = useState("active"); // active | archived | trash | search_all
    const [layoutMode, setLayoutMode] = useState("grid"); // grid | list

    const [folders, setFolders] = useState([]);
    const [documents, setDocuments] = useState([]);
    const [breadcrumbs, setBreadcrumbs] = useState([]);

    // Advanced Search & Filters
    const [searchText, setSearchText] = useState("");
    const [showFilters, setShowFilters] = useState(false);
    const [filterClassification, setFilterClassification] = useState("");
    const [filterPriority, setFilterPriority] = useState("");
    const [filterLabel, setFilterLabel] = useState("");
    const [filterMimeGroup, setFilterMimeGroup] = useState("");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");

    // Modals & Drag state
    const [showUploadModal, setShowUploadModal] = useState(false);
    const [droppedFiles, setDroppedFiles] = useState([]);
    const [externalDragOver, setExternalDragOver] = useState(false);
    const [draggedItem, setDraggedItem] = useState(null); // { type: 'folder'|'doc', id }
    const [dropTargetFolderId, setDropTargetFolderId] = useState(null);

    const [showNewFolderModal, setShowNewFolderModal] = useState(false);
    const [newFolderName, setNewFolderName] = useState("");
    const [renamingFolder, setRenamingFolder] = useState(null);

    const [showTeamModal, setShowTeamModal] = useState(false);
    const [teamForm, setTeamForm] = useState({ name: "", description: "" });

    const [showPolicyModal, setShowPolicyModal] = useState(false);
    const [policies, setPolicies] = useState([]);
    const [policyForm, setPolicyForm] = useState({
        scopeType: "tenant",
        maxStorageGb: 50,
        maxFileSizeMb: 50,
        blockedExtensions: ".exe, .dll, .bat, .cmd, .sh, .ps1",
        allowedExtensions: "",
        unsupportedHandlingMode: "store_no_preview"
    });

    const selectedSpace = useMemo(
        () => spaces.find((s) => Number(s.id) === Number(selectedSpaceId)) || null,
        [spaces, selectedSpaceId]
    );

    const hasActiveFilters = Boolean(
        searchText.trim() || filterClassification || filterPriority || filterLabel.trim() || filterMimeGroup || dateFrom || dateTo
    );

    const loadOverview = useCallback(async () => {
        try {
            setLoadingOverview(true);
            setError("");
            setPermissionDenied(false);
            const res = await getDocumentOverview();
            const list = res.data?.spaces || [];
            setSpaces(list);
            setQuota(res.data?.quota || null);
            setCounts(res.data?.counts || { active_count: 0, archived_count: 0, trash_count: 0 });
            if (list.length > 0) {
                setSelectedSpaceId((prev) => {
                    if (prev) return prev;
                    const personal = list.find((s) => s.space_type === "personal") || list[0];
                    return personal.id;
                });
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load Document Center.");
            }
        } finally {
            setLoadingOverview(false);
        }
    }, []);

    const loadContents = useCallback(async () => {
        if (!selectedSpaceId && viewMode === "active" && !hasActiveFilters) {
            setLoadingItems(false);
            return;
        }
        try {
            setLoadingItems(true);
            setError("");
            setPermissionDenied(false);

            if (viewMode === "shared") {
                const res = await getSharedWithMe();
                setFolders([]);
                setDocuments(res.data?.documents || []);
                setBreadcrumbs([]);
            } else if (viewMode === "search_all" || (hasActiveFilters && (viewMode === "archived" || viewMode === "trash" || !selectedSpaceId))) {
                const res = await searchDocuments({
                    q: searchText,
                    classification: filterClassification,
                    priority: filterPriority,
                    label: filterLabel,
                    mimeGroup: filterMimeGroup,
                    viewMode: viewMode === "search_all" ? "active" : viewMode,
                    dateFrom,
                    dateTo
                });
                setFolders([]);
                setDocuments(res.data?.documents || []);
                setBreadcrumbs([]);
            } else {
                const res = await browseSpace(viewMode === "active" ? selectedSpaceId : null, {
                    folderId: viewMode === "active" ? currentFolderId : undefined,
                    viewMode,
                    q: searchText,
                    classification: filterClassification,
                    priority: filterPriority,
                    label: filterLabel,
                    mimeGroup: filterMimeGroup
                });
                setFolders(res.data?.folders || []);
                setDocuments(res.data?.documents || []);
                setBreadcrumbs(res.data?.breadcrumbs || []);
                if (res.data?.quota) setQuota(res.data.quota);
            }
        } catch (err) {
            if (err.response?.status === 403) {
                setPermissionDenied(true);
            } else {
                setError(err.response?.data?.message || "Failed to load folder contents.");
            }
        } finally {
            setLoadingItems(false);
        }
    }, [
        selectedSpaceId,
        currentFolderId,
        viewMode,
        hasActiveFilters,
        searchText,
        filterClassification,
        filterPriority,
        filterLabel,
        filterMimeGroup,
        dateFrom,
        dateTo
    ]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadOverview();
        }, 0);
        return () => clearTimeout(t);
    }, [loadOverview]);

    useEffect(() => {
        const t = setTimeout(() => {
            loadContents();
        }, 120);
        return () => clearTimeout(t);
    }, [loadContents]);

    const handleSelectSpace = (spaceId) => {
        setViewMode("active");
        setSelectedSpaceId(spaceId);
        setCurrentFolderId(null);
    };

    const handleCreateFolder = async (e) => {
        e.preventDefault();
        if (!newFolderName.trim() || !selectedSpaceId) return;
        try {
            await createFolder({
                spaceId: selectedSpaceId,
                parentFolderId: currentFolderId,
                name: newFolderName.trim()
            });
            toast.success("Folder created.");
            setNewFolderName("");
            setShowNewFolderModal(false);
            loadContents();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create folder.");
        }
    };

    const handleRenameFolder = async (e) => {
        e.preventDefault();
        if (!renamingFolder || !renamingFolder.name.trim()) return;
        try {
            await renameFolder(renamingFolder.id, renamingFolder.name.trim());
            toast.success("Folder renamed.");
            setRenamingFolder(null);
            loadContents();
        } catch (err) {
            toast.error(err.response?.data?.message || "Rename failed.");
        }
    };

    const handleDeleteFolder = async (folderId) => {
        try {
            await deleteFolder(folderId);
            toast.success("Folder moved to trash.");
            loadContents();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete folder.");
        }
    };

    const handleDropOnFolder = async (targetFolderId) => {
        setDropTargetFolderId(null);
        if (!draggedItem) return;
        try {
            if (draggedItem.type === "doc") {
                await moveDocument(draggedItem.id, {
                    targetSpaceId: selectedSpaceId,
                    targetFolderId: targetFolderId || null
                });
                toast.success("Document moved.");
            } else if (draggedItem.type === "folder" && Number(draggedItem.id) !== Number(targetFolderId)) {
                await moveFolder(draggedItem.id, targetFolderId || null);
                toast.success("Folder moved.");
            }
            setDraggedItem(null);
            loadContents();
        } catch (err) {
            toast.error(err.response?.data?.message || "Move failed.");
        }
    };

    const handleExternalDrop = (e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
            e.preventDefault();
            setExternalDragOver(false);
            if (!canWrite || viewMode !== "active" || !selectedSpaceId) return;
            const list = Array.from(e.dataTransfer.files || []);
            if (list.length > 0) {
                setDroppedFiles(list);
                setShowUploadModal(true);
            }
        }
    };

    const handleSafeDownload = async (doc) => {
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
            toast.error(err.response?.data?.message || "Download restricted by policy.");
        }
    };

    const handleCreateTeam = async (e) => {
        e.preventDefault();
        if (!teamForm.name.trim()) return;
        try {
            const res = await createDocumentTeam(teamForm);
            toast.success("Team space created.");
            setTeamForm({ name: "", description: "" });
            setShowTeamModal(false);
            await loadOverview();
            if (res.data?.spaceId) {
                handleSelectSpace(res.data.spaceId);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to create team space.");
        }
    };

    const applyPolicyToForm = (pol, fallbackScope = "tenant") => {
        if (!pol) {
            setPolicyForm({
                scopeType: fallbackScope,
                maxStorageGb: 50,
                maxFileSizeMb: 50,
                blockedExtensions: ".exe, .dll, .bat, .cmd, .sh, .ps1",
                allowedExtensions: "",
                unsupportedHandlingMode: "store_no_preview"
            });
            return;
        }
        setPolicyForm({
            scopeType: pol.scope_type || fallbackScope,
            maxStorageGb: Math.max(1, Math.round(Number(pol.max_storage_bytes) / (1024 * 1024 * 1024))),
            maxFileSizeMb: Math.max(1, Math.round(Number(pol.max_file_size_bytes) / (1024 * 1024))),
            blockedExtensions: (pol.blocked_extensions || []).join(", "),
            allowedExtensions: (pol.allowed_extensions || []).join(", "),
            unsupportedHandlingMode: pol.unsupported_handling_mode || "store_no_preview"
        });
    };

    const openPolicyModal = async () => {
        setShowPolicyModal(true);
        try {
            const res = await getStoragePolicies();
            const list = res.data?.policies || [];
            setPolicies(list);
            const tenantPolicy = list.find((p) => p.scope_type === "tenant") || list[0];
            if (tenantPolicy) {
                applyPolicyToForm(tenantPolicy, tenantPolicy.scope_type);
            }
        } catch {
            // keep defaults
        }
    };

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        try {
            await upsertStoragePolicy({
                scopeType: policyForm.scopeType,
                maxStorageBytes: Number(policyForm.maxStorageGb) * 1024 * 1024 * 1024,
                maxFileSizeBytes: Number(policyForm.maxFileSizeMb) * 1024 * 1024,
                blockedExtensions: policyForm.blockedExtensions.split(",").map((s) => s.trim()).filter(Boolean),
                allowedExtensions: policyForm.allowedExtensions.split(",").map((s) => s.trim()).filter(Boolean),
                unsupportedHandlingMode: policyForm.unsupportedHandlingMode
            });
            toast.success("Storage quota & file policy saved.");
            setShowPolicyModal(false);
            loadOverview();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update policy.");
        }
    };

    const clearAllFilters = () => {
        setSearchText("");
        setFilterClassification("");
        setFilterPriority("");
        setFilterLabel("");
        setFilterMimeGroup("");
        setDateFrom("");
        setDateTo("");
    };

    if (permissionDenied) {
        return <DocPermissionDeniedState onBack={() => navigate("/user/home")} />;
    }

    const groupedSpaces = {
        personal: spaces.filter((s) => s.space_type === "personal"),
        department: spaces.filter((s) => s.space_type === "department"),
        team: spaces.filter((s) => s.space_type === "team"),
        project: spaces.filter((s) => s.space_type === "project")
    };

    const showSpaceQuota = viewMode === "active" && Boolean(quota?.space_quota_bytes);
    const usedBytes = showSpaceQuota ? (quota?.space_used_bytes ?? 0) : (quota?.tenant_used_bytes ?? 0);
    const maxBytes = (showSpaceQuota ? quota?.space_quota_bytes : quota?.policy?.max_storage_bytes) || 1;
    const quotaPct = Math.min(100, Math.round((usedBytes / maxBytes) * 100));

    return (
        <div
            className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4"
            data-screen-id="DOC-01"
            onDragOver={(e) => {
                if (e.dataTransfer?.types?.includes("Files")) {
                    e.preventDefault();
                    setExternalDragOver(true);
                }
            }}
            onDragLeave={() => setExternalDragOver(false)}
            onDrop={handleExternalDrop}
        >
            {/* Header */}
            <div className="bg-white rounded-2xl border border-[#E2E8F0] px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-[#17365D] text-white shrink-0 whitespace-nowrap">
                        DOC-01 / DOC-02
                    </span>
                    <h1 className="text-lg sm:text-xl font-bold text-[#17212F] truncate">
                        Enterprise Document Center
                    </h1>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 flex-nowrap">
                    <button
                        type="button"
                        onClick={() => navigate("/documents/access-requests")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                    >
                        <KeyRound className="w-3.5 h-3.5 text-[#2878C7]" />
                        Access Requests
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate("/documents/approvals")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                    >
                        Approval Center
                    </button>
                    {(isAdmin || hasPermission("document_retention", "read")) && (
                        <button
                            type="button"
                            onClick={() => navigate("/documents/governance/retention")}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                        >
                            Retention &amp; Legal Hold
                        </button>
                    )}
                    {(isAdmin || hasPermission("document_audit", "read")) && (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate("/documents/audit")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                Audit Center
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/documents/security/dlp")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                DLP Alerts
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/documents/reports")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                Reports
                            </button>
                        </>
                    )}
                    {(isAdmin || hasPermission("document_policies", "read")) && (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate("/documents/settings/classifications")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                <ShieldCheck className="w-3.5 h-3.5 text-[#2878C7]" />
                                Classification Policies
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate("/documents/settings/watermark")}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                Watermark Settings
                            </button>
                        </>
                    )}
                    {isAdmin && (
                        <button
                            type="button"
                            onClick={openPolicyModal}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                        >
                            <HardDrive className="w-3.5 h-3.5 text-[#2878C7]" />
                            Quotas &amp; File Policies
                        </button>
                    )}
                    {canWrite && viewMode === "active" && selectedSpaceId && (
                        <>
                            <button
                                type="button"
                                onClick={() => setShowNewFolderModal(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-bold text-[#17212F] cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                <FolderPlus className="w-3.5 h-3.5 text-[#2878C7]" />
                                New Folder
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setDroppedFiles([]);
                                    setShowUploadModal(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                            >
                                <Upload className="w-3.5 h-3.5" />
                                Upload Documents
                            </button>
                        </>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left Navigation Rail */}
                <aside className="lg:col-span-3 bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-4">
                    {loadingOverview ? (
                        <div className="space-y-2 animate-pulse">
                            <div className="h-8 bg-slate-100 rounded-xl" />
                            <div className="h-8 bg-slate-100 rounded-xl" />
                            <div className="h-8 bg-slate-100 rounded-xl" />
                        </div>
                    ) : (
                        <>
                            {/* Personal */}
                            <div className="space-y-1">
                                <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[#5B6573]">My Space</div>
                                {groupedSpaces.personal.map((s) => (
                                    <button
                                        key={s.id}
                                        type="button"
                                        onClick={() => handleSelectSpace(s.id)}
                                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                            viewMode === "active" && Number(selectedSpaceId) === Number(s.id)
                                                ? "bg-[#17365D] text-white"
                                                : "text-[#17212F] hover:bg-[#F6F8FB]"
                                        }`}
                                    >
                                        <span className="flex items-center gap-2 truncate">
                                            <User className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{s.name}</span>
                                        </span>
                                        <span className="text-[10px] opacity-80">{s.doc_count || 0}</span>
                                    </button>
                                ))}
                            </div>

                            {/* Departments */}
                            {groupedSpaces.department.length > 0 && (
                                <div className="space-y-1">
                                    <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[#5B6573]">Departments</div>
                                    {groupedSpaces.department.map((s) => (
                                        <button
                                            key={s.id}
                                            type="button"
                                            onClick={() => handleSelectSpace(s.id)}
                                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                                viewMode === "active" && Number(selectedSpaceId) === Number(s.id)
                                                    ? "bg-[#17365D] text-white"
                                                    : "text-[#17212F] hover:bg-[#F6F8FB]"
                                            }`}
                                        >
                                            <span className="flex items-center gap-2 truncate">
                                                <Building2 className="w-3.5 h-3.5 shrink-0" />
                                                <span className="truncate">{s.name}</span>
                                            </span>
                                            <span className="text-[10px] opacity-80">{s.doc_count || 0}</span>
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Teams */}
                            <div className="space-y-1">
                                <div className="px-2 flex items-center justify-between">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#5B6573]">Team Spaces</span>
                                    {canWrite && (
                                        <button
                                            type="button"
                                            onClick={() => setShowTeamModal(true)}
                                            className="text-[11px] font-bold text-[#2878C7] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                        >
                                            <Plus className="w-3 h-3" /> New
                                        </button>
                                    )}
                                </div>
                                {groupedSpaces.team.length === 0 ? (
                                    <p className="px-3 py-1 text-[11px] text-[#5B6573]">No team spaces yet.</p>
                                ) : (
                                    groupedSpaces.team.map((s) => (
                                        <button
                                            key={s.id}
                                            type="button"
                                            onClick={() => handleSelectSpace(s.id)}
                                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                                viewMode === "active" && Number(selectedSpaceId) === Number(s.id)
                                                    ? "bg-[#17365D] text-white"
                                                    : "text-[#17212F] hover:bg-[#F6F8FB]"
                                            }`}
                                        >
                                            <span className="flex items-center gap-2 truncate">
                                                <Users className="w-3.5 h-3.5 shrink-0" />
                                                <span className="truncate">{s.name}</span>
                                            </span>
                                            <span className="text-[10px] opacity-80">{s.doc_count || 0}</span>
                                        </button>
                                    ))
                                )}
                            </div>

                            {/* Projects */}
                            {groupedSpaces.project.length > 0 && (
                                <div className="space-y-1">
                                    <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[#5B6573]">Project Files</div>
                                    {groupedSpaces.project.map((s) => (
                                        <button
                                            key={s.id}
                                            type="button"
                                            onClick={() => handleSelectSpace(s.id)}
                                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                                viewMode === "active" && Number(selectedSpaceId) === Number(s.id)
                                                    ? "bg-[#17365D] text-white"
                                                    : "text-[#17212F] hover:bg-[#F6F8FB]"
                                            }`}
                                        >
                                            <span className="flex items-center gap-2 truncate">
                                                <FolderKanban className="w-3.5 h-3.5 shrink-0" />
                                                <span className="truncate">{s.name}</span>
                                            </span>
                                            <span className="text-[10px] opacity-80">{s.doc_count || 0}</span>
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Lifecycle views */}
                            <div className="pt-3 border-t border-[#E2E8F0] space-y-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setViewMode("shared");
                                        setCurrentFolderId(null);
                                    }}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                                        viewMode === "shared" ? "bg-[#2878C7] text-white" : "text-[#17212F] hover:bg-[#F6F8FB]"
                                    }`}
                                >
                                    <span className="flex items-center gap-2">
                                        <Share2 className="w-3.5 h-3.5" />
                                        Shared with Me
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setViewMode("search_all");
                                        setCurrentFolderId(null);
                                    }}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                                        viewMode === "search_all" ? "bg-[#2878C7] text-white" : "text-[#17212F] hover:bg-[#F6F8FB]"
                                    }`}
                                >
                                    <span className="flex items-center gap-2">
                                        <FileSearch className="w-3.5 h-3.5" />
                                        All Accessible Files
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setViewMode("archived");
                                        setCurrentFolderId(null);
                                    }}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                                        viewMode === "archived" ? "bg-[#17365D] text-white" : "text-[#17212F] hover:bg-[#F6F8FB]"
                                    }`}
                                >
                                    <span className="flex items-center gap-2">
                                        <Archive className="w-3.5 h-3.5" />
                                        Archived
                                    </span>
                                    <span className="text-[10px] opacity-80">{counts.archived_count || 0}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setViewMode("trash");
                                        setCurrentFolderId(null);
                                    }}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                                        viewMode === "trash" ? "bg-rose-600 text-white" : "text-[#17212F] hover:bg-[#F6F8FB]"
                                    }`}
                                >
                                    <span className="flex items-center gap-2">
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Trash &amp; Recovery
                                    </span>
                                    <span className="text-[10px] opacity-80">{counts.trash_count || 0}</span>
                                </button>
                            </div>

                            {/* Storage Quota Meter */}
                            <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-bold text-[#17212F]">
                                    <span>Storage Quota</span>
                                    <span>{quotaPct}%</span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                        className={`h-full transition-all ${
                                            quotaPct > 85 ? "bg-rose-500" : "bg-[#2878C7]"
                                        }`}
                                        style={{ width: `${quotaPct}%` }}
                                    />
                                </div>
                                <p className="text-[11px] text-[#5B6573]">
                                    {formatBytes(usedBytes)} of {formatBytes(maxBytes)} used
                                </p>
                            </div>
                        </>
                    )}
                </aside>

                {/* Main Explorer Pane */}
                <main className="lg:col-span-9 space-y-4">
                    {/* Search & Filter Toolbar */}
                    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
                            <div className="relative flex-1">
                                <Search className="w-4 h-4 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={searchText}
                                    onChange={(e) => setSearchText(e.target.value)}
                                    placeholder="Search by title, doc code, filename, or description..."
                                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowFilters((v) => !v)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                                        showFilters || hasActiveFilters
                                            ? "border-[#2878C7] bg-blue-50 text-[#17365D]"
                                            : "border-[#E2E8F0] bg-white text-[#5B6573]"
                                    }`}
                                >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                    Filters
                                </button>
                                <div className="flex rounded-xl border border-[#E2E8F0] overflow-hidden">
                                    <button
                                        type="button"
                                        onClick={() => setLayoutMode("grid")}
                                        className={`p-2 cursor-pointer ${layoutMode === "grid" ? "bg-[#17365D] text-white" : "bg-white text-[#5B6573]"}`}
                                        title="Grid View"
                                    >
                                        <Grid3X3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setLayoutMode("list")}
                                        className={`p-2 cursor-pointer ${layoutMode === "list" ? "bg-[#17365D] text-white" : "bg-white text-[#5B6573]"}`}
                                        title="List View"
                                    >
                                        <List className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        </div>

                        {showFilters && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2 pt-2 border-t border-[#E2E8F0]">
                                <select
                                    value={filterClassification}
                                    onChange={(e) => setFilterClassification(e.target.value)}
                                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="">All Classifications</option>
                                    {Object.entries(CLASSIFICATION_CONFIG).map(([k, c]) => (
                                        <option key={k} value={k}>
                                            {c.label}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    value={filterPriority}
                                    onChange={(e) => setFilterPriority(e.target.value)}
                                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="">All Priorities</option>
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                                <select
                                    value={filterMimeGroup}
                                    onChange={(e) => setFilterMimeGroup(e.target.value)}
                                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0] bg-white"
                                >
                                    <option value="">All Formats</option>
                                    <option value="pdf">PDF</option>
                                    <option value="image">Images</option>
                                    <option value="office">Office (DOCX/XLSX/PPTX)</option>
                                    <option value="unsupported">Unsupported Preview</option>
                                </select>
                                <input
                                    type="text"
                                    value={filterLabel}
                                    onChange={(e) => setFilterLabel(e.target.value)}
                                    placeholder="Filter by label..."
                                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                                {hasActiveFilters && (
                                    <button
                                        type="button"
                                        onClick={clearAllFilters}
                                        className="px-3 py-1.5 text-xs font-bold text-rose-600 border border-rose-200 rounded-xl hover:bg-rose-50 cursor-pointer"
                                    >
                                        Reset Filters
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Breadcrumbs */}
                        {viewMode === "active" && selectedSpace && (
                            <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1">
                                <button
                                    type="button"
                                    onClick={() => setCurrentFolderId(null)}
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={() => handleDropOnFolder(null)}
                                    className={`px-2 py-1 rounded-lg font-bold cursor-pointer ${
                                        !currentFolderId ? "bg-[#F6F8FB] text-[#17365D]" : "text-[#2878C7] hover:bg-blue-50"
                                    }`}
                                >
                                    {selectedSpace.name}
                                </button>
                                {breadcrumbs.map((b) => (
                                    <React.Fragment key={b.id}>
                                        <ChevronRight className="w-3.5 h-3.5 text-[#5B6573]" />
                                        <button
                                            type="button"
                                            onClick={() => setCurrentFolderId(b.id)}
                                            onDragOver={(e) => e.preventDefault()}
                                            onDrop={() => handleDropOnFolder(b.id)}
                                            className={`px-2 py-1 rounded-lg font-bold cursor-pointer ${
                                                Number(currentFolderId) === Number(b.id)
                                                    ? "bg-[#F6F8FB] text-[#17365D]"
                                                    : "text-[#2878C7] hover:bg-blue-50"
                                            }`}
                                        >
                                            {b.name}
                                        </button>
                                    </React.Fragment>
                                ))}
                            </div>
                        )}
                    </div>

                    {externalDragOver && (
                        <div className="rounded-2xl border-2 border-dashed border-[#2878C7] bg-blue-50 p-4 text-center text-xs font-bold text-[#17365D]">
                            Drop files anywhere here to upload into {selectedSpace?.name || "current space"}
                        </div>
                    )}

                    {/* Content States */}
                    {error ? (
                        <DocErrorState message={error} onRetry={loadContents} />
                    ) : loadingItems ? (
                        <DocLoadingSkeleton count={6} />
                    ) : folders.length === 0 && documents.length === 0 ? (
                        hasActiveFilters ? (
                            <DocEmptyState
                                title="No matching documents found"
                                description="Try adjusting your search keywords, classification filter, or date range."
                                actionLabel="Clear Search & Filters"
                                onAction={clearAllFilters}
                                icon={Search}
                            />
                        ) : (
                            <DocEmptyState
                                title={
                                    viewMode === "trash"
                                        ? "Trash is empty"
                                        : viewMode === "archived"
                                        ? "No archived documents"
                                        : "This folder is empty"
                                }
                                description={
                                    viewMode === "active"
                                        ? "Drag and drop files here or create nested folders to organize your enterprise records."
                                        : "Documents you archive or delete will appear here for recovery."
                                }
                                actionLabel={viewMode === "active" && canWrite && selectedSpaceId ? "Upload First Document" : undefined}
                                onAction={() => setShowUploadModal(true)}
                            />
                        )
                    ) : (
                        <div className="space-y-4">
                            {/* Folders Section */}
                            {folders.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                                    {folders.map((folder) => (
                                        <div
                                            key={`fld-${folder.id}`}
                                            draggable={canUpdate}
                                            onDragStart={() => setDraggedItem({ type: "folder", id: folder.id })}
                                            onDragOver={(e) => {
                                                e.preventDefault();
                                                setDropTargetFolderId(folder.id);
                                            }}
                                            onDragLeave={() => setDropTargetFolderId(null)}
                                            onDrop={() => handleDropOnFolder(folder.id)}
                                            onClick={() => setCurrentFolderId(folder.id)}
                                            className={`group bg-white rounded-2xl border p-3.5 cursor-pointer transition-all flex items-center justify-between ${
                                                dropTargetFolderId === folder.id
                                                    ? "border-[#2878C7] bg-blue-50/70 ring-2 ring-[#2878C7]/30"
                                                    : "border-[#E2E8F0] hover:border-[#2878C7]"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                                                    <Folder className="w-4 h-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-[#17212F] truncate">{folder.name}</p>
                                                    <p className="text-[10px] text-[#5B6573]">
                                                        {folder.subfolder_count || 0} folders • {folder.doc_count || 0} files
                                                    </p>
                                                </div>
                                            </div>
                                            {(canUpdate || canDelete) && (
                                                <div
                                                    className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    {canUpdate && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setRenamingFolder({ id: folder.id, name: folder.name })}
                                                            className="px-1.5 py-1 text-[10px] font-bold text-[#2878C7] hover:bg-blue-50 rounded cursor-pointer"
                                                        >
                                                            Rename
                                                        </button>
                                                    )}
                                                    {canDelete && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteFolder(folder.id)}
                                                            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                                            title="Delete folder"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Documents Grid or List */}
                            {documents.length > 0 && layoutMode === "grid" && (
                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                    {documents.map((doc) => {
                                        const vis = getFileVisual(doc.extension, doc.mime_type);
                                        const IconComp = vis.Icon;
                                        return (
                                            <div
                                                key={doc.id}
                                                draggable={canUpdate && viewMode === "active"}
                                                onDragStart={() => setDraggedItem({ type: "doc", id: doc.id })}
                                                onClick={() => navigate(`/documents/${doc.id}`)}
                                                className="bg-white rounded-2xl border border-[#E2E8F0] hover:border-[#2878C7] p-4 space-y-3 cursor-pointer transition-all shadow-2xs flex flex-col justify-between"
                                            >
                                                <div className="space-y-2.5">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className={`w-10 h-10 rounded-xl ${vis.bg} ${vis.color} flex items-center justify-center shrink-0`}>
                                                            <IconComp className="w-5 h-5" />
                                                        </div>
                                                        <div className="flex flex-wrap justify-end gap-1">
                                                            <ClassificationBadge level={doc.classification_key} />
                                                            <PriorityBadge priority={doc.priority} />
                                                        </div>
                                                    </div>

                                                    <div>
                                                        <h3 className="text-sm font-bold text-[#17212F] line-clamp-1">{doc.title}</h3>
                                                        <p className="text-[11px] text-[#5B6573] truncate">
                                                            {doc.doc_code} • {doc.original_filename} • {formatBytes(doc.size_bytes)}
                                                        </p>
                                                    </div>

                                                    {doc.labels?.length > 0 && (
                                                        <div className="flex flex-wrap gap-1">
                                                            {doc.labels.slice(0, 3).map((lbl, idx) => (
                                                                <span
                                                                    key={idx}
                                                                    className="px-2 py-0.5 rounded-md bg-[#F6F8FB] border border-[#E2E8F0] text-[10px] font-semibold text-[#5B6573]"
                                                                >
                                                                    #{lbl}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>

                                                <div
                                                    className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-end gap-2"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => navigate(`/documents/${doc.id}`)}
                                                            className="p-1.5 rounded-lg text-[#5B6573] hover:text-[#2878C7] hover:bg-blue-50 cursor-pointer"
                                                            title="Inspect & Preview"
                                                        >
                                                            <Eye className="w-3.5 h-3.5" />
                                                        </button>
                                                        {viewMode === "active" && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleSafeDownload(doc)}
                                                                    className="p-1.5 rounded-lg text-[#5B6573] hover:text-[#17365D] hover:bg-slate-100 cursor-pointer"
                                                                    title="Download"
                                                                >
                                                                    <Download className="w-3.5 h-3.5" />
                                                                </button>
                                                                {canUpdate && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            try {
                                                                                await archiveDocument(doc.id, true);
                                                                                toast.success("Archived.");
                                                                                loadContents();
                                                                                loadOverview();
                                                                            } catch (err) {
                                                                                toast.error(err.response?.data?.message || "Failed to archive document.");
                                                                            }
                                                                        }}
                                                                        className="p-1.5 rounded-lg text-[#5B6573] hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                                                        title="Archive"
                                                                    >
                                                                        <Archive className="w-3.5 h-3.5" />
                                                                    </button>
                                                                )}
                                                                {canDelete && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            try {
                                                                                await trashDocument(doc.id);
                                                                                toast.success("Moved to trash.");
                                                                                loadContents();
                                                                                loadOverview();
                                                                            } catch (err) {
                                                                                toast.error(err.response?.data?.message || "Failed to move document to trash.");
                                                                            }
                                                                        }}
                                                                        className="p-1.5 rounded-lg text-[#5B6573] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                                                        title="Move to Trash"
                                                                    >
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                        {(viewMode === "archived" || viewMode === "trash") && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    onClick={async () => {
                                                                        try {
                                                                            await restoreDocument(doc.id);
                                                                            toast.success("Document restored.");
                                                                            loadContents();
                                                                            loadOverview();
                                                                        } catch (err) {
                                                                            toast.error(err.response?.data?.message || "Failed to restore document.");
                                                                        }
                                                                    }}
                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold cursor-pointer"
                                                                >
                                                                    <RotateCcw className="w-3 h-3" /> Restore
                                                                </button>
                                                                {viewMode === "trash" && canDelete && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            try {
                                                                                await purgeDocument(doc.id);
                                                                                toast.success("Permanently destroyed.");
                                                                                loadContents();
                                                                                loadOverview();
                                                                            } catch (err) {
                                                                                toast.error(err.response?.data?.message || "Failed to purge document.");
                                                                            }
                                                                        }}
                                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer"
                                                                    >
                                                                        Purge
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {documents.length > 0 && layoutMode === "list" && (
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto">
                                    <table className="w-full text-left border-collapse">
                                        <thead className="org-themed-thead">
                                            <tr className="border-b border-[#E2E8F0] bg-[#F6F8FB] text-[11px] font-bold uppercase text-[#5B6573]">
                                                <th className="py-3 px-4">Document</th>
                                                <th className="py-3 px-4">Classification</th>
                                                <th className="py-3 px-4">Priority</th>
                                                <th className="py-3 px-4">Size</th>
                                                <th className="py-3 px-4 text-right">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#E2E8F0] text-xs">
                                            {documents.map((doc) => (
                                                <tr
                                                    key={doc.id}
                                                    onClick={() => navigate(`/documents/${doc.id}`)}
                                                    className="hover:bg-[#F6F8FB] cursor-pointer"
                                                >
                                                    <td className="py-3 px-4">
                                                        <div className="font-bold text-[#17212F]">{doc.title}</div>
                                                        <div className="text-[11px] text-[#5B6573]">
                                                            {doc.doc_code} • {doc.original_filename}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <ClassificationBadge level={doc.classification_key} />
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <PriorityBadge priority={doc.priority} />
                                                    </td>
                                                    <td className="py-3 px-4 text-[#5B6573]">{formatBytes(doc.size_bytes)}</td>
                                                    <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                                                        <div className="inline-flex items-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => navigate(`/documents/${doc.id}`)}
                                                                className="px-2 py-1 rounded-lg bg-[#F6F8FB] text-[#17365D] font-bold text-[11px] cursor-pointer"
                                                            >
                                                                Open
                                                            </button>
                                                            {viewMode === "active" && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSafeDownload(doc)}
                                                                        className="px-2 py-1 rounded-lg bg-[#F6F8FB] text-[#17365D] font-bold text-[11px] cursor-pointer"
                                                                    >
                                                                        Download
                                                                    </button>
                                                                    {canUpdate && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                try {
                                                                                    await archiveDocument(doc.id, true);
                                                                                    toast.success("Archived.");
                                                                                    loadContents();
                                                                                    loadOverview();
                                                                                } catch (err) {
                                                                                    toast.error(err.response?.data?.message || "Failed to archive document.");
                                                                                }
                                                                            }}
                                                                            className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 font-bold text-[11px] cursor-pointer"
                                                                        >
                                                                            Archive
                                                                        </button>
                                                                    )}
                                                                    {canDelete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                try {
                                                                                    await trashDocument(doc.id);
                                                                                    toast.success("Moved to trash.");
                                                                                    loadContents();
                                                                                    loadOverview();
                                                                                } catch (err) {
                                                                                    toast.error(err.response?.data?.message || "Failed to move document to trash.");
                                                                                }
                                                                            }}
                                                                            className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px] cursor-pointer"
                                                                        >
                                                                            Trash
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                            {(viewMode === "archived" || viewMode === "trash") && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={async () => {
                                                                            try {
                                                                                await restoreDocument(doc.id);
                                                                                toast.success("Restored.");
                                                                                loadContents();
                                                                                loadOverview();
                                                                            } catch (err) {
                                                                                toast.error(err.response?.data?.message || "Failed to restore document.");
                                                                            }
                                                                        }}
                                                                        className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[11px] cursor-pointer"
                                                                    >
                                                                        Restore
                                                                    </button>
                                                                    {viewMode === "trash" && canDelete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                try {
                                                                                    await purgeDocument(doc.id);
                                                                                    toast.success("Permanently destroyed.");
                                                                                    loadContents();
                                                                                    loadOverview();
                                                                                } catch (err) {
                                                                                    toast.error(err.response?.data?.message || "Failed to purge document.");
                                                                                }
                                                                            }}
                                                                            className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px] cursor-pointer"
                                                                        >
                                                                            Purge
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </main>
            </div>

            {/* Upload Modal (DOC-03) */}
            <UploadDocumentModal
                isOpen={showUploadModal}
                onClose={() => {
                    setShowUploadModal(false);
                    setDroppedFiles([]);
                }}
                spaceId={selectedSpaceId}
                spaceName={selectedSpace?.name}
                folderId={currentFolderId}
                initialFiles={droppedFiles}
                onUploaded={() => {
                    loadContents();
                    loadOverview();
                }}
            />

            {/* New Folder Modal */}
            {showNewFolderModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateFolder} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 w-full max-w-md space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">Create Folder</h3>
                            <button type="button" onClick={() => setShowNewFolderModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <input
                            type="text"
                            autoFocus
                            required
                            value={newFolderName}
                            onChange={(e) => setNewFolderName(e.target.value)}
                            placeholder="Folder name (e.g. Q4 Board Packets)"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setShowNewFolderModal(false)} className="px-3 py-2 text-xs font-bold text-[#5B6573] cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Create
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Rename Folder Modal */}
            {renamingFolder && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleRenameFolder} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 w-full max-w-md space-y-4">
                        <h3 className="text-sm font-bold text-[#17212F]">Rename Folder</h3>
                        <input
                            type="text"
                            autoFocus
                            required
                            value={renamingFolder.name}
                            onChange={(e) => setRenamingFolder((r) => ({ ...r, name: e.target.value }))}
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0] focus:outline-none focus:border-[#2878C7]"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setRenamingFolder(null)} className="px-3 py-2 text-xs font-bold text-[#5B6573] cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Save Name
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Create Team Space Modal */}
            {showTeamModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateTeam} className="bg-white rounded-2xl border border-[#E2E8F0] p-5 w-full max-w-md space-y-3">
                        <h3 className="text-sm font-bold text-[#17212F]">Create Team Document Space</h3>
                        <input
                            type="text"
                            required
                            value={teamForm.name}
                            onChange={(e) => setTeamForm((f) => ({ ...f, name: e.target.value }))}
                            placeholder="Team Name (e.g. Security Engineering)"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <textarea
                            rows={2}
                            value={teamForm.description}
                            onChange={(e) => setTeamForm((f) => ({ ...f, description: e.target.value }))}
                            placeholder="Purpose of this team repository"
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                        />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setShowTeamModal(false)} className="px-3 py-2 text-xs font-bold text-[#5B6573] cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Create Team Space
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Storage Quota & File Policy Modal (Admin) */}
            {showPolicyModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSavePolicy} className="bg-white rounded-2xl border border-[#E2E8F0] p-6 w-full max-w-lg space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#17212F]">Storage Quotas &amp; File Type Policies</h3>
                            <button type="button" onClick={() => setShowPolicyModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Scope</label>
                                <select
                                    value={policyForm.scopeType}
                                    onChange={(e) => {
                                        const nextScope = e.target.value;
                                        const match = policies.find((p) => p.scope_type === nextScope);
                                        applyPolicyToForm(match, nextScope);
                                    }}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                >
                                    <option value="tenant">Tenant Default</option>
                                    <option value="company">Active Company</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Unsupported Format Handling</label>
                                <select
                                    value={policyForm.unsupportedHandlingMode}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, unsupportedHandlingMode: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                >
                                    <option value="store_no_preview">Store Safely (No Preview)</option>
                                    <option value="block_upload">Block Upload</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Max Storage Quota (GB)</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={policyForm.maxStorageGb}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, maxStorageGb: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Max File Size (MB)</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={policyForm.maxFileSizeMb}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, maxFileSizeMb: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Blocked Extensions (comma separated)</label>
                                <input
                                    type="text"
                                    value={policyForm.blockedExtensions}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, blockedExtensions: e.target.value }))}
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-bold text-[#17212F] mb-1">Allowed Extensions Allowlist (leave blank for all non-blocked)</label>
                                <input
                                    type="text"
                                    value={policyForm.allowedExtensions}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, allowedExtensions: e.target.value }))}
                                    placeholder=".pdf, .docx, .xlsx, .png, .jpg"
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                                />
                            </div>
                        </div>
                        {policies.length > 0 && (
                            <p className="text-[11px] text-[#5B6573]">Active configured policy records: {policies.length}</p>
                        )}
                        <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                            <button type="button" onClick={() => setShowPolicyModal(false)} className="px-3 py-2 text-xs font-bold text-[#5B6573] cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Save Policy
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
