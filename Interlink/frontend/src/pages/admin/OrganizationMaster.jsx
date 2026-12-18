import { useState, useEffect, useRef, useMemo } from "react";
import toast from "react-hot-toast";
import { usePermission } from "../../context/PermissionContext";
import {
    getOrganizationBranding,
    updateOrganizationBranding,
} from "../../api/companyApi";
import {
    SIDEBAR_THEME_PRESETS,
    DATATABLE_THEME_PRESETS,
    DEFAULT_ORG_THEME,
    normalizeThemeConfig,
    applyOrgThemeToRoot,
    resolveOrgLogoUrl,
    getContrastTextColor,
    darkenHex,
    hexToRgba,
    writeCachedOrgBranding,
} from "../../utils/orgTheme";

async function compressBrandingImage(file, maxDimension = 1200, quality = 0.82) {
    if (!file || file.type === "image/gif") return file;
    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = objectUrl;
        });
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) return file;

        const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
        if (!blob || blob.size >= file.size) return file;

        const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
        return new File([blob], `${baseName}.webp`, { type: "image/webp", lastModified: Date.now() });
    } catch {
        return file;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

function BrandingImageField({ label, hint, existingUrl, file, removed, onFile, onRemove, previewClass, canEdit }) {
    const inputRef = useRef(null);
    const [previewUrl, setPreviewUrl] = useState(null);

    useEffect(() => {
        if (!file) {
            setPreviewUrl(null);
            return undefined;
        }
        const url = URL.createObjectURL(file);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    const src = previewUrl || (!removed ? resolveOrgLogoUrl(existingUrl) : null);

    const handleChange = (e) => {
        const picked = e.target.files?.[0];
        if (!picked) return;
        if (!picked.type.startsWith("image/") || picked.type === "image/svg+xml") {
            toast.error("Please select a PNG, JPG, WEBP, or GIF image.");
            return;
        }
        if (picked.size > 5 * 1024 * 1024) {
            toast.error(`${label} must be 5 MB or smaller.`);
            return;
        }
        onFile(picked);
    };

    return (
        <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">{label}</label>
            <div className={`${previewClass} rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden`}>
                {src ? (
                    <img src={src} alt={label} className="w-full h-full object-contain p-1.5" />
                ) : (
                    <span className="text-xs font-semibold text-slate-400">No image</span>
                )}
            </div>
            <div className="flex items-center gap-2">
                <input
                    ref={inputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleChange}
                    className="hidden"
                />
                <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => inputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                    <i className="fa-solid fa-upload mr-1.5"></i>
                    {src ? "Change" : "Upload"}
                </button>
                {src && canEdit && (
                    <button
                        type="button"
                        onClick={() => {
                            if (inputRef.current) inputRef.current.value = "";
                            onRemove();
                        }}
                        className="px-3 py-1 rounded-lg text-rose-600 hover:bg-rose-50 font-semibold text-[11px] transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-trash-can mr-1"></i>
                        Remove
                    </button>
                )}
            </div>
            <p className="text-[11px] text-slate-400">{hint}</p>
        </div>
    );
}

export default function OrganizationMaster() {
    const fileInputRef = useRef(null);
    const { hasPermission } = usePermission();
    const user = useMemo(() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "{}");
        } catch {
            return {};
        }
    }, []);
    const roleLower = String(user.role || "").toLowerCase();
    const isAdmin = roleLower === "admin" || roleLower === "super_admin" || roleLower === "super admin" || roleLower === "developer";
    const canEdit = isAdmin || hasPermission("organization_master", "update");

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [orgId, setOrgId] = useState(null);
    const [orgName, setOrgName] = useState("");
    const [existingLogoUrl, setExistingLogoUrl] = useState(null);
    const [logoFile, setLogoFile] = useState(null);
    const [logoPreviewUrl, setLogoPreviewUrl] = useState(null);
    const [removeLogo, setRemoveLogo] = useState(false);

    // Login page branding images (separate from the sidebar logo)
    const [existingLoginLogoUrl, setExistingLoginLogoUrl] = useState(null);
    const [loginLogoFile, setLoginLogoFile] = useState(null);
    const [removeLoginLogo, setRemoveLoginLogo] = useState(false);
    const [existingLoginImageUrl, setExistingLoginImageUrl] = useState(null);
    const [loginImageFile, setLoginImageFile] = useState(null);
    const [removeLoginImage, setRemoveLoginImage] = useState(false);

    const [theme, setTheme] = useState(() => normalizeThemeConfig(DEFAULT_ORG_THEME));

    useEffect(() => {
        let active = true;
        setLoading(true);
        getOrganizationBranding()
            .then((res) => {
                if (!active) return;
                if (res.data?.success && res.data.organization) {
                    const org = res.data.organization;
                    setOrgId(org.id);
                    setOrgName(org.name || "");
                    setExistingLogoUrl(org.logo_url || null);
                    setExistingLoginLogoUrl(org.login_logo_url || null);
                    setExistingLoginImageUrl(org.login_image_url || null);
                    setTheme(normalizeThemeConfig(org.theme_config));
                }
            })
            .catch((err) => {
                toast.error(err.response?.data?.message || "Failed to load organization settings");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        return () => {
            if (logoPreviewUrl) {
                URL.revokeObjectURL(logoPreviewUrl);
            }
        };
    }, [logoPreviewUrl]);

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
            toast.error("Please select a PNG, JPG, WEBP, or GIF image.");
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            toast.error("Logo image must be 5 MB or smaller.");
            return;
        }
        if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
        setLogoFile(file);
        setLogoPreviewUrl(URL.createObjectURL(file));
        setRemoveLogo(false);
    };

    const handleRemoveLogo = () => {
        if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
        setLogoFile(null);
        setLogoPreviewUrl(null);
        setRemoveLogo(true);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const handleSelectSidebarPreset = (preset) => {
        setTheme((prev) => ({
            ...prev,
            sidebar: {
                preset: preset.id,
                leftBg: preset.leftBg,
                rightBg: preset.rightBg,
                leftIconColor: preset.leftIconColor || "#CBD5E1",
                rightIconColor: preset.rightIconColor || "#E2E8F0",
                accent: preset.accent,
                text: preset.text,
            },
        }));
    };

    const handleSelectTablePreset = (preset) => {
        setTheme((prev) => ({
            ...prev,
            datatable: {
                preset: preset.id,
                headerBg: preset.headerBg,
                headerText: preset.headerText,
                headerBorder: preset.headerBorder,
                accent: preset.accent,
            },
        }));
    };

    const handleSidebarCustomColor = (field, value) => {
        setTheme((prev) => ({
            ...prev,
            sidebar: {
                ...prev.sidebar,
                preset: "custom",
                [field]: value.toUpperCase(),
            },
        }));
    };

    const handleTableCustomColor = (field, value) => {
        const upper = value.toUpperCase();
        setTheme((prev) => {
            const nextTable = {
                ...prev.datatable,
                preset: "custom",
                [field]: upper,
            };
            if (field === "headerBg") {
                nextTable.headerBorder = darkenHex(upper, 0.25);
                nextTable.headerText = getContrastTextColor(upper);
            }
            return {
                ...prev,
                datatable: nextTable,
            };
        });
    };

    const handleResetDefaults = () => {
        setTheme(normalizeThemeConfig(DEFAULT_ORG_THEME));
        toast.success("Theme reset to Interlink defaults (click Save to apply)");
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!canEdit) {
            toast.error("You only have view access to Organization Master.");
            return;
        }
        if (!orgName.trim()) {
            toast.error("Organization name is required");
            return;
        }

        setSaving(true);
        try {
            const fd = new FormData();
            fd.append("name", orgName.trim());
            fd.append("theme_config", JSON.stringify(theme));
            if (logoFile) {
                fd.append("logo", await compressBrandingImage(logoFile, 512));
            } else if (removeLogo) {
                fd.append("remove_logo", "true");
            }
            if (loginLogoFile) {
                fd.append("login_logo", await compressBrandingImage(loginLogoFile, 640));
            } else if (removeLoginLogo) {
                fd.append("remove_login_logo", "true");
            }
            if (loginImageFile) {
                fd.append("login_image", await compressBrandingImage(loginImageFile, 1100));
            } else if (removeLoginImage) {
                fd.append("remove_login_image", "true");
            }

            const res = await updateOrganizationBranding(fd);
            if (res.data?.success && res.data.organization) {
                const updated = res.data.organization;
                setOrgId(updated.id);
                setOrgName(updated.name || "");
                setExistingLogoUrl(updated.logo_url || null);
                setExistingLoginLogoUrl(updated.login_logo_url || null);
                setExistingLoginImageUrl(updated.login_image_url || null);
                setLoginLogoFile(null);
                setRemoveLoginLogo(false);
                setLoginImageFile(null);
                setRemoveLoginImage(false);
                setLogoFile(null);
                if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
                setLogoPreviewUrl(null);
                setRemoveLogo(false);
                if (fileInputRef.current) fileInputRef.current.value = "";

                const normalized = normalizeThemeConfig(updated.theme_config);
                setTheme(normalized);
                applyOrgThemeToRoot(normalized);
                writeCachedOrgBranding(updated.id, updated);
                window.dispatchEvent(new CustomEvent("org-branding-updated", { detail: updated }));
                toast.success("Organization branding & theme saved!");
            } else {
                toast.error(res.data?.message || "Failed to save organization settings");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save organization settings");
        } finally {
            setSaving(false);
        }
    };

    const effectiveLogoSrc = logoPreviewUrl || (!removeLogo ? resolveOrgLogoUrl(existingLogoUrl) : null);
    const orgInitials =
        (orgName || "ORG")
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0].toUpperCase())
            .join("") || "ORG";

    if (loading) {
        return (
            <div className="p-8 flex items-center justify-center min-h-[360px] text-slate-500 text-sm">
                <i className="fa-solid fa-circle-notch fa-spin text-blue-600 mr-2"></i>
                Loading Organization Master...
            </div>
        );
    }

    return (
        <div className="p-4 sm:p-6 lg:p-8 space-y-6 bg-[#F6F8FB] min-h-full">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-[#2878C7] flex items-center justify-center text-base shadow-2xs shrink-0">
                        <i className="fa-solid fa-palette"></i>
                    </div>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight">
                            Organization Master
                        </h1>
                        <p className="text-xs sm:text-sm text-[#5B6573] mt-0.5">
                            Customize your organization name, logo shown on the right sidebar, and color themes for Sidebars & DataTables.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                    {!canEdit && (
                        <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold">
                            <i className="fa-solid fa-eye mr-1.5"></i>
                            View Only
                        </span>
                    )}
                    {canEdit && (
                        <>
                            <button
                                type="button"
                                onClick={handleResetDefaults}
                                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs sm:text-sm transition-colors cursor-pointer"
                            >
                                <i className="fa-solid fa-rotate-left mr-1.5 text-slate-400"></i>
                                Reset Default
                            </button>
                            <button
                                type="button"
                                onClick={handleSave}
                                disabled={saving}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#17365D] hover:bg-[#102642] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all cursor-pointer disabled:opacity-60"
                            >
                                {saving ? (
                                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                                ) : (
                                    <i className="fa-solid fa-floppy-disk"></i>
                                )}
                                <span>{saving ? "Saving..." : "Save Branding & Theme"}</span>
                            </button>
                        </>
                    )}
                </div>
            </div>

            <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Left Column: Controls */}
                <fieldset disabled={!canEdit} className="xl:col-span-7 space-y-6 disabled:opacity-80">
                    {/* 1. Organization Identity Card */}
                    <section className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Organization Identity</h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Displayed on the Right Sidebar and workspace headers.
                                </p>
                            </div>
                            {orgId && (
                                <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">
                                    ORG #{orgId}
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                            {/* Logo Preview & Uploader */}
                            <div className="sm:col-span-5 flex flex-col items-center sm:items-start gap-2.5">
                                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                    Sidebar Logo
                                </label>
                                <div className="flex items-center gap-3.5">
                                    <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                                        {effectiveLogoSrc ? (
                                            <img
                                                src={effectiveLogoSrc}
                                                alt={orgName || "Organization Logo"}
                                                className="w-full h-full object-contain p-1"
                                            />
                                        ) : (
                                            <span className="text-base font-extrabold text-slate-500">
                                                {orgInitials}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp,image/gif"
                                            onChange={handleFileChange}
                                            className="hidden"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => fileInputRef.current?.click()}
                                            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-xs transition-colors cursor-pointer"
                                        >
                                            <i className="fa-solid fa-upload mr-1.5"></i>
                                            {effectiveLogoSrc ? "Change Logo" : "Upload Logo"}
                                        </button>
                                        {effectiveLogoSrc && (
                                            <button
                                                type="button"
                                                onClick={handleRemoveLogo}
                                                className="px-3 py-1 rounded-lg text-rose-600 hover:bg-rose-50 font-semibold text-[11px] transition-colors cursor-pointer text-left"
                                            >
                                                <i className="fa-solid fa-trash-can mr-1"></i>
                                                Remove Logo
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <p className="text-[11px] text-slate-400">
                                    Shown on the right sidebar. Square PNG, JPG, or WEBP (max 5 MB).
                                </p>
                            </div>

                            {/* Org Name */}
                            <div className="sm:col-span-7 space-y-1.5">
                                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                                    Organization Name *
                                </label>
                                <input
                                    type="text"
                                    value={orgName}
                                    onChange={(e) => setOrgName(e.target.value)}
                                    maxLength={150}
                                    required
                                    placeholder="e.g. Acme Global Corp"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                                />
                                <p className="text-[11px] text-slate-400">
                                    Shown directly beneath your logo on the Right Sidebar and browser tab title.
                                </p>
                            </div>
                        </div>

                        {/* Login page branding */}
                        <div className="border-t border-slate-100 pt-5 space-y-4">
                            <div>
                                <h3 className="text-sm font-bold text-slate-800">Login Page Branding</h3>
                                <p className="text-[11px] text-slate-400">
                                    Shown only on your organization's login page. Independent from the sidebar logo.
                                </p>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                <BrandingImageField
                                    label="Login Page Logo"
                                    hint="Shown above the Welcome Back heading on the login form. Wide/transparent PNG recommended (max 5 MB)."
                                    existingUrl={existingLoginLogoUrl}
                                    file={loginLogoFile}
                                    removed={removeLoginLogo}
                                    onFile={(f) => { setLoginLogoFile(f); setRemoveLoginLogo(false); }}
                                    onRemove={() => { setLoginLogoFile(null); setRemoveLoginLogo(true); }}
                                    previewClass="h-20 w-full"
                                    canEdit={canEdit}
                                />
                                <BrandingImageField
                                    label="Login Page Image"
                                    hint="Large image on the left side of the login page (e.g. storefront or brand visual). 4:3 recommended (max 5 MB)."
                                    existingUrl={existingLoginImageUrl}
                                    file={loginImageFile}
                                    removed={removeLoginImage}
                                    onFile={(f) => { setLoginImageFile(f); setRemoveLoginImage(false); }}
                                    onRemove={() => { setLoginImageFile(null); setRemoveLoginImage(true); }}
                                    previewClass="h-36 w-full"
                                    canEdit={canEdit}
                                />
                            </div>
                        </div>
                    </section>

                    {/* 2. Sidebar Theme Card */}
                    <section className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Sidebar Color Theme</h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Applies to both the Left Navigation Rail and Right Utility Sidebar.
                                </p>
                            </div>
                            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 capitalize">
                                {theme.sidebar.preset.replace(/-/g, " ")}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {SIDEBAR_THEME_PRESETS.map((preset) => {
                                const active = theme.sidebar.preset === preset.id;
                                return (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => handleSelectSidebarPreset(preset)}
                                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                            active
                                                ? "border-blue-600 ring-2 ring-blue-500/20 bg-blue-50/40"
                                                : "border-slate-200 hover:border-slate-300 bg-white"
                                        }`}
                                    >
                                        <div className="flex items-center gap-1.5 mb-2">
                                            <span
                                                className="w-5 h-5 rounded-md border border-black/10"
                                                style={{ backgroundColor: preset.leftBg }}
                                            />
                                            <span
                                                className="w-5 h-5 rounded-md border border-black/10"
                                                style={{ backgroundColor: preset.rightBg }}
                                            />
                                            <span
                                                className="w-3.5 h-3.5 rounded-full ml-auto border border-black/10"
                                                style={{ backgroundColor: preset.accent }}
                                            />
                                        </div>
                                        <p className="text-xs font-semibold text-slate-800 truncate">{preset.name}</p>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                            <ColorField
                                label="Left Rail Bg"
                                value={theme.sidebar.leftBg}
                                onChange={(val) => handleSidebarCustomColor("leftBg", val)}
                            />
                            <ColorField
                                label="Right Rail Bg"
                                value={theme.sidebar.rightBg}
                                onChange={(val) => handleSidebarCustomColor("rightBg", val)}
                            />
                            <ColorField
                                label="Active Accent"
                                value={theme.sidebar.accent}
                                onChange={(val) => handleSidebarCustomColor("accent", val)}
                            />
                            <ColorField
                                label="Left Rail Icons"
                                value={theme.sidebar.leftIconColor}
                                onChange={(val) => handleSidebarCustomColor("leftIconColor", val)}
                            />
                            <ColorField
                                label="Right Rail Icons"
                                value={theme.sidebar.rightIconColor}
                                onChange={(val) => handleSidebarCustomColor("rightIconColor", val)}
                            />
                        </div>
                    </section>

                    {/* 3. DataTable Theme Card */}
                    <section className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">DataTable Color Theme</h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Applies across all tables (Projects, Tasks, Tickets, Expenses, User Master, etc.).
                                </p>
                            </div>
                            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 capitalize">
                                {theme.datatable.preset.replace(/-/g, " ")}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {DATATABLE_THEME_PRESETS.map((preset) => {
                                const active = theme.datatable.preset === preset.id;
                                return (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => handleSelectTablePreset(preset)}
                                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                            active
                                                ? "border-blue-600 ring-2 ring-blue-500/20 bg-blue-50/40"
                                                : "border-slate-200 hover:border-slate-300 bg-white"
                                        }`}
                                    >
                                        <div className="flex items-center gap-1.5 mb-2">
                                            <span
                                                className="flex-1 h-5 rounded-md border border-black/10 flex items-center px-1.5 text-[9px] font-bold"
                                                style={{
                                                    backgroundColor: preset.headerBg,
                                                    color: preset.headerText,
                                                }}
                                            >
                                                COL
                                            </span>
                                            <span
                                                className="w-4 h-4 rounded-md border border-black/10"
                                                style={{ backgroundColor: preset.accent }}
                                            />
                                        </div>
                                        <p className="text-xs font-semibold text-slate-800 truncate">{preset.name}</p>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                            <ColorField
                                label="Header Background"
                                value={theme.datatable.headerBg}
                                onChange={(val) => handleTableCustomColor("headerBg", val)}
                            />
                            <ColorField
                                label="Header Text"
                                value={theme.datatable.headerText}
                                onChange={(val) => handleTableCustomColor("headerText", val)}
                            />
                            <ColorField
                                label="Pagination & Check Accent"
                                value={theme.datatable.accent}
                                onChange={(val) => handleTableCustomColor("accent", val)}
                            />
                        </div>
                    </section>
                </fieldset>

                {/* Right Column: Live Interactive Workspace Preview */}
                <div className="xl:col-span-5 xl:sticky xl:top-6 space-y-4">
                    <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">Live Workspace Preview</h3>
                                <p className="text-[11px] text-slate-500">
                                    Preview of Sidebars, Right Rail Branding, and DataTable.
                                </p>
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                Live
                            </span>
                        </div>

                        {/* Simulated Dual-Rail Shell */}
                        <div className="rounded-xl border border-slate-200 overflow-hidden bg-[#F6F8FB] flex h-[340px] shadow-inner">
                            {/* Mini Left Rail */}
                            <div
                                className="w-14 shrink-0 py-3 px-1.5 flex flex-col items-center justify-between border-r border-white/10 transition-colors"
                                style={{ backgroundColor: theme.sidebar.leftBg }}
                            >
                                <div className="flex flex-col items-center gap-2.5">
                                    <div
                                        className="w-7 h-7 rounded-full text-white flex items-center justify-center text-xs shadow"
                                        style={{ backgroundColor: theme.sidebar.accent }}
                                    >
                                        <i className="fa-solid fa-plus"></i>
                                    </div>
                                    <div
                                        className="w-8 h-8 rounded-lg flex items-center justify-center text-xs text-white"
                                        style={{
                                            backgroundColor: hexToRgba(theme.sidebar.accent, 0.25),
                                            outline: `2px solid ${theme.sidebar.accent}`,
                                        }}
                                    >
                                        <i className="fa-solid fa-house"></i>
                                    </div>
                                    <div
                                        className="w-8 h-8 rounded-lg flex items-center justify-center text-xs"
                                        style={{ color: theme.sidebar.leftIconColor }}
                                    >
                                        <i className="fa-solid fa-diagram-project"></i>
                                    </div>
                                    <div
                                        className="w-8 h-8 rounded-lg flex items-center justify-center text-xs"
                                        style={{ color: theme.sidebar.leftIconColor }}
                                    >
                                        <i className="fa-solid fa-comments"></i>
                                    </div>
                                </div>
                                <div className="w-7 h-7 rounded-full bg-white/15 text-[10px] font-bold text-white flex items-center justify-center">
                                    AD
                                </div>
                            </div>

                            {/* Mini Content + DataTable */}
                            <div className="flex-1 min-w-0 p-3 flex flex-col justify-between overflow-hidden">
                                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex-1 flex flex-col">
                                    <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-800">Sample Table</span>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-500">
                                                Search...
                                            </span>
                                            <span
                                                className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] shadow-2xs"
                                                style={{
                                                    backgroundColor: theme.datatable.accent,
                                                    color: getContrastTextColor(theme.datatable.accent),
                                                }}
                                            >
                                                <i className="fa-solid fa-plus"></i>
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex-1 overflow-hidden">
                                        <table className="w-full border-separate border-spacing-0 text-left">
                                            <thead>
                                                <tr>
                                                    {["Name", "Department", "Status"].map((col) => (
                                                        <th
                                                            key={col}
                                                            className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider border-b"
                                                            style={{
                                                                backgroundColor: theme.datatable.headerBg,
                                                                color: theme.datatable.headerText,
                                                                borderColor: theme.datatable.headerBorder,
                                                            }}
                                                        >
                                                            {col}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="text-[11px] text-slate-700">
                                                <tr className="border-b border-slate-100">
                                                    <td className="px-2.5 py-2 border-b border-slate-100 font-medium">Aarav Shah</td>
                                                    <td className="px-2.5 py-2 border-b border-slate-100">Engineering</td>
                                                    <td className="px-2.5 py-2 border-b border-slate-100 text-emerald-600 font-semibold">Active</td>
                                                </tr>
                                                <tr>
                                                    <td className="px-2.5 py-2 border-b border-slate-100 font-medium">Meera Nair</td>
                                                    <td className="px-2.5 py-2 border-b border-slate-100">Operations</td>
                                                    <td className="px-2.5 py-2 border-b border-slate-100 text-emerald-600 font-semibold">Active</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                    {/* Mini Pagination */}
                                    <div className="px-3 py-2 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
                                        <span>1–2 of 18</span>
                                        <div className="flex items-center gap-1">
                                            <span
                                                className="w-5 h-5 rounded flex items-center justify-center font-bold"
                                                style={{
                                                    backgroundColor: theme.datatable.accent,
                                                    color: getContrastTextColor(theme.datatable.accent),
                                                }}
                                            >
                                                1
                                            </span>
                                            <span className="w-5 h-5 rounded border border-slate-200 flex items-center justify-center">
                                                2
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Mini Right Rail (Shows Logo + Org Name) */}
                            <div
                                className="w-[72px] shrink-0 py-2.5 px-1.5 flex flex-col items-center justify-between border-l border-white/15 text-slate-100 transition-colors"
                                style={{ backgroundColor: hexToRgba(theme.sidebar.rightBg, 0.92) }}
                            >
                                <div className="flex flex-col items-center gap-2 w-full">
                                    {/* Org Logo + Name */}
                                    <div className="flex flex-col items-center gap-1 w-full">
                                        <div className="w-9 h-9 rounded-xl bg-white/95 border border-white/25 flex items-center justify-center overflow-hidden shadow-xs">
                                            {effectiveLogoSrc ? (
                                                <img
                                                    src={effectiveLogoSrc}
                                                    alt={orgName || "Org"}
                                                    className="w-full h-full object-contain p-0.5"
                                                />
                                            ) : (
                                                <span className="text-[11px] font-extrabold text-slate-800">
                                                    {orgInitials}
                                                </span>
                                            )}
                                        </div>
                                        <span
                                            className="text-[9px] leading-tight font-bold text-center line-clamp-2 break-words w-full px-0.5"
                                            style={{ color: theme.sidebar.rightIconColor }}
                                        >
                                            {orgName.trim() || "Organization"}
                                        </span>
                                    </div>

                                    <div className="w-6 h-px bg-white/15 my-0.5" />

                                    <div
                                        className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-[11px]"
                                        style={{ color: theme.sidebar.rightIconColor }}
                                    >
                                        <i className="fa-regular fa-bell"></i>
                                    </div>
                                    <div
                                        className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-[11px]"
                                        style={{ color: theme.sidebar.rightIconColor }}
                                    >
                                        <i className="fa-regular fa-calendar"></i>
                                    </div>
                                </div>

                                <div
                                    className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] text-white"
                                    style={{ backgroundColor: theme.sidebar.accent }}
                                >
                                    <i className="fa-solid fa-comment-dots"></i>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </form>
        </div>
    );
}

function ColorField({ label, value, onChange }) {
    return (
        <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 block">{label}</label>
            <div className="flex items-center gap-2 border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50/50">
                <input
                    type="color"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <input
                    type="text"
                    value={value}
                    onChange={(e) => {
                        const v = e.target.value;
                        if (/^#[0-9A-Fa-f]{0,6}$/.test(v)) onChange(v);
                    }}
                    className="w-full bg-transparent text-xs font-mono font-semibold text-slate-700 outline-none uppercase"
                    maxLength={7}
                />
            </div>
        </div>
    );
}
