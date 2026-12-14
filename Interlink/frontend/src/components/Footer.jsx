import { useState, useEffect } from 'react';
import jwLogo from '../assets/jwLogo.jpeg';
import { usePermission } from '../context/PermissionContext';

const readStoredUser = () => {
    try {
        return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
        return null;
    }
};

export default function Footer() {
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

        window.addEventListener('storage', syncUser);
        window.addEventListener('auth-change', syncUser);
        window.addEventListener('user-profile-synced', syncUser);

        const timer = setInterval(() => {
            setCurrentTime(new Date().toLocaleTimeString());
        }, 1000);

        return () => {
            window.removeEventListener('storage', syncUser);
            window.removeEventListener('auth-change', syncUser);
            window.removeEventListener('user-profile-synced', syncUser);
            clearInterval(timer);
        };
    }, []);

    const effectiveDeviceId = deviceInfo?.deviceId ?? user?.device_id ?? null;
    const effectiveDeviceStatus =
        deviceInfo?.deviceStatus !== undefined ? deviceInfo.deviceStatus : user?.device_status;

    const renderDeviceValue = () => {
        if (effectiveDeviceStatus === 'approved' && effectiveDeviceId) {
            return <strong className="text-slate-700 font-mono">{effectiveDeviceId}</strong>;
        }
        if (effectiveDeviceStatus === 'pending') {
            return <strong className="text-amber-600 font-semibold">Pending Approval</strong>;
        }
        if (effectiveDeviceStatus === 'revoked') {
            return <strong className="text-rose-600 font-semibold">Revoked</strong>;
        }
        if (effectiveDeviceStatus === undefined && permissionLoading) {
            return <strong className="text-slate-400 font-mono">Loading...</strong>;
        }
        return <strong className="text-slate-500 font-semibold">No Device</strong>;
    };

    return (
        <footer className="bg-white border-t border-slate-200 mt-auto flex flex-col">
            {user && (
                <div className="bg-slate-50 border-b border-slate-200 py-1 text-[10px] text-slate-500 uppercase tracking-wider">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap justify-between items-center gap-4">
                        <span>User: <strong className="text-slate-700">{user.name}</strong></span>
                        <span>Login: <strong className="text-slate-700">{loginTime}</strong></span>
                        <span>Time: <strong className="text-slate-700">{currentTime}</strong></span>
                        <span>Device ID: {renderDeviceValue()}</span>
                    </div>
                </div>
            )}
            <div className="mx-auto px-4 sm:px-6 lg:px-8 py-2 w-full">
                <div className="flex flex-col sm:flex-row justify-between items-center gap-4 text-sm text-slate-500">
                    <div className="flex items-center gap-2">
                        <span className="font-medium">Powered by</span>
                        <img src={jwLogo} alt="Jeenweb" className="h-14 w-auto rounded-sm cursor-pointer" onClick={() => window.open("https://www.jeenweb.com", "_blank")} />
                    </div>
                    <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-6">
                        <span>
                            Email: <a href="mailto:info@jeenweb.com" className="text-slate-500">info@jeenweb.com</a>
                        </span>
                    </div>
                </div>
            </div>
        </footer>
    );
}
