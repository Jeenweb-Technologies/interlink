import { Link, useLocation, useNavigate } from "react-router-dom";
import { DashboardLayout, InterlinkLogo } from "../components/Sidebar";
import Footer from "../components/Footer";

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
        return null;
    }
};

export default function NotFound() {
    const location = useLocation();
    const navigate = useNavigate();

    const token = localStorage.getItem("token");
    const user = readStoredUser();
    const isAuthenticated = Boolean(token && user);

    const role = String(user?.role || "").toLowerCase();
    const isDeveloper = role === "developer" || role === "super_admin" || role === "super admin";
    const dashboardPath = isAuthenticated ? (isDeveloper ? "/developer" : "/user/home") : "/";

    const handleGoBack = () => {
        if (window.history.length > 1) {
            navigate(-1);
        } else {
            navigate(dashboardPath, { replace: true });
        }
    };

    const content = (
        <div
            className={`flex-1 flex items-center justify-center px-4 py-12 sm:px-6 ${
                isAuthenticated ? "min-h-[calc(100vh-11rem)]" : ""
            }`}
            data-testid="not-found-page"
        >
            <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200/90 shadow-sm p-8 sm:p-10 text-center">
                <div className="mx-auto mb-5 w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                    <i className="fa-solid fa-compass text-2xl" aria-hidden="true"></i>
                </div>

                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase bg-slate-100 text-slate-600 border border-slate-200 mb-3">
                    Error 404
                </span>

                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-2">
                    Page Not Found
                </h1>

                <p className="text-sm text-slate-500 leading-relaxed mb-5">
                    The page you are looking for does not exist, may have been moved, or the URL might be incorrect.
                </p>

                {location.pathname && (
                    <div className="mb-6 inline-flex max-w-full items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500 font-mono truncate">
                        <i className="fa-solid fa-link text-slate-400 shrink-0" aria-hidden="true"></i>
                        <span className="truncate" title={location.pathname}>
                            {location.pathname}
                        </span>
                    </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                    <Link
                        to={dashboardPath}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-colors"
                    >
                        <i className="fa-solid fa-house text-xs" aria-hidden="true"></i>
                        <span>{isAuthenticated ? "Back to Dashboard" : "Back to Login"}</span>
                    </Link>

                    <button
                        type="button"
                        onClick={handleGoBack}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-arrow-left text-xs" aria-hidden="true"></i>
                        <span>Go Back</span>
                    </button>
                </div>
            </div>
        </div>
    );

    if (isAuthenticated) {
        return <DashboardLayout>{content}</DashboardLayout>;
    }

    return (
        <div className="min-h-screen w-full flex flex-col justify-between bg-gradient-to-br from-[#f8fbff] via-[#eef5ff] to-[#e4efff] text-slate-800">
            <header className="w-full px-6 py-4 bg-white/80 backdrop-blur-sm border-b border-slate-200/80">
                <div className="max-w-7xl mx-auto flex items-center justify-between">
                    <Link to="/" className="inline-flex items-center">
                        <InterlinkLogo size="md" />
                    </Link>
                </div>
            </header>

            {content}

            <Footer />
        </div>
    );
}
