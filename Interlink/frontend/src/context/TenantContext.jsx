import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { getTenantInfo } from "../api/authApi";
import { applyOrgThemeToRoot, writeCachedOrgBranding } from "../utils/orgTheme";

const TenantContext = createContext({
    loading: true,
    isRootDomain: true,
    tenant: null,
    notFound: false,
    requestedSlug: null,
    error: null,
    refreshTenant: async () => {}
});

export function buildClientTenantUrl(slug) {
    if (typeof window === "undefined") {
        return slug ? `https://${slug}.myinterlink.in` : "https://myinterlink.in";
    }
    const { hostname, protocol, port } = window.location;
    const isLocal = hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
    if (isLocal) {
        const portPart = port ? `:${port}` : ":5173";
        return slug ? `http://${slug}.localhost${portPart}` : `http://localhost${portPart}`;
    }

    const parts = hostname.split(".");
    const rootDomain = parts.length >= 2 ? parts.slice(-2).join(".") : "myinterlink.in";
    return slug ? `${protocol}//${slug}.${rootDomain}` : `${protocol}//${rootDomain}`;
}

export function getDisplayRootDomain() {
    if (typeof window === "undefined") return "myinterlink.in";
    const { hostname } = window.location;
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost")) {
        return "myinterlink.in";
    }
    const parts = hostname.split(".");
    return parts.length >= 2 ? parts.slice(-2).join(".") : "myinterlink.in";
}

export function TenantProvider({ children }) {
    const [state, setState] = useState({
        loading: true,
        isRootDomain: true,
        tenant: null,
        notFound: false,
        requestedSlug: null,
        error: null
    });

    const loadTenant = useCallback(async () => {
        try {
            const res = await getTenantInfo();
            if (res.data?.success) {
                const isRoot = Boolean(res.data.isRootDomain);
                const tenant = res.data.tenant || null;

                if (tenant) {
                    applyOrgThemeToRoot(tenant.theme_config);
                    writeCachedOrgBranding(tenant.id, tenant);
                    document.title = `${tenant.name} — Interlink`;
                } else {
                    document.title = "Interlink — Enterprise Workspace";
                }

                setState({
                    loading: false,
                    isRootDomain: isRoot,
                    tenant,
                    notFound: false,
                    requestedSlug: null,
                    error: null
                });
                return;
            }

            setState({
                loading: false,
                isRootDomain: true,
                tenant: null,
                notFound: false,
                requestedSlug: null,
                error: res.data?.message || "Failed to load workspace"
            });
        } catch (err) {
            if (err?.response?.status === 404 && err?.response?.data?.code === "TENANT_NOT_FOUND") {
                document.title = "Workspace Not Found — Interlink";
                setState({
                    loading: false,
                    isRootDomain: false,
                    tenant: null,
                    notFound: true,
                    requestedSlug: err.response.data.slug || null,
                    error: err.response.data.message || "Workspace not found"
                });
                return;
            }

            // Fallback gracefully on transient network failure so login page still renders
            setState((prev) => ({
                ...prev,
                loading: false,
                error: err?.message || "Unable to verify workspace"
            }));
        }
    }, []);

    useEffect(() => {
        loadTenant();
        const onBrandingUpdate = () => loadTenant();
        window.addEventListener("tenant-branding-updated", onBrandingUpdate);
        window.addEventListener("org-branding-updated", onBrandingUpdate);
        return () => {
            window.removeEventListener("tenant-branding-updated", onBrandingUpdate);
            window.removeEventListener("org-branding-updated", onBrandingUpdate);
        };
    }, [loadTenant]);

    return (
        <TenantContext.Provider value={{ ...state, refreshTenant: loadTenant }}>
            {children}
        </TenantContext.Provider>
    );
}

export function useTenant() {
    return useContext(TenantContext);
}
