import { Navigate, Outlet } from "react-router-dom";
import { usePermission } from "../context/PermissionContext";
import { useTenant } from "../context/TenantContext";
import WorkspaceNotFound from "../pages/WorkspaceNotFound";

export default function ProtectedRoute({ allowedRole, allowedModule, requiredMaster, requiredMasters, requiredAction = "read", disallowDeveloper = false }) {
    const token = localStorage.getItem("token");
    const user = JSON.parse(localStorage.getItem("user") || "null");
    const { hasPermission, hasModule, loading } = usePermission();
    const { loading: tenantLoading, tenant, isRootDomain, notFound, requestedSlug } = useTenant();

    if (notFound) {
        return <WorkspaceNotFound requestedSlug={requestedSlug} />;
    }

    if (!token || !user) {
        return <Navigate to="/" replace />;
    }

    if (loading || tenantLoading) {
        return (
            <div className="flex-1 flex items-center justify-center bg-slate-50">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-500 text-sm font-semibold">Verifying permissions...</p>
                </div>
            </div>
        );
    }

    const roleLower = String(user.role || "").toLowerCase();
    const isDeveloper = roleLower === "super admin" || roleLower === "super_admin" || roleLower === "developer";

    // Prevent stale or cross-tenant tokens from accessing another tenant subdomain
    if (tenant && !isRootDomain) {
        if (isDeveloper || Number(user.organization_id || 1) !== Number(tenant.id)) {
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            return <Navigate to="/" replace />;
        }
        if (tenant.status && tenant.status !== "approved") {
            return <Navigate to="/" replace />;
        }
    }

    // Platform developer routes are restricted to the root domain
    if (!isRootDomain && (allowedRole === "developer" || (Array.isArray(allowedRole) && allowedRole.includes("developer")))) {
        return <Navigate to="/" replace />;
    }

    if (disallowDeveloper && isDeveloper) {
        return <Navigate to="/developer" replace />;
    }

    // Tenant-level module check applies to ALL tenant users (including tenant admin)
    if (allowedModule && !isDeveloper) {
        if (!hasModule(allowedModule)) {
            return <Navigate to="/user/home" replace />;
        }
    }

    // Role check (admin, developer, or specific master permission)
    const roleMatches = Array.isArray(allowedRole)
        ? allowedRole.includes(user.role)
        : (user.role === allowedRole || (allowedRole === "admin" && (user.role === "super admin" || user.role === "super_admin")));

    if (allowedRole && !roleMatches) {
        const isAllowedByMaster = (requiredMaster && hasPermission(requiredMaster, requiredAction)) ||
                                  (requiredMasters && requiredMasters.some(m => hasPermission(m, requiredAction)));
        if (!isAllowedByMaster) {
            return <Navigate to="/user/home" replace />;
        }
    }

    // Master permission check
    if (requiredMaster && !hasPermission(requiredMaster, requiredAction)) {
        return <Navigate to="/user/home" replace />;
    }
    if (requiredMasters && !requiredMasters.some(m => hasPermission(m, requiredAction))) {
        return <Navigate to="/user/home" replace />;
    }

    return <Outlet />;
}
