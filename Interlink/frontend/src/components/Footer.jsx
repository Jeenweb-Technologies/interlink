import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import jwLogo from "../assets/jwLogo.jpeg";
import { usePermission } from "../context/PermissionContext";
import { InterlinkLogo } from "./layout/TopBar";

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
        return null;
    }
};

export default function Footer({ transparent = false }) {
    const navigate = useNavigate();
    const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString());
    const [user, setUser] = useState(() => readStoredUser());
    const { deviceInfo, loading: permissionLoading } = usePermission();
    const [loginTime] = useState(() => {
        let time = sessionStorage.getItem("loginTime");
        if (!time) {
            time = new Date().toLocaleTimeString();
            sessionStorage.setItem("loginTime", time);
        }
        return time;
    });

    useEffect(() => {
        const syncUser = () => {
            setUser(readStoredUser());
        };

        window.addEventListener("storage", syncUser);
        window.addEventListener("auth-change", syncUser);
        window.addEventListener("user-profile-synced", syncUser);

        const timer = setInterval(() => {
            setCurrentTime(new Date().toLocaleTimeString());
        }, 1000);

        return () => {
            window.removeEventListener("storage", syncUser);
            window.removeEventListener("auth-change", syncUser);
            window.removeEventListener("user-profile-synced", syncUser);
            clearInterval(timer);
        };
    }, []);

    const isDeveloper =
        user?.role === "super_admin" ||
        user?.role === "super admin" ||
        user?.role === "developer";

    const effectiveDeviceId = deviceInfo?.deviceId ?? user?.device_id ?? null;
    const effectiveDeviceStatus =
        deviceInfo?.deviceStatus !== undefined ? deviceInfo.deviceStatus : user?.device_status;

    const renderDeviceValue = () => {
        if (effectiveDeviceStatus === "approved" && effectiveDeviceId) {
            return <strong className="text-slate-700 font-mono">{effectiveDeviceId}</strong>;
        }
        if (effectiveDeviceStatus === "pending") {
            return <strong className="text-amber-600 font-semibold">Pending Approval</strong>;
        }
        if (effectiveDeviceStatus === "revoked") {
            return <strong className="text-rose-600 font-semibold">Revoked</strong>;
        }
        if (effectiveDeviceStatus === undefined && permissionLoading) {
            return <strong className="text-slate-400 font-mono">Loading...</strong>;
        }
        return <strong className="text-slate-500 font-semibold">No Device</strong>;
    };

    return (
        <footer
            className={`border-t mt-auto flex flex-col shrink-0 ${
                transparent
                    ? "bg-white/80 backdrop-blur-md border-white/50"
                    : "bg-white border-slate-200/80"
            }`}
        >
            {user && (
                <div
                    className={`border-b py-1.5 text-[10px] text-slate-500 uppercase tracking-wider ${
                        transparent
                            ? "bg-white/50 border-white/40"
                            : "bg-slate-50/80 border-slate-200/70"
                    }`}
                >
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap justify-between items-center gap-x-6 gap-y-1">
                        <span>User: <strong className="text-slate-700">{user.name}</strong></span>
                        <span>Login: <strong className="text-slate-700">{loginTime}</strong></span>
                        <span>Time: <strong className="text-slate-700">{currentTime}</strong></span>
                        <span>Device ID: {renderDeviceValue()}</span>
                    </div>
                </div>
            )}

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 w-full">
                <div className="flex flex-col sm:flex-row justify-between items-center gap-3 text-xs text-slate-500">
                    {/* Left: Interlink Brand Logo */}
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => user && navigate(isDeveloper ? "/developer" : "/user/home")}
                            className={`inline-flex items-center transition-opacity ${user ? "cursor-pointer hover:opacity-85" : "cursor-default"}`}
                            title={user ? "Go to Dashboard" : "Interlink"}
                        >
                            <InterlinkLogo size="xs" light={false} />
                        </button>
                        <span className="hidden sm:inline-block h-3.5 w-px bg-slate-200" aria-hidden="true" />
                        <span className="text-[11px] font-medium text-slate-400">
                            Enterprise Collaboration Suite
                        </span>
                    </div>

                    {/* Right: Powered by Jeenweb & Contact */}
                    <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
                        <div className="flex items-center gap-2">
                            <span className="text-[11px] font-medium text-slate-400">Powered by</span>
                            <img
                                src={jwLogo}
                                alt="Jeenweb"
                                className="h-7 w-auto rounded-sm cursor-pointer border border-slate-100 hover:opacity-90 transition-opacity"
                                onClick={() => window.open("https://www.jeenweb.com", "_blank")}
                            />
                        </div>
                        <span className="hidden sm:inline-block h-3.5 w-px bg-slate-200" aria-hidden="true" />
                        <a
                            href="mailto:info@jeenweb.com"
                            className="text-[11px] font-medium text-slate-500 hover:text-[#17365D] transition-colors"
                        >
                            info@jeenweb.com
                        </a>
                    </div>
                </div>
            </div>
        </footer>
    );
}
