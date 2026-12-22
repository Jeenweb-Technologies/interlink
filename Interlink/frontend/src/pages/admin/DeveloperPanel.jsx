import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import DataTable from "../../components/DataTable";
import {
    getDeveloperStats,
    getAllOrganizations,
    updateOrganizationStatus,
    createOrganization,
    getAvailableModules,
    updateOrganizationModules,
    checkSlugAvailability,
    runTenantMigrations,
    testExternalDb,
    generateCpanelStorageScript,
    testExternalStorage,
    updateOrganizationStorage,
    getProvisioningJobStatus
} from "../../api/superadminApi";
import { buildClientTenantUrl, getDisplayRootDomain } from "../../context/TenantContext";
import {
    TENANT_MODULES,
    ALL_MODULE_KEYS,
    groupModulesByCategory
} from "../../config/moduleRegistry";

export default function DeveloperPanel() {
    const location = useLocation();
    const navigate = useNavigate();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const [stats, setStats] = useState({
        total_orgs: 0,
        pending_orgs: 0,
        approved_orgs: 0,
        rejected_orgs: 0,
        suspended_orgs: 0,
        total_users: 0,
        total_companies: 0,
        total_projects: 0
    });

    const [organizations, setOrganizations] = useState([]);
    const [multiDbMode, setMultiDbMode] = useState(false);
    const [egressIp, setEgressIp] = useState(null);
    const [migratingTenants, setMigratingTenants] = useState(false);
    const [availableModules, setAvailableModules] = useState(TENANT_MODULES);
    const [statusFilter, setStatusFilter] = useState("all");
    const [loading, setLoading] = useState(true);
    const [actionLoadingId, setActionLoadingId] = useState(null);

    // Selected organization for details modal
    const [selectedOrg, setSelectedOrg] = useState(null);

    // Status change confirmation modal state: { org, nextStatus }
    const [pendingStatusAction, setPendingStatusAction] = useState(null);

    const isPlatformOrg = useCallback(
        (org) => Number(org?.id) === 1 || (user?.organization_id && Number(org?.id) === Number(user.organization_id)),
        [user?.organization_id]
    );

    // Manage Modules Modal State
    const [modulesModalOrg, setModulesModalOrg] = useState(null);
    const [editingModules, setEditingModules] = useState([]);
    const [savingModules, setSavingModules] = useState(false);

    // Manage Storage Modal State
    const [storageModalOrg, setStorageModalOrg] = useState(null);
    const [storageModalForm, setStorageModalForm] = useState({
        storageMode: "local",
        endpointUrl: "",
        secret: "",
        storageRoot: ""
    });
    const [storageModalTest, setStorageModalTest] = useState({ testing: false, ok: null, message: "" });
    const [savingStorageModal, setSavingStorageModal] = useState(false);

    // Create Organization Modal State
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [createStep, setCreateStep] = useState(1);
    const [createLoading, setCreateLoading] = useState(false);
    const [createdCredentials, setCreatedCredentials] = useState(null);
    const [showPassword, setShowPassword] = useState(false);
    const [copiedState, setCopiedState] = useState(false);

    const allModuleKeys = useMemo(
        () => (availableModules.length ? availableModules.map((m) => m.key) : ALL_MODULE_KEYS),
        [availableModules]
    );
    const groupedModules = useMemo(
        () => groupModulesByCategory(availableModules.length ? availableModules : TENANT_MODULES),
        [availableModules]
    );

    const initialForm = useMemo(() => ({
        orgName: "",
        slug: "",
        companyName: "",
        name: "",
        email: "",
        username: "",
        password: "",
        mob_no: "",
        status: "approved",
        dbMode: "managed",
        dbHost: "",
        dbPort: "3306",
        dbName: "",
        dbUser: "",
        dbPassword: "",
        dbSslMode: "auto",
        storageMode: "local",
        storageEndpointUrl: "",
        storageSecret: "",
        storageRoot: "",
        modules: [...allModuleKeys]
    }), [allModuleKeys]);
    const [form, setForm] = useState(initialForm);
    const [slugTouched, setSlugTouched] = useState(false);
    const [slugCheck, setSlugCheck] = useState({ checking: false, available: null, message: "" });
    const [extDbTest, setExtDbTest] = useState({ testing: false, ok: null, message: "" });
    const [extStorageTest, setExtStorageTest] = useState({ testing: false, ok: null, message: "" });
    const [provisionProgress, setProvisionProgress] = useState(null); // { progress, stage, detail, error, elapsedSec }
    const provisionPollRef = useRef(null);
    const rootDomain = getDisplayRootDomain();

    const suggestSlug = (val) =>
        String(val || "")
            .toLowerCase()
            .trim()
            .replace(/[_\s]+/g, "-")
            .replace(/[^a-z0-9-]/g, "")
            .replace(/-+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 63);

    // Auto-open modal if URL has ?createOrg=true
    useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get("createOrg") === "true") {
            setIsCreateModalOpen(true);
        }
    }, [location.search]);

    const loadSeqRef = useRef(0);

    const loadData = useCallback(async () => {
        const reqSeq = ++loadSeqRef.current;
        try {
            setLoading(true);
            const [statsRes, orgsRes, modsRes] = await Promise.all([
                getDeveloperStats(),
                getAllOrganizations(statusFilter),
                getAvailableModules().catch(() => null)
            ]);

            if (reqSeq !== loadSeqRef.current) return;

            if (statsRes.data?.success) {
                setStats(statsRes.data.stats);
                setMultiDbMode(Boolean(statsRes.data.multiDbMode));
                setEgressIp(statsRes.data.egressIp || null);
            }
            if (orgsRes.data?.success) {
                setOrganizations(orgsRes.data.organizations);
            }
            if (modsRes?.data?.success && Array.isArray(modsRes.data.modules)) {
                setAvailableModules(modsRes.data.modules);
            }
        } catch (error) {
            if (reqSeq !== loadSeqRef.current) return;
            console.error("Developer panel load error:", error);
            toast.error(error.response?.data?.message || "Failed to load developer dashboard data");
        } finally {
            if (reqSeq === loadSeqRef.current) {
                setLoading(false);
            }
        }
    }, [statusFilter]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const handleStatusChange = async (orgId, newStatus) => {
        setActionLoadingId(orgId);
        try {
            const res = await updateOrganizationStatus(orgId, newStatus);
            if (res.data?.success) {
                toast.success(res.data.message || `Organization ${newStatus}!`);
                setPendingStatusAction(null);
                await loadData();
            } else {
                toast.error(res.data?.message || "Failed to update status");
            }
        } catch (error) {
            console.error("Status update error:", error);
            toast.error(error.response?.data?.message || "Failed to update status");
        } finally {
            setActionLoadingId(null);
        }
    };

    const requestStatusChange = (org, nextStatus) => {
        if (isPlatformOrg(org) && (nextStatus === "suspended" || nextStatus === "rejected")) {
            toast.error("The platform default organization cannot be suspended or rejected.");
            return;
        }
        setPendingStatusAction({ org, nextStatus });
    };

    const stopProvisionPolling = () => {
        if (provisionPollRef.current) {
            clearInterval(provisionPollRef.current);
            provisionPollRef.current = null;
        }
    };

    useEffect(() => {
        return () => stopProvisionPolling();
    }, []);

    const handleOpenCreateModal = () => {
        stopProvisionPolling();
        setCreatedCredentials(null);
        setCreateStep(1);
        setSlugTouched(false);
        setSlugCheck({ checking: false, available: null, message: "" });
        setExtDbTest({ testing: false, ok: null, message: "" });
        setExtStorageTest({ testing: false, ok: null, message: "" });
        setProvisionProgress(null);
        setForm({ ...initialForm, modules: [...allModuleKeys] });
        setIsCreateModalOpen(true);
    };

    const handleTestExternalDb = async () => {
        if (!form.dbHost.trim() || !form.dbName.trim() || !form.dbUser.trim() || !form.dbPassword) {
            toast.error("Enter remote MySQL host, database name, username, and password first.");
            return;
        }
        setExtDbTest({ testing: true, ok: null, message: "Testing remote MySQL connection & privileges..." });
        try {
            const res = await testExternalDb({
                dbHost: form.dbHost.trim(),
                dbPort: parseInt(form.dbPort, 10) || 3306,
                dbName: form.dbName.trim(),
                dbUser: form.dbUser.trim(),
                dbPassword: form.dbPassword,
                dbSslMode: form.dbSslMode
            });
            if (res.data?.egressIp) setEgressIp(res.data.egressIp);
            setExtDbTest({
                testing: false,
                ok: true,
                message: res.data?.message || "Connection & DDL privileges verified!"
            });
            toast.success("Remote MySQL connection verified!");
        } catch (err) {
            if (err.response?.data?.egressIp) setEgressIp(err.response.data.egressIp);
            const msg = err.response?.data?.message || "Could not connect to remote MySQL.";
            setExtDbTest({ testing: false, ok: false, message: msg });
            toast.error(msg);
        }
    };

    const downloadPhpBridgeScript = async ({ secret, storageRoot, onSecret }) => {
        try {
            const res = await generateCpanelStorageScript({ secret, storageRoot });
            const { secret: nextSecret, filename, script } = res.data || {};
            if (nextSecret && onSecret) onSecret(nextSecret);
            const blob = new Blob([script], { type: "application/x-php" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename || "interlink-storage.php";
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            toast.success("Downloaded interlink-storage.php! Upload it to your cPanel web folder.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to generate PHP storage bridge.");
        }
    };

    const handleTestExternalStorage = async () => {
        if (!form.storageEndpointUrl.trim() || !form.storageSecret.trim()) {
            toast.error("Enter the cPanel PHP endpoint URL and storage secret first.");
            return;
        }
        setExtStorageTest({ testing: true, ok: null, message: "Testing cPanel storage bridge (write/read/delete)..." });
        try {
            const res = await testExternalStorage({
                endpointUrl: form.storageEndpointUrl.trim(),
                secret: form.storageSecret.trim()
            });
            setExtStorageTest({
                testing: false,
                ok: true,
                message: res.data?.message || "cPanel storage bridge verified!"
            });
            toast.success("External cPanel storage verified!");
        } catch (err) {
            const msg = err.response?.data?.message || "Could not verify cPanel storage bridge.";
            setExtStorageTest({ testing: false, ok: false, message: msg });
            toast.error(msg);
        }
    };

    const handleOpenStorageModal = (org) => {
        setStorageModalOrg(org);
        setStorageModalForm({
            storageMode: org.storage_mode === "cpanel_php" ? "cpanel_php" : "local",
            endpointUrl: org.storage_endpoint_url || "",
            secret: "",
            storageRoot: org.storage_base_path || ""
        });
        setStorageModalTest({ testing: false, ok: null, message: "" });
    };

    const handleTestStorageModal = async () => {
        if (!storageModalForm.endpointUrl.trim() || !storageModalForm.secret.trim()) {
            toast.error("Enter the cPanel PHP endpoint URL and storage secret first.");
            return;
        }
        setStorageModalTest({ testing: true, ok: null, message: "Testing cPanel storage bridge..." });
        try {
            const res = await testExternalStorage({
                endpointUrl: storageModalForm.endpointUrl.trim(),
                secret: storageModalForm.secret.trim()
            });
            setStorageModalTest({
                testing: false,
                ok: true,
                message: res.data?.message || "cPanel storage bridge verified!"
            });
            toast.success("cPanel storage verified!");
        } catch (err) {
            const msg = err.response?.data?.message || "Could not verify cPanel storage bridge.";
            setStorageModalTest({ testing: false, ok: false, message: msg });
            toast.error(msg);
        }
    };

    const handleSaveStorageModal = async (e) => {
        e.preventDefault();
        if (!storageModalOrg) return;
        if (storageModalForm.storageMode === "cpanel_php" && (!storageModalForm.endpointUrl.trim() || !storageModalForm.secret.trim())) {
            toast.error("Endpoint URL and storage secret are required for cPanel storage.");
            return;
        }
        setSavingStorageModal(true);
        try {
            const res = await updateOrganizationStorage(storageModalOrg.id, {
                storageMode: storageModalForm.storageMode,
                endpointUrl: storageModalForm.endpointUrl.trim(),
                secret: storageModalForm.secret.trim(),
                storageRoot: storageModalForm.storageRoot.trim()
            });
            toast.success(res.data?.message || "Storage configuration updated.");
            setStorageModalOrg(null);
            await loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update storage configuration.");
        } finally {
            setSavingStorageModal(false);
        }
    };

    useEffect(() => {
        const clean = suggestSlug(form.slug);
        if (!isCreateModalOpen || !clean || clean.length < 3) {
            setSlugCheck({ checking: false, available: null, message: clean && clean.length < 3 ? "Minimum 3 characters" : "" });
            return;
        }
        let cancelled = false;
        setSlugCheck((prev) => ({ ...prev, checking: true }));
        const timer = setTimeout(async () => {
            try {
                const res = await checkSlugAvailability(clean);
                if (cancelled) return;
                if (res.data?.success) {
                    setSlugCheck({
                        checking: false,
                        available: Boolean(res.data.available),
                        message: res.data.message || ""
                    });
                }
            } catch {
                if (!cancelled) {
                    setSlugCheck({ checking: false, available: null, message: "" });
                }
            }
        }, 350);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [form.slug, isCreateModalOpen]);

    const toggleFormModule = (moduleKey) => {
        setForm((prev) => {
            const current = Array.isArray(prev.modules) ? prev.modules : [];
            const exists = current.includes(moduleKey);
            return {
                ...prev,
                modules: exists ? current.filter((k) => k !== moduleKey) : [...current, moduleKey]
            };
        });
    };

    const handleOpenModulesModal = (org) => {
        setModulesModalOrg(org);
        const current = Array.isArray(org.enabled_modules) ? org.enabled_modules : [...allModuleKeys];
        setEditingModules(current);
    };

    const toggleEditingModule = (moduleKey) => {
        setEditingModules((prev) =>
            prev.includes(moduleKey) ? prev.filter((k) => k !== moduleKey) : [...prev, moduleKey]
        );
    };

    const handleSaveModules = async () => {
        if (!modulesModalOrg) return;
        setSavingModules(true);
        try {
            const res = await updateOrganizationModules(modulesModalOrg.id, editingModules);
            if (res.data?.success) {
                toast.success(res.data.message || "Tenant modules updated!");
                setModulesModalOrg(null);
                await loadData();
            } else {
                toast.error(res.data?.message || "Failed to update modules");
            }
        } catch (error) {
            console.error("Update modules error:", error);
            toast.error(error.response?.data?.message || "Failed to update modules");
        } finally {
            setSavingModules(false);
        }
    };

    const handleCloseCreateModal = () => {
        stopProvisionPolling();
        setIsCreateModalOpen(false);
        setCreateStep(1);
        setCreatedCredentials(null);
        setProvisionProgress(null);
        setCopiedState(false);
        if (location.search.includes("createOrg=true")) {
            navigate(location.pathname, { replace: true });
        }
    };

    const handleNextCreateStep = () => {
        if (!form.orgName.trim() || !form.name.trim() || !form.email.trim() || !form.password) {
            toast.error("Please fill in organization name, admin name, email, and password.");
            return;
        }
        if (form.slug.trim() && slugCheck.available === false) {
            toast.error(slugCheck.message || "Please choose an available workspace subdomain.");
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
            toast.error("Please enter a valid administrator email address.");
            return;
        }
        if (form.password.length < 6) {
            toast.error("Password must be at least 6 characters long.");
            return;
        }
        const cleanMob = form.mob_no.trim();
        if (cleanMob && !/^\d{10}$/.test(cleanMob)) {
            toast.error("Phone number must be exactly 10 digits.");
            return;
        }
        if (multiDbMode && form.dbMode === "external") {
            if (!form.dbHost.trim() || !form.dbName.trim() || !form.dbUser.trim() || !form.dbPassword) {
                toast.error("Please fill in all remote MySQL connection fields.");
                return;
            }
        }
        if (multiDbMode && form.storageMode === "cpanel_php") {
            if (!form.storageEndpointUrl.trim() || !form.storageSecret.trim()) {
                toast.error("Please enter the cPanel storage endpoint URL and secret key.");
                return;
            }
        }
        setCreateStep(2);
    };

    const handleGeneratePassword = () => {
        const randomDigits = Math.floor(1000 + Math.random() * 9000);
        const generated = `Client#${randomDigits}!`;
        setForm(prev => ({ ...prev, password: generated }));
        toast.success("Generated secure password!");
    };

    const handleCreateSubmit = async (e) => {
        e.preventDefault();
        if (!form.orgName.trim() || !form.name.trim() || !form.email.trim() || !form.password) {
            toast.error("Please fill in organization name, admin name, email, and password.");
            return;
        }

        if (form.password.length < 6) {
            toast.error("Password must be at least 6 characters long.");
            return;
        }

        const cleanMob = form.mob_no.trim();
        if (cleanMob && !/^\d{10}$/.test(cleanMob)) {
            toast.error("Phone number must be exactly 10 digits.");
            return;
        }

        setCreateLoading(true);
        setProvisionProgress(
            multiDbMode
                ? { progress: 2, stage: "Starting workspace provisioning...", detail: form.orgName.trim(), error: null, elapsedSec: 0 }
                : null
        );
        const startedAt = Date.now();

        try {
            const payload = {
                orgName: form.orgName.trim(),
                slug: suggestSlug(form.slug) || undefined,
                companyName: form.companyName.trim() || `${form.orgName.trim()} Main`,
                name: form.name.trim(),
                email: form.email.trim(),
                username: form.username.trim() || undefined,
                password: form.password,
                mob_no: form.mob_no.trim() || undefined,
                status: form.status,
                modules: Array.isArray(form.modules) ? form.modules : allModuleKeys,
                ...(multiDbMode ? { async: true } : {}),
                ...(multiDbMode && form.dbMode === "external"
                    ? {
                        dbMode: "external",
                        externalDb: {
                            dbHost: form.dbHost.trim(),
                            dbPort: parseInt(form.dbPort, 10) || 3306,
                            dbName: form.dbName.trim(),
                            dbUser: form.dbUser.trim(),
                            dbPassword: form.dbPassword,
                            dbSslMode: form.dbSslMode
                        }
                    }
                    : { dbMode: "managed" }),
                ...(multiDbMode && form.storageMode === "cpanel_php"
                    ? {
                        storageMode: "cpanel_php",
                        externalStorage: {
                            endpointUrl: form.storageEndpointUrl.trim(),
                            secret: form.storageSecret.trim(),
                            storageRoot: form.storageRoot.trim() || undefined
                        }
                    }
                    : { storageMode: "local" })
            };

            const res = await createOrganization(payload);
            if (res.data?.async && res.data?.jobId) {
                const jobId = res.data.jobId;
                stopProvisionPolling();
                await new Promise((resolve, reject) => {
                    const pollOnce = async () => {
                        try {
                            const jobRes = await getProvisioningJobStatus(jobId);
                            const job = jobRes.data?.job;
                            if (!job) return;
                            const elapsedSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
                            setProvisionProgress({
                                progress: job.progress || 0,
                                stage: job.stage || "Provisioning...",
                                detail: job.detail || "",
                                error: job.error || null,
                                elapsedSec
                            });
                            if (job.status === "completed") {
                                stopProvisionPolling();
                                toast.success(`Organization "${form.orgName.trim()}" provisioned successfully!`);
                                setCreatedCredentials(job.result?.credentials || null);
                                await loadData();
                                resolve();
                            } else if (job.status === "failed") {
                                stopProvisionPolling();
                                reject(new Error(job.error || "Provisioning failed"));
                            }
                        } catch (pollErr) {
                            // Tolerate brief transient poll glitches while backend is busy
                            if (pollErr?.response?.status === 404) {
                                stopProvisionPolling();
                                reject(new Error("Provisioning job expired or was interrupted."));
                            }
                        }
                    };
                    pollOnce();
                    provisionPollRef.current = setInterval(pollOnce, 900);
                });
                return;
            }

            if (res.data?.success) {
                toast.success(res.data.message || "Organization created successfully!");
                setCreatedCredentials(res.data.credentials);
                await loadData();
            } else {
                toast.error(res.data?.message || "Failed to create organization");
            }
        } catch (error) {
            console.error("Create organization error:", error);
            const msg = error.response?.data?.message || error.message || "Failed to create organization";
            setProvisionProgress((prev) => (prev ? { ...prev, error: msg } : null));
            toast.error(msg);
        } finally {
            stopProvisionPolling();
            setCreateLoading(false);
        }
    };

    const handleCopyCredentials = () => {
        if (!createdCredentials) return;
        const workspaceUrl = createdCredentials.tenantUrl || buildClientTenantUrl(createdCredentials.slug);
        const text = `Interlink Client Workspace Credentials:
Organization: ${createdCredentials.orgName}
Workspace URL: ${workspaceUrl}
Administrator: ${createdCredentials.adminName}
Email: ${createdCredentials.email}
Username: ${createdCredentials.username}
Password: ${createdCredentials.password}
Status: ${createdCredentials.status.toUpperCase()}`;

        navigator.clipboard.writeText(text);
        setCopiedState(true);
        toast.success("Credentials copied to clipboard!");
        setTimeout(() => setCopiedState(false), 3000);
    };

    // DataTable columns
    const columns = [
        {
            key: "id",
            label: "Org ID",
            render: (row) => <span className="font-mono text-xs text-slate-500 font-bold">#{row.id}</span>
        },
        {
            key: "name",
            label: "Organization & Workspace",
            render: (row) => (
                <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-700 text-blue-400 flex items-center justify-center font-bold text-sm shadow-sm shrink-0">
                        {row.name ? row.name[0].toUpperCase() : "O"}
                    </div>
                    <div>
                        <span className="font-bold text-slate-900 text-sm block leading-tight">{row.name}</span>
                        {row.slug && (
                            <a
                                href={buildClientTenantUrl(row.slug)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-mono text-indigo-600 hover:underline mt-0.5"
                            >
                                <span>{row.slug}.{rootDomain}</span>
                                <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                            </a>
                        )}
                        <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                            <i className="fa-solid fa-building text-[10px] text-slate-400"></i>
                            <span>Primary: {row.primary_company_name || `${row.name} Main`}</span>
                            {Number(row.companies_count) > 1 && (
                                <span className="bg-slate-100 text-slate-600 text-[10px] px-1.5 py-0.2 rounded font-semibold">
                                    +{Number(row.companies_count) - 1} more
                                </span>
                            )}
                            {row.db_name && (
                                <span
                                    className={`border text-[10px] px-1.5 py-0.2 rounded font-mono font-semibold ${
                                        row.deployment_type === "external_mysql"
                                            ? "bg-sky-50 text-sky-700 border-sky-200"
                                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    }`}
                                    title={row.deployment_type === "external_mysql" ? `Remote MySQL: ${row.db_host}:${row.db_port || 3306}` : "Managed Tenant DB"}
                                >
                                    {row.deployment_type === "external_mysql" ? `Ext DB: ${row.db_host}` : `DB: ${row.db_name}`}
                                </span>
                            )}
                            {multiDbMode && row.db_name && (
                                <button
                                    type="button"
                                    onClick={() => handleOpenStorageModal(row)}
                                    className={`border text-[10px] px-1.5 py-0.2 rounded font-semibold cursor-pointer transition-colors ${
                                        row.storage_mode === "cpanel_php"
                                            ? "bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100"
                                            : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                    }`}
                                    title={
                                        row.storage_mode === "cpanel_php"
                                            ? `cPanel Storage: ${row.storage_endpoint_url}`
                                            : "Click to configure external cPanel file storage"
                                    }
                                >
                                    {row.storage_mode === "cpanel_php" ? "cPanel Files" : "Local Files"}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )
        },
        {
            key: "admin_email",
            label: "Administrator Contact",
            render: (row) => (
                <div>
                    <span className="text-xs font-semibold text-slate-800 block">{row.admin_name || "Admin"}</span>
                    <a href={`mailto:${row.admin_email || row.email}`} className="text-xs text-blue-600 hover:underline">
                        {row.admin_email || row.email}
                    </a>
                    {row.admin_phone && (
                        <span className="text-[11px] text-slate-400 block">{row.admin_phone}</span>
                    )}
                </div>
            )
        },
        {
            key: "created_at",
            label: "Registered On",
            render: (row) => (
                <span className="text-xs text-slate-500 font-medium">
                    {new Date(row.created_at).toLocaleDateString(undefined, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                    })}
                </span>
            )
        },
        {
            key: "modules",
            label: "Assigned Modules",
            render: (row) => {
                const enabledCount = Array.isArray(row.enabled_modules)
                    ? row.enabled_modules.length
                    : (row.enabled_modules_count ?? allModuleKeys.length);
                const totalCount = row.total_modules_count ?? allModuleKeys.length;
                const isFull = enabledCount >= totalCount;
                return (
                    <button
                        type="button"
                        onClick={() => handleOpenModulesModal(row)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            isFull
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
                                : "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100"
                        }`}
                        title="Click to configure assigned modules for this tenant"
                    >
                        <i className="fa-solid fa-cubes text-[10px]"></i>
                        <span>{enabledCount} / {totalCount}</span>
                    </button>
                );
            }
        },
        {
            key: "status",
            label: "Status",
            render: (row) => {
                const s = row.status || "approved";
                if (s === "approved") {
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            Active
                        </span>
                    );
                }
                if (s === "pending") {
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                            Pending
                        </span>
                    );
                }
                if (s === "rejected") {
                    return (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                            Rejected
                        </span>
                    );
                }
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                        Suspended
                    </span>
                );
            }
        },
        {
            key: "actions",
            label: "Developer Actions",
            render: (row) => {
                const isLoading = actionLoadingId === row.id;
                const orgStatus = row.status || "pending";
                const protectedPlatform = isPlatformOrg(row);

                if (orgStatus === "pending") {
                    return (
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => handleOpenModulesModal(row)}
                                disabled={isLoading}
                                className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors cursor-pointer disabled:opacity-50"
                                title="Configure assigned modules"
                            >
                                Modules
                            </button>
                            <button
                                onClick={() => requestStatusChange(row, "approved")}
                                disabled={isLoading}
                                className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
                                title="Approve this organization"
                            >
                                Approve
                            </button>
                            {!protectedPlatform && (
                                <button
                                    onClick={() => requestStatusChange(row, "rejected")}
                                    disabled={isLoading}
                                    className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                                    title="Reject this organization"
                                >
                                    Reject
                                </button>
                            )}
                            <button
                                onClick={() => setSelectedOrg(row)}
                                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                                title="View details"
                            >
                                <i className="fa-solid fa-circle-info text-sm"></i>
                            </button>
                        </div>
                    );
                }

                if (orgStatus === "approved") {
                    return (
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => handleOpenModulesModal(row)}
                                disabled={isLoading}
                                className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors cursor-pointer disabled:opacity-50"
                                title="Configure assigned modules"
                            >
                                Modules
                            </button>
                            {protectedPlatform ? (
                                <span
                                    className="px-2.5 py-1 text-[11px] font-bold text-purple-700 bg-purple-50 rounded-lg border border-purple-200"
                                    title="Platform default organization cannot be suspended"
                                >
                                    Platform
                                </span>
                            ) : (
                                <button
                                    onClick={() => requestStatusChange(row, "suspended")}
                                    disabled={isLoading}
                                    className="px-2.5 py-1 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 transition-colors cursor-pointer disabled:opacity-50"
                                    title="Suspend this tenant organization"
                                >
                                    Suspend
                                </button>
                            )}
                            <button
                                onClick={() => setSelectedOrg(row)}
                                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                                title="View details"
                            >
                                <i className="fa-solid fa-circle-info text-sm"></i>
                            </button>
                        </div>
                    );
                }

                return (
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => handleOpenModulesModal(row)}
                            disabled={isLoading}
                            className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors cursor-pointer disabled:opacity-50"
                            title="Configure assigned modules"
                        >
                            Modules
                        </button>
                        <button
                            onClick={() => requestStatusChange(row, "approved")}
                            disabled={isLoading}
                            className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
                            title="Activate this organization"
                        >
                            Activate
                        </button>
                        <button
                            onClick={() => setSelectedOrg(row)}
                            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                            title="View details"
                        >
                            <i className="fa-solid fa-circle-info text-sm"></i>
                        </button>
                    </div>
                );
            }
        }
    ];

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 bg-[#F6F8FB] min-h-full">
            {/* Page Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
                <div>
                    <div className="flex items-center gap-2.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                            Developer Console Active
                        </span>
                        <span className="text-xs text-slate-300">|</span>
                        <span className="text-xs text-slate-500 font-mono">Role: {user.role || 'super_admin'}</span>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight mt-1.5 flex items-center gap-2.5">
                        <i className="fa-solid fa-laptop-code text-[#2878C7]"></i>
                        <span>Developer Panel</span>
                        {multiDbMode && (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                                Multi-DB Active
                            </span>
                        )}
                    </h1>
                </div>

                <div className="flex items-center gap-3">
                    {multiDbMode && (
                        <button
                            type="button"
                            disabled={migratingTenants}
                            onClick={async () => {
                                setMigratingTenants(true);
                                try {
                                    const res = await runTenantMigrations(false);
                                    const count = res.data?.results?.length || 0;
                                    const failed = (res.data?.results || []).filter((r) => !r.success).length;
                                    if (failed > 0) {
                                        toast.error(`Migrated ${count - failed}/${count} tenants (${failed} failed)`);
                                    } else {
                                        toast.success(`All ${count} tenant database(s) up to date!`);
                                    }
                                    await loadData();
                                } catch (err) {
                                    toast.error(err.response?.data?.message || "Failed running tenant migrations");
                                } finally {
                                    setMigratingTenants(false);
                                }
                            }}
                            className="px-3.5 py-2 rounded-xl text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                            title="Run pending schema migrations across all active tenant databases"
                        >
                            <i className={`fa-solid fa-database ${migratingTenants ? "animate-pulse" : ""}`}></i>
                            <span>{migratingTenants ? "Migrating..." : "Sync Tenant DBs"}</span>
                        </button>
                    )}
                    <button
                        onClick={handleOpenCreateModal}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 transition-all shadow-md shadow-indigo-500/25 flex items-center gap-2 cursor-pointer hover:scale-[1.02] active:scale-[0.98]"
                        title="Provision a new tenant organization workspace and admin account for a client"
                    >
                        <i className="fa-solid fa-building-circle-plus text-xs"></i>
                        <span>Create Client Org</span>
                    </button>
                    <button
                        onClick={loadData}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors shadow-sm cursor-pointer flex items-center gap-2"
                    >
                        <i className={`fa-solid fa-rotate-right ${loading ? 'animate-spin' : ''}`}></i>
                        <span>Refresh Data</span>
                    </button>
                </div>
            </div>

            {/* KPI Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div
                    onClick={() => setStatusFilter("all")}
                    className={`bg-white border rounded-2xl p-4 shadow-sm cursor-pointer transition-all ${
                        statusFilter === "all" ? "border-indigo-400 ring-2 ring-indigo-100" : "border-slate-200/80 hover:border-indigo-300"
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider">Total Tenants</p>
                        <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center text-sm">
                            <i className="fa-solid fa-sitemap"></i>
                        </div>
                    </div>
                    <p className="text-2xl font-black text-slate-900 mt-1">{stats.total_orgs}</p>
                    <span className="text-[10px] text-slate-400 font-medium mt-1 inline-block">Developer provisioned</span>
                </div>

                <div
                    onClick={() => setStatusFilter("approved")}
                    className={`bg-white border rounded-2xl p-4 shadow-sm cursor-pointer transition-all ${
                        statusFilter === "approved" ? "border-emerald-400 ring-2 ring-emerald-100" : "border-slate-200/80 hover:border-emerald-300"
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider">Active Orgs</p>
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center text-sm">
                            <i className="fa-solid fa-circle-check"></i>
                        </div>
                    </div>
                    <p className="text-2xl font-black text-slate-900 mt-1">{stats.approved_orgs}</p>
                    <span className="text-[10px] text-emerald-600 font-bold mt-1 inline-block">Live on platform</span>
                </div>

                <div
                    onClick={() => setStatusFilter("suspended")}
                    className={`bg-white border rounded-2xl p-4 shadow-sm cursor-pointer transition-all ${
                        statusFilter === "suspended" ? "border-amber-400 ring-2 ring-amber-100" : "border-slate-200/80 hover:border-amber-300"
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">Total Companies</p>
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center text-sm">
                            <i className="fa-solid fa-building"></i>
                        </div>
                    </div>
                    <p className="text-2xl font-black text-slate-900 mt-1">{stats.total_companies}</p>
                    <span className="text-[10px] text-slate-400 font-medium mt-1 inline-block">
                        {stats.suspended_orgs > 0 ? `${stats.suspended_orgs} suspended org(s)` : "Across all tenants"}
                    </span>
                </div>

                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Platform Users</p>
                        <div className="w-8 h-8 rounded-lg bg-slate-50 text-slate-600 flex items-center justify-center text-sm">
                            <i className="fa-solid fa-users"></i>
                        </div>
                    </div>
                    <p className="text-2xl font-black text-slate-900 mt-1">{stats.total_users}</p>
                    <span className="text-[10px] text-slate-400 font-medium mt-1 inline-block">Registered accounts</span>
                </div>
            </div>

            {/* Organization Roster Table */}
            <DataTable
                tableId="superadmin_organizations_list"
                title="Registered Organizations"
                data={organizations}
                columns={columns}
                loading={loading}
                searchPlaceholder="Search organizations by name, admin email..."
                toggleActions={
                    <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-semibold">
                        {["all", "pending", "approved", "suspended", "rejected"].map((st) => (
                            <button
                                key={st}
                                type="button"
                                onClick={() => setStatusFilter(st)}
                                className={`px-3 py-1.5 rounded-lg capitalize transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                                    statusFilter === st
                                        ? "bg-white text-blue-600 shadow-sm font-bold"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <span>{st === "approved" ? "Active" : st}</span>
                                {st === "pending" && Number(stats.pending_orgs) > 0 && (
                                    <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold">
                                        {stats.pending_orgs}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                }
                actionButton={
                    <button
                        type="button"
                        onClick={handleOpenCreateModal}
                        className="h-10 px-3.5 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer"
                        title="Provision a new client organization"
                    >
                        <i className="fa-solid fa-plus text-xs"></i>
                        <span>New Org</span>
                    </button>
                }
            />

            {/* Details Modal */}
            {selectedOrg && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 animate-in fade-in duration-150">
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                                    <i className="fa-solid fa-sitemap"></i>
                                </div>
                                <h3 className="font-bold text-slate-900 text-sm">Tenant Overview</h3>
                            </div>
                            <button
                                onClick={() => setSelectedOrg(null)}
                                className="text-slate-400 hover:text-slate-600 p-1"
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <div className="space-y-3 text-xs">
                            <div className="flex justify-between py-1 border-b border-slate-50">
                                <span className="text-slate-400">Organization Name:</span>
                                <span className="font-bold text-slate-800">{selectedOrg.name}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-50">
                                <span className="text-slate-400">Primary Company:</span>
                                <span className="font-semibold text-slate-800">{selectedOrg.primary_company_name}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-50">
                                <span className="text-slate-400">Administrator Name:</span>
                                <span className="font-semibold text-slate-800">{selectedOrg.admin_name}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-50">
                                <span className="text-slate-400">Admin Email:</span>
                                <span className="font-mono text-slate-700">{selectedOrg.admin_email}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-50">
                                <span className="text-slate-400">Registration Date:</span>
                                <span className="text-slate-700">{new Date(selectedOrg.created_at).toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-slate-50">
                                <span className="text-slate-400">Current Status:</span>
                                <span className="font-bold uppercase text-slate-800">{selectedOrg.status}</span>
                            </div>
                            {multiDbMode && (
                                <div className="flex justify-between items-center py-1 border-b border-slate-50">
                                    <span className="text-slate-400">File Storage:</span>
                                    <div className="flex items-center gap-2">
                                        <span className="font-semibold text-slate-700">
                                            {selectedOrg.storage_mode === "cpanel_php" ? "External cPanel Bridge" : "Managed Local"}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const org = selectedOrg;
                                                setSelectedOrg(null);
                                                handleOpenStorageModal(org);
                                            }}
                                            className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                                        >
                                            Configure
                                        </button>
                                    </div>
                                </div>
                            )}
                            <div className="pt-2">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-slate-400">Assigned Modules ({(selectedOrg.enabled_modules || []).length}/{allModuleKeys.length}):</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const org = selectedOrg;
                                            setSelectedOrg(null);
                                            handleOpenModulesModal(org);
                                        }}
                                        className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                                    >
                                        Configure
                                    </button>
                                </div>
                                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                                    {(selectedOrg.enabled_modules || []).map((key) => {
                                        const meta = availableModules.find((m) => m.key === key);
                                        return (
                                            <span key={key} className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                                                {meta?.label || key}
                                            </span>
                                        );
                                    })}
                                    {(selectedOrg.enabled_modules || []).length === 0 && (
                                        <span className="text-[11px] text-rose-500 font-semibold">No optional modules assigned (core admin only)</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="mt-6 flex justify-end">
                            <button
                                onClick={() => setSelectedOrg(null)}
                                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 cursor-pointer"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Manage Tenant Modules Modal */}
            {modulesModalOrg && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-3xl p-6 sm:p-7 relative my-8 animate-in zoom-in-95 duration-150">
                        <div className="flex items-start justify-between border-b border-slate-100 pb-4 mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/25 shrink-0">
                                    <i className="fa-solid fa-cubes text-base"></i>
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-slate-900 tracking-tight">
                                        Manage Modules — {modulesModalOrg.name}
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Changes apply immediately to this tenant, all its companies, and all its users.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModulesModalOrg(null)}
                                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark text-sm"></i>
                            </button>
                        </div>

                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-bold text-slate-700">
                                Selected: <span className="text-indigo-600">{editingModules.length}</span> / {allModuleKeys.length} modules
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setEditingModules([...allModuleKeys])}
                                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 cursor-pointer"
                                >
                                    Select All
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setEditingModules([])}
                                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                                >
                                    Clear All
                                </button>
                            </div>
                        </div>

                        <div className="max-h-[55vh] overflow-y-auto pr-1 space-y-4">
                            {groupedModules.map((group) => (
                                <div key={group.category} className="border border-slate-200 rounded-2xl p-3.5 bg-slate-50/50">
                                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-2.5">
                                        {group.category}
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        {group.modules.map((mod) => {
                                            const checked = editingModules.includes(mod.key);
                                            return (
                                                <label
                                                    key={mod.key}
                                                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                                                        checked
                                                            ? "bg-white border-indigo-300 shadow-2xs"
                                                            : "bg-slate-50/80 border-slate-200/80 opacity-75 hover:opacity-100"
                                                    }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleEditingModule(mod.key)}
                                                        className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <i className={`${mod.icon} text-xs ${checked ? "text-indigo-600" : "text-slate-400"}`}></i>
                                                            <span className="text-xs font-bold text-slate-800">{mod.label}</span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{mod.description}</p>
                                                    </div>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-4 mt-5 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setModulesModalOrg(null)}
                                disabled={savingModules}
                                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveModules}
                                disabled={savingModules}
                                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                                {savingModules ? (
                                    <>
                                        <i className="fa-solid fa-circle-notch fa-spin text-xs"></i>
                                        <span>Saving...</span>
                                    </>
                                ) : (
                                    <>
                                        <i className="fa-solid fa-check text-xs"></i>
                                        <span>Save Module Access</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Manage Tenant External cPanel File Storage Modal */}
            {storageModalOrg && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-2xl p-6 sm:p-7 relative my-8 animate-in zoom-in-95 duration-150">
                        <div className="flex items-start justify-between border-b border-slate-100 pb-4 mb-5">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-md shadow-teal-500/25 shrink-0">
                                    <i className="fa-solid fa-hard-drive text-base"></i>
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-slate-900 tracking-tight">
                                        File Storage — {storageModalOrg.name}
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Route uploads, chat attachments, and EDMS vault files to the client&apos;s cPanel space.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setStorageModalOrg(null)}
                                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <form onSubmit={handleSaveStorageModal} className="space-y-4">
                            <div className="flex p-1 rounded-xl bg-slate-100 border border-slate-200 w-fit">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStorageModalForm((prev) => ({ ...prev, storageMode: "local" }));
                                        setStorageModalTest({ testing: false, ok: null, message: "" });
                                    }}
                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        storageModalForm.storageMode === "local"
                                            ? "bg-white text-slate-900 shadow-2xs"
                                            : "text-slate-500 hover:text-slate-700"
                                    }`}
                                >
                                    Managed Local Storage
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setStorageModalForm((prev) => ({ ...prev, storageMode: "cpanel_php" }))}
                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                        storageModalForm.storageMode === "cpanel_php"
                                            ? "bg-white text-teal-700 shadow-2xs"
                                            : "text-slate-500 hover:text-slate-700"
                                    }`}
                                >
                                    External cPanel Storage
                                </button>
                            </div>

                            {storageModalForm.storageMode === "cpanel_php" && (
                                <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-4 space-y-3">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white/90 border border-teal-100 rounded-xl px-3 py-2.5 text-[11px] text-teal-950">
                                        <span>
                                            <strong>Step 1:</strong> Download <code className="font-mono font-bold">interlink-storage.php</code> and upload it to the client&apos;s cPanel <code className="font-mono">public_html/</code>. Files are stored outside <code className="font-mono">public_html</code>.
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                downloadPhpBridgeScript({
                                                    secret: storageModalForm.secret.trim(),
                                                    storageRoot: storageModalForm.storageRoot.trim(),
                                                    onSecret: (s) => setStorageModalForm((prev) => ({ ...prev, secret: s }))
                                                })
                                            }
                                            className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-white bg-teal-600 hover:bg-teal-700 shrink-0 cursor-pointer flex items-center gap-1.5"
                                        >
                                            <i className="fa-solid fa-download text-[10px]"></i>
                                            <span>Download PHP Bridge</span>
                                        </button>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                            cPanel Bridge URL <span className="text-red-500">*</span>
                                        </label>
                                        <input
                                            type="url"
                                            required
                                            value={storageModalForm.endpointUrl}
                                            onChange={(e) => {
                                                setStorageModalForm((prev) => ({ ...prev, endpointUrl: e.target.value }));
                                                setStorageModalTest({ testing: false, ok: null, message: "" });
                                            }}
                                            placeholder="https://files.clientdomain.com/interlink-storage.php"
                                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-teal-500"
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                Storage Secret Key <span className="text-red-500">*</span>
                                            </label>
                                            <input
                                                type="password"
                                                required
                                                value={storageModalForm.secret}
                                                onChange={(e) => {
                                                    setStorageModalForm((prev) => ({ ...prev, secret: e.target.value }));
                                                    setStorageModalTest({ testing: false, ok: null, message: "" });
                                                }}
                                                placeholder="Auto-filled on Download PHP Bridge"
                                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-teal-500"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                Custom cPanel Folder (optional)
                                            </label>
                                            <input
                                                type="text"
                                                value={storageModalForm.storageRoot}
                                                onChange={(e) => setStorageModalForm((prev) => ({ ...prev, storageRoot: e.target.value }))}
                                                placeholder="Default: ../interlink_storage"
                                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-teal-500"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                        <button
                                            type="button"
                                            disabled={storageModalTest.testing}
                                            onClick={handleTestStorageModal}
                                            className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-teal-700 bg-white border border-teal-300 hover:bg-teal-50 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                        >
                                            <i className={`fa-solid ${storageModalTest.testing ? "fa-circle-notch fa-spin" : "fa-plug-circle-check"} text-[11px]`}></i>
                                            <span>{storageModalTest.testing ? "Testing..." : "Test Storage"}</span>
                                        </button>
                                        {storageModalTest.message && (
                                            <span
                                                className={`text-[11px] font-semibold flex-1 text-right ${
                                                    storageModalTest.ok === true
                                                        ? "text-emerald-700"
                                                        : storageModalTest.ok === false
                                                        ? "text-rose-600"
                                                        : "text-slate-500"
                                                }`}
                                            >
                                                {storageModalTest.message}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setStorageModalOrg(null)}
                                    disabled={savingStorageModal}
                                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingStorageModal}
                                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
                                >
                                    {savingStorageModal ? (
                                        <>
                                            <i className="fa-solid fa-circle-notch fa-spin text-xs"></i>
                                            <span>Verifying & Saving...</span>
                                        </>
                                    ) : (
                                        <>
                                            <i className="fa-solid fa-check text-xs"></i>
                                            <span>Save Storage Settings</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Status Change Confirmation Modal */}
            {pendingStatusAction && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-150">
                        <div className="flex items-start gap-3">
                            <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-base ${
                                    pendingStatusAction.nextStatus === "approved"
                                        ? "bg-emerald-50 text-emerald-600 border border-emerald-200"
                                        : pendingStatusAction.nextStatus === "rejected"
                                        ? "bg-rose-50 text-rose-600 border border-rose-200"
                                        : "bg-amber-50 text-amber-600 border border-amber-200"
                                }`}
                            >
                                <i
                                    className={`fa-solid ${
                                        pendingStatusAction.nextStatus === "approved"
                                            ? "fa-circle-check"
                                            : "fa-triangle-exclamation"
                                    }`}
                                ></i>
                            </div>
                            <div className="flex-1 min-w-0">
                                <h3 className="text-base font-bold text-slate-900">
                                    {pendingStatusAction.nextStatus === "suspended"
                                        ? "Suspend Organization?"
                                        : pendingStatusAction.nextStatus === "rejected"
                                        ? "Reject Organization?"
                                        : "Activate Organization?"}
                                </h3>
                                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                    {pendingStatusAction.nextStatus === "suspended"
                                        ? `Suspending "${pendingStatusAction.org.name}" (#${pendingStatusAction.org.id}) will block all users in this organization from signing in until reactivated.`
                                        : pendingStatusAction.nextStatus === "rejected"
                                        ? `Rejecting "${pendingStatusAction.org.name}" (#${pendingStatusAction.org.id}) will decline access for all users in this organization.`
                                        : `Activating "${pendingStatusAction.org.name}" (#${pendingStatusAction.org.id}) will allow active users in this organization to sign in.`}
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setPendingStatusAction(null)}
                                disabled={actionLoadingId === pendingStatusAction.org.id}
                                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => handleStatusChange(pendingStatusAction.org.id, pendingStatusAction.nextStatus)}
                                disabled={actionLoadingId === pendingStatusAction.org.id}
                                className={`px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5 ${
                                    pendingStatusAction.nextStatus === "approved"
                                        ? "bg-emerald-600 hover:bg-emerald-700"
                                        : pendingStatusAction.nextStatus === "rejected"
                                        ? "bg-rose-600 hover:bg-rose-700"
                                        : "bg-amber-600 hover:bg-amber-700"
                                }`}
                            >
                                {actionLoadingId === pendingStatusAction.org.id && (
                                    <i className="fa-solid fa-circle-notch fa-spin text-xs"></i>
                                )}
                                <span>
                                    {pendingStatusAction.nextStatus === "suspended"
                                        ? "Confirm Suspend"
                                        : pendingStatusAction.nextStatus === "rejected"
                                        ? "Confirm Reject"
                                        : "Confirm Activate"}
                                </span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Create Client Organization Modal (2-Stage Wizard) */}
            {isCreateModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
                        {/* Modal Header */}
                        <div className="shrink-0 px-6 pt-5 pb-4 border-b border-slate-100 bg-white">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/25 shrink-0">
                                        <i className="fa-solid fa-building-circle-plus text-base"></i>
                                    </div>
                                    <div>
                                        <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                                            {createdCredentials ? "Client Workspace Provisioned!" : "Create Organization for Client"}
                                        </h3>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {createdCredentials
                                                ? "The organization and administrator credentials are ready to share."
                                                : createStep === 1
                                                    ? "Step 1 of 2: Enter organization details and primary administrator account."
                                                    : "Step 2 of 2: Select which modules this tenant, its companies, and its users can access."}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleCloseCreateModal}
                                    className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    title="Close dialog"
                                >
                                    <i className="fa-solid fa-xmark text-sm"></i>
                                </button>
                            </div>

                            {!createdCredentials && (
                                <div className="mt-4 flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setCreateStep(1)}
                                        className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                            createStep === 1
                                                ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                                                : "bg-emerald-50/70 border-emerald-200 text-emerald-700"
                                        }`}
                                    >
                                        <span className={`w-5 h-5 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 ${
                                            createStep === 1 ? "bg-indigo-600 text-white" : "bg-emerald-600 text-white"
                                        }`}>
                                            {createStep > 1 ? <i className="fa-solid fa-check text-[10px]"></i> : "1"}
                                        </span>
                                        <span className="truncate">Organization &amp; Admin</span>
                                    </button>
                                    <i className="fa-solid fa-chevron-right text-[10px] text-slate-300 shrink-0"></i>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (createStep === 1) {
                                                handleNextCreateStep();
                                            }
                                        }}
                                        className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                            createStep === 2
                                                ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                                                : "bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300"
                                        }`}
                                    >
                                        <span className={`w-5 h-5 rounded-full text-[11px] font-black flex items-center justify-center shrink-0 ${
                                            createStep === 2 ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-600"
                                        }`}>
                                            2
                                        </span>
                                        <span className="truncate">Assign Modules ({(form.modules || []).length}/{allModuleKeys.length})</span>
                                    </button>
                                </div>
                            )}
                        </div>

                        {createdCredentials ? (
                            /* Success Credentials State */
                            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 animate-in fade-in duration-150">
                                <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 text-sm shadow-sm mt-0.5">
                                        <i className="fa-solid fa-check"></i>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <h4 className="text-xs font-bold text-emerald-900">Organization Created &amp; Activated!</h4>
                                        <p className="text-[11px] text-emerald-700 mt-0.5">
                                            The organization <strong className="text-emerald-950 font-black">"{createdCredentials.orgName}"</strong> is immediately ready for login. Copy the administrator credentials below to share with your client.
                                        </p>
                                    </div>
                                </div>

                                <div className="bg-slate-900 text-slate-200 rounded-2xl p-4 sm:p-5 border border-slate-800 space-y-2.5 font-mono text-xs">
                                    <div className="flex justify-between items-center py-1 border-b border-slate-800">
                                        <span className="text-slate-400 font-sans text-xs">Organization:</span>
                                        <span className="font-bold text-white">{createdCredentials.orgName}</span>
                                    </div>
                                    {createdCredentials.slug && (
                                        <div className="flex justify-between items-center py-1 border-b border-slate-800 gap-2">
                                            <span className="text-slate-400 font-sans text-xs">Workspace URL:</span>
                                            <a
                                                href={buildClientTenantUrl(createdCredentials.slug)}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-indigo-300 font-bold hover:underline truncate"
                                            >
                                                {createdCredentials.tenantUrl || buildClientTenantUrl(createdCredentials.slug)}
                                            </a>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center py-1 border-b border-slate-800">
                                        <span className="text-slate-400 font-sans text-xs">Administrator:</span>
                                        <span className="text-sky-300 font-bold">{createdCredentials.adminName}</span>
                                    </div>
                                    <div className="flex justify-between items-center py-1 border-b border-slate-800">
                                        <span className="text-slate-400 font-sans text-xs">Login Email:</span>
                                        <span className="text-white">{createdCredentials.email}</span>
                                    </div>
                                    <div className="flex justify-between items-center py-1 border-b border-slate-800">
                                        <span className="text-slate-400 font-sans text-xs">Username:</span>
                                        <span className="text-white font-bold">{createdCredentials.username}</span>
                                    </div>
                                    <div className="flex justify-between items-center py-1 border-b border-slate-800">
                                        <span className="text-slate-400 font-sans text-xs">Temporary Password:</span>
                                        <span className="text-amber-400 font-bold bg-amber-400/10 px-2 py-0.5 rounded border border-amber-400/20">{createdCredentials.password}</span>
                                    </div>
                                    <div className="flex justify-between items-center py-1 border-b border-slate-800">
                                        <span className="text-slate-400 font-sans text-xs">Status:</span>
                                        <span className="text-emerald-400 font-bold uppercase">{createdCredentials.status}</span>
                                    </div>
                                    <div className="pt-1">
                                        <span className="text-slate-400 font-sans text-xs block mb-1.5">
                                            Assigned Modules ({(createdCredentials.modules || []).length}):
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                            {(createdCredentials.modules || []).map((key) => {
                                                const meta = availableModules.find((m) => m.key === key);
                                                return (
                                                    <span key={key} className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 font-sans text-[10px] font-semibold">
                                                        {meta?.label || key}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>

                                <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={handleCopyCredentials}
                                        className="w-full sm:flex-1 py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        <i className={`fa-solid ${copiedState ? 'fa-check text-emerald-400' : 'fa-copy'}`}></i>
                                        <span>{copiedState ? "Copied to Clipboard!" : "Copy All Credentials"}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleCloseCreateModal}
                                        className="w-full sm:w-auto py-2.5 px-6 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                                    >
                                        Done
                                    </button>
                                </div>
                            </div>
                        ) : (
                            /* 2-Stage Create Organization Form */
                            <form
                                onSubmit={(e) => {
                                    if (createStep === 1) {
                                        e.preventDefault();
                                        handleNextCreateStep();
                                        return;
                                    }
                                    handleCreateSubmit(e);
                                }}
                                className="flex flex-col flex-1 min-h-0"
                            >
                                <div className="flex-1 overflow-y-auto px-6 py-4">
                                    {createStep === 1 ? (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 animate-in fade-in duration-150">
                                            {/* Org Name */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Organization / Client Name <span className="text-red-500">*</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    autoFocus
                                                    value={form.orgName}
                                                    onChange={(e) => {
                                                        const nextName = e.target.value;
                                                        setForm((prev) => ({
                                                            ...prev,
                                                            orgName: nextName,
                                                            slug: slugTouched ? prev.slug : suggestSlug(nextName)
                                                        }));
                                                    }}
                                                    placeholder="e.g. Stark Industries"
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                />
                                            </div>

                                            {/* Workspace Subdomain Slug */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Workspace Subdomain <span className="text-red-500">*</span>
                                                </label>
                                                <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl overflow-hidden focus-within:border-indigo-500 focus-within:bg-white transition-all">
                                                    <input
                                                        type="text"
                                                        required
                                                        value={form.slug}
                                                        onChange={(e) => {
                                                            setSlugTouched(true);
                                                            setForm((prev) => ({
                                                                ...prev,
                                                                slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 63)
                                                            }));
                                                        }}
                                                        placeholder="e.g. acme"
                                                        className="flex-1 min-w-0 bg-transparent px-3 py-2 text-xs font-mono font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none"
                                                    />
                                                    <span className="pr-3 text-[11px] font-mono text-slate-400 select-none shrink-0">
                                                        .{rootDomain}
                                                    </span>
                                                </div>
                                                {form.slug && (
                                                    <p className={`text-[10px] mt-1 font-semibold ${
                                                        slugCheck.checking
                                                            ? "text-slate-400"
                                                            : slugCheck.available === true
                                                            ? "text-emerald-600"
                                                            : slugCheck.available === false
                                                            ? "text-rose-600"
                                                            : "text-slate-400"
                                                    }`}>
                                                        {slugCheck.checking ? "Checking availability..." : slugCheck.message}
                                                    </p>
                                                )}
                                            </div>

                                            {/* Primary Company Name */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Primary Company Name <span className="text-slate-400 font-normal">(optional)</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    value={form.companyName}
                                                    onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                                                    placeholder={form.orgName ? `${form.orgName} Main` : "e.g. Stark Tech HQ"}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                />
                                            </div>

                                            {/* Admin Full Name */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Administrator Name <span className="text-red-500">*</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={form.name}
                                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                                    placeholder="e.g. Tony Stark"
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                />
                                            </div>

                                            {/* Admin Email */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Administrator Email <span className="text-red-500">*</span>
                                                </label>
                                                <input
                                                    type="email"
                                                    required
                                                    value={form.email}
                                                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                                                    placeholder="e.g. tony@stark.com"
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                />
                                            </div>

                                            {/* Admin Username */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Username <span className="text-slate-400 font-normal">(optional)</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    value={form.username}
                                                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                                                    placeholder={form.email ? form.email.split("@")[0] : "e.g. tonystark"}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                />
                                            </div>

                                            {/* Admin Phone */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Phone Number <span className="text-slate-400 font-normal">(optional, 10 digits)</span>
                                                </label>
                                                <input
                                                    type="tel"
                                                    inputMode="numeric"
                                                    maxLength={10}
                                                    value={form.mob_no}
                                                    onChange={(e) => setForm({ ...form, mob_no: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                                                    placeholder="e.g. 9876543210"
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                />
                                            </div>

                                            {/* Password + Generator */}
                                            <div>
                                                <div className="flex items-center justify-between mb-1">
                                                    <label className="text-xs font-bold text-slate-700">
                                                        Temporary Password <span className="text-red-500">*</span>
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={handleGeneratePassword}
                                                        className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer hover:underline"
                                                    >
                                                        <i className="fa-solid fa-wand-magic-sparkles text-[10px]"></i>
                                                        <span>Generate</span>
                                                    </button>
                                                </div>
                                                <div className="relative">
                                                    <input
                                                        type={showPassword ? "text" : "password"}
                                                        required
                                                        value={form.password}
                                                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                                                        placeholder="At least 6 characters"
                                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 pr-10 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowPassword(!showPassword)}
                                                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                                                    >
                                                        <i className={`fa-solid ${showPassword ? 'fa-eye-slash' : 'fa-eye'} text-xs`}></i>
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Status Selector */}
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                                    Initial Status
                                                </label>
                                                <select
                                                    value={form.status}
                                                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all cursor-pointer"
                                                >
                                                    <option value="approved">Active (Login enabled right away)</option>
                                                    <option value="suspended">Suspended (Login disabled until activated)</option>
                                                </select>
                                            </div>

                                            {/* Multi-DB Hosting Mode (Managed vs Client Remote MySQL) */}
                                            {multiDbMode && (
                                                <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-3">
                                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-800">
                                                                Database Hosting
                                                            </label>
                                                            <p className="text-[11px] text-slate-400">
                                                                Choose Interlink managed DB or client&apos;s own external cPanel MySQL database.
                                                            </p>
                                                        </div>
                                                        <div className="flex p-0.5 rounded-xl bg-slate-100 border border-slate-200 shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setForm((prev) => ({ ...prev, dbMode: "managed" }));
                                                                    setExtDbTest({ testing: false, ok: null, message: "" });
                                                                }}
                                                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                                                    form.dbMode === "managed"
                                                                        ? "bg-white text-slate-900 shadow-2xs"
                                                                        : "text-slate-500 hover:text-slate-700"
                                                                }`}
                                                            >
                                                                Managed DB
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setForm((prev) => ({ ...prev, dbMode: "external" }))}
                                                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                                                    form.dbMode === "external"
                                                                        ? "bg-white text-indigo-700 shadow-2xs"
                                                                        : "text-slate-500 hover:text-slate-700"
                                                                }`}
                                                            >
                                                                External cPanel MySQL
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {form.dbMode === "external" && (
                                                        <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 space-y-3">
                                                            <div className="text-[11px] text-indigo-900 bg-white/80 border border-indigo-100 rounded-xl px-3 py-2">
                                                                <strong>Client Remote MySQL Setup:</strong> Client creates an empty DB + user in their cPanel with <strong>ALL PRIVILEGES</strong>, and adds{" "}
                                                                <span className="font-mono font-bold text-indigo-700">
                                                                    {egressIp || "your Interlink server IP"}
                                                                </span>{" "}
                                                                in <strong>Remote MySQL®</strong>.
                                                            </div>

                                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                                                <div className="sm:col-span-2">
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        Remote MySQL Host / IP <span className="text-red-500">*</span>
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        required={form.dbMode === "external"}
                                                                        value={form.dbHost}
                                                                        onChange={(e) => {
                                                                            setForm({ ...form, dbHost: e.target.value });
                                                                            setExtDbTest({ testing: false, ok: null, message: "" });
                                                                        }}
                                                                        placeholder="e.g. 203.0.113.50 or sql.clienthost.com"
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        Port
                                                                    </label>
                                                                    <input
                                                                        type="number"
                                                                        min={1}
                                                                        max={65535}
                                                                        value={form.dbPort}
                                                                        onChange={(e) => setForm({ ...form, dbPort: e.target.value })}
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                                                                    />
                                                                </div>
                                                            </div>

                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        Database Name <span className="text-red-500">*</span>
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        required={form.dbMode === "external"}
                                                                        value={form.dbName}
                                                                        onChange={(e) => {
                                                                            setForm({ ...form, dbName: e.target.value });
                                                                            setExtDbTest({ testing: false, ok: null, message: "" });
                                                                        }}
                                                                        placeholder="e.g. client_interlink"
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        MySQL Username <span className="text-red-500">*</span>
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        required={form.dbMode === "external"}
                                                                        value={form.dbUser}
                                                                        onChange={(e) => {
                                                                            setForm({ ...form, dbUser: e.target.value });
                                                                            setExtDbTest({ testing: false, ok: null, message: "" });
                                                                        }}
                                                                        placeholder="e.g. client_iluser"
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        MySQL Password <span className="text-red-500">*</span>
                                                                    </label>
                                                                    <input
                                                                        type="password"
                                                                        required={form.dbMode === "external"}
                                                                        value={form.dbPassword}
                                                                        onChange={(e) => {
                                                                            setForm({ ...form, dbPassword: e.target.value });
                                                                            setExtDbTest({ testing: false, ok: null, message: "" });
                                                                        }}
                                                                        placeholder="Remote DB user password"
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        TLS / SSL Mode
                                                                    </label>
                                                                    <select
                                                                        value={form.dbSslMode}
                                                                        onChange={(e) => setForm({ ...form, dbSslMode: e.target.value })}
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500 cursor-pointer"
                                                                    >
                                                                        <option value="auto">Auto (Prefer TLS, fallback plain)</option>
                                                                        <option value="tls_no_verify">TLS (Self-signed / cPanel)</option>
                                                                        <option value="required">TLS Strict (Verified CA)</option>
                                                                        <option value="disabled">Disabled (Plain TCP)</option>
                                                                    </select>
                                                                </div>
                                                            </div>

                                                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                                                <button
                                                                    type="button"
                                                                    disabled={extDbTest.testing}
                                                                    onClick={handleTestExternalDb}
                                                                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-indigo-700 bg-white border border-indigo-300 hover:bg-indigo-50 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                                                >
                                                                    <i className={`fa-solid ${extDbTest.testing ? "fa-circle-notch fa-spin" : "fa-plug-circle-check"} text-[11px]`}></i>
                                                                    <span>{extDbTest.testing ? "Testing..." : "Test Connection"}</span>
                                                                </button>
                                                                {extDbTest.message && (
                                                                    <span
                                                                        className={`text-[11px] font-semibold flex-1 text-right ${
                                                                            extDbTest.ok === true
                                                                                ? "text-emerald-700"
                                                                                : extDbTest.ok === false
                                                                                ? "text-rose-600"
                                                                                : "text-slate-500"
                                                                        }`}
                                                                    >
                                                                        {extDbTest.message}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {/* File Storage Hosting Mode (Managed Local vs Client cPanel PHP Bridge) */}
                                            {multiDbMode && (
                                                <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-3">
                                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-800">
                                                                File Storage Hosting
                                                            </label>
                                                            <p className="text-[11px] text-slate-400">
                                                                Store uploads, chat attachments &amp; EDMS vault on Interlink or client&apos;s cPanel.
                                                            </p>
                                                        </div>
                                                        <div className="flex p-0.5 rounded-xl bg-slate-100 border border-slate-200 shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setForm((prev) => ({ ...prev, storageMode: "local" }));
                                                                    setExtStorageTest({ testing: false, ok: null, message: "" });
                                                                }}
                                                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                                                    form.storageMode === "local"
                                                                        ? "bg-white text-slate-900 shadow-2xs"
                                                                        : "text-slate-500 hover:text-slate-700"
                                                                }`}
                                                            >
                                                                Managed Storage
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setForm((prev) => ({ ...prev, storageMode: "cpanel_php" }))}
                                                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                                                    form.storageMode === "cpanel_php"
                                                                        ? "bg-white text-teal-700 shadow-2xs"
                                                                        : "text-slate-500 hover:text-slate-700"
                                                                }`}
                                                            >
                                                                External cPanel Storage
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {form.storageMode === "cpanel_php" && (
                                                        <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-3.5 space-y-3">
                                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white/85 border border-teal-100 rounded-xl px-3 py-2 text-[11px] text-teal-950">
                                                                <span>
                                                                    <strong>Setup:</strong> Download <code className="font-mono font-bold">interlink-storage.php</code> and upload it to cPanel <code className="font-mono">public_html/</code>.
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        downloadPhpBridgeScript({
                                                                            secret: form.storageSecret.trim(),
                                                                            storageRoot: form.storageRoot.trim(),
                                                                            onSecret: (s) => setForm((prev) => ({ ...prev, storageSecret: s }))
                                                                        })
                                                                    }
                                                                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-white bg-teal-600 hover:bg-teal-700 shrink-0 cursor-pointer flex items-center gap-1.5"
                                                                >
                                                                    <i className="fa-solid fa-download text-[10px]"></i>
                                                                    <span>Download PHP Bridge</span>
                                                                </button>
                                                            </div>

                                                            <div>
                                                                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                    cPanel Bridge URL <span className="text-red-500">*</span>
                                                                </label>
                                                                <input
                                                                    type="url"
                                                                    required={form.storageMode === "cpanel_php"}
                                                                    value={form.storageEndpointUrl}
                                                                    onChange={(e) => {
                                                                        setForm((prev) => ({ ...prev, storageEndpointUrl: e.target.value }));
                                                                        setExtStorageTest({ testing: false, ok: null, message: "" });
                                                                    }}
                                                                    placeholder="https://files.clientdomain.com/interlink-storage.php"
                                                                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-teal-500"
                                                                />
                                                            </div>

                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        Storage Secret Key <span className="text-red-500">*</span>
                                                                    </label>
                                                                    <input
                                                                        type="password"
                                                                        required={form.storageMode === "cpanel_php"}
                                                                        value={form.storageSecret}
                                                                        onChange={(e) => {
                                                                            setForm((prev) => ({ ...prev, storageSecret: e.target.value }));
                                                                            setExtStorageTest({ testing: false, ok: null, message: "" });
                                                                        }}
                                                                        placeholder="Auto-filled on Download PHP Bridge"
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-teal-500"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                                                        Custom cPanel Folder (optional)
                                                                    </label>
                                                                    <input
                                                                        type="text"
                                                                        value={form.storageRoot}
                                                                        onChange={(e) => setForm((prev) => ({ ...prev, storageRoot: e.target.value }))}
                                                                        placeholder="Default: ../interlink_storage"
                                                                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:border-teal-500"
                                                                    />
                                                                </div>
                                                            </div>

                                                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                                                <button
                                                                    type="button"
                                                                    disabled={extStorageTest.testing}
                                                                    onClick={handleTestExternalStorage}
                                                                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-teal-700 bg-white border border-teal-300 hover:bg-teal-50 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                                                                >
                                                                    <i className={`fa-solid ${extStorageTest.testing ? "fa-circle-notch fa-spin" : "fa-plug-circle-check"} text-[11px]`}></i>
                                                                    <span>{extStorageTest.testing ? "Testing..." : "Test Storage"}</span>
                                                                </button>
                                                                {extStorageTest.message && (
                                                                    <span
                                                                        className={`text-[11px] font-semibold flex-1 text-right ${
                                                                            extStorageTest.ok === true
                                                                                ? "text-emerald-700"
                                                                                : extStorageTest.ok === false
                                                                                ? "text-rose-600"
                                                                                : "text-slate-500"
                                                                        }`}
                                                                    >
                                                                        {extStorageTest.message}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="space-y-3 animate-in fade-in duration-150">
                                            {/* Compact Org Summary Strip */}
                                            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="font-bold text-slate-900 truncate">{form.orgName}</span>
                                                    <span className="text-slate-300">•</span>
                                                    <span className="text-slate-600 truncate">{form.name}</span>
                                                    <span className="text-slate-300 hidden sm:inline">•</span>
                                                    <span className="text-slate-500 font-mono text-[11px] truncate hidden sm:inline">{form.email}</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setCreateStep(1)}
                                                    className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer shrink-0"
                                                >
                                                    Edit Details
                                                </button>
                                            </div>

                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <p className="text-xs font-bold text-slate-800">
                                                        Assign Modules ({(form.modules || []).length} / {allModuleKeys.length} selected)
                                                    </p>
                                                    <p className="text-[11px] text-slate-400">
                                                        Unchecked modules are hidden &amp; blocked across this tenant, its companies, and its users.
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => setForm((prev) => ({ ...prev, modules: [...allModuleKeys] }))}
                                                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 cursor-pointer"
                                                    >
                                                        All
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setForm((prev) => ({ ...prev, modules: [] }))}
                                                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                                                    >
                                                        None
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="space-y-3 border border-slate-200 rounded-2xl p-3 bg-slate-50/50">
                                                {groupedModules.map((group) => (
                                                    <div key={group.category}>
                                                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                                                            {group.category}
                                                        </p>
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                                            {group.modules.map((mod) => {
                                                                const checked = (form.modules || []).includes(mod.key);
                                                                return (
                                                                    <label
                                                                        key={mod.key}
                                                                        className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs cursor-pointer transition-all ${
                                                                            checked
                                                                                ? "bg-white border-indigo-300 text-slate-800 font-semibold shadow-2xs"
                                                                                : "bg-slate-100/60 border-slate-200/70 text-slate-400"
                                                                        }`}
                                                                    >
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={checked}
                                                                            onChange={() => toggleFormModule(mod.key)}
                                                                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                                                        />
                                                                        <i className={`${mod.icon} text-[11px] ${checked ? "text-indigo-600" : "text-slate-400"}`}></i>
                                                                        <span className="truncate">{mod.label}</span>
                                                                    </label>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Live Provisioning Progress Bar */}
                                {provisionProgress && (
                                    <div className={`mx-6 mb-3 rounded-2xl border px-4 py-3 space-y-2 ${
                                        provisionProgress.error
                                            ? "bg-rose-50 border-rose-200"
                                            : "bg-indigo-50/70 border-indigo-200"
                                    }`}>
                                        <div className="flex items-center justify-between gap-2 text-xs">
                                            <span className={`font-bold truncate ${provisionProgress.error ? "text-rose-700" : "text-indigo-900"}`}>
                                                {provisionProgress.error ? "Provisioning Failed" : provisionProgress.stage}
                                            </span>
                                            <span className="font-mono font-bold text-slate-600 shrink-0">
                                                {provisionProgress.progress}% • {provisionProgress.elapsedSec}s
                                            </span>
                                        </div>
                                        <div className="w-full h-2.5 rounded-full bg-white/90 border border-slate-200 overflow-hidden">
                                            <div
                                                className={`h-full transition-all duration-300 rounded-full ${
                                                    provisionProgress.error
                                                        ? "bg-rose-500"
                                                        : "bg-gradient-to-r from-indigo-600 to-blue-500"
                                                }`}
                                                style={{ width: `${Math.max(4, Math.min(100, provisionProgress.progress || 0))}%` }}
                                            />
                                        </div>
                                        {provisionProgress.error ? (
                                            <p className="text-[11px] font-medium text-rose-700 break-words">
                                                {provisionProgress.error}
                                            </p>
                                        ) : provisionProgress.detail ? (
                                            <p className="text-[11px] text-indigo-700 truncate">
                                                {provisionProgress.detail}
                                            </p>
                                        ) : null}
                                    </div>
                                )}

                                {/* Sticky Modal Footer */}
                                <div className="shrink-0 flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-white">
                                    <div>
                                        {createStep === 2 && (
                                            <button
                                                type="button"
                                                onClick={() => setCreateStep(1)}
                                                disabled={createLoading}
                                                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer flex items-center gap-1.5"
                                            >
                                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                                <span>Back</span>
                                            </button>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2.5">
                                        <button
                                            type="button"
                                            onClick={handleCloseCreateModal}
                                            disabled={createLoading}
                                            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                                        >
                                            Cancel
                                        </button>

                                        {createStep === 1 ? (
                                            <button
                                                type="submit"
                                                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 transition-all shadow-md shadow-indigo-500/25 flex items-center gap-2 cursor-pointer"
                                            >
                                                <span>Next: Assign Modules</span>
                                                <i className="fa-solid fa-arrow-right text-xs"></i>
                                            </button>
                                        ) : (
                                            <button
                                                type="submit"
                                                disabled={createLoading}
                                                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 transition-all shadow-md shadow-indigo-500/25 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                                            >
                                                {createLoading ? (
                                                    <>
                                                        <i className="fa-solid fa-circle-notch fa-spin text-xs"></i>
                                                        <span>Provisioning Workspace...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <i className="fa-solid fa-check text-xs"></i>
                                                        <span>Create Organization</span>
                                                    </>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
