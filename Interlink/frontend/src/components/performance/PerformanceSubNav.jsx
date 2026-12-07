import { useNavigate, useLocation } from "react-router-dom";
import { usePermission } from "../../context/PermissionContext";
import {
    LayoutDashboard,
    Target,
    Library,
    CalendarCog,
    UserCheck,
    ClipboardCheck,
    MessageSquareHeart,
    Award,
    GraduationCap,
    BarChart3
} from "lucide-react";

export default function PerformanceSubNav({ screenId = "PERF-01" }) {
    const navigate = useNavigate();
    const location = useLocation();
    const { hasPermission, isAdmin } = usePermission();

    const tabs = [
        {
            label: "Dashboard",
            path: "/performance",
            exact: true,
            icon: LayoutDashboard,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Goals & OKRs",
            path: "/performance/goals",
            icon: Target,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "KPI Library",
            path: "/performance/kpis",
            icon: Library,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Cycle Setup",
            path: "/performance/cycles",
            icon: CalendarCog,
            visible: isAdmin || hasPermission("performance_admin", "read")
        },
        {
            label: "Self-Assessment",
            path: "/performance/self-assessment",
            icon: UserCheck,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Manager Review",
            path: "/performance/manager-review",
            icon: ClipboardCheck,
            visible: isAdmin || hasPermission("performance_reviews", "read")
        },
        {
            label: "Peer Feedback",
            path: "/performance/feedback",
            icon: MessageSquareHeart,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Skills Profile",
            path: "/performance/skills",
            icon: Award,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Development Plan",
            path: "/performance/development-plan",
            icon: GraduationCap,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Reports",
            path: "/performance/reports",
            icon: BarChart3,
            visible: isAdmin || hasPermission("performance_reports", "read")
        }
    ].filter((t) => t.visible);

    const isActive = (tab) => {
        if (tab.exact) return location.pathname === tab.path;
        return location.pathname.startsWith(tab.path);
    };

    return (
        <div className="bg-white border border-[#E2E8F0] rounded-xl px-4 py-3 mb-5 shadow-xs flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded bg-[#17365D] text-white text-[11px] font-bold tracking-wider">
                        {screenId}
                    </span>
                    <span className="text-xs font-semibold text-[#5B6573] uppercase tracking-wider">
                        Employee Performance Management
                    </span>
                </div>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {tabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = isActive(tab);
                    return (
                        <button
                            key={tab.path}
                            onClick={() => navigate(tab.path)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                active
                                    ? "bg-[#17365D] text-white shadow-xs"
                                    : "text-[#5B6573] hover:text-[#17212F] hover:bg-[#F6F8FB]"
                            }`}
                        >
                            <Icon className={`w-3.5 h-3.5 ${active ? "text-white" : "text-[#2878C7]"}`} />
                            <span>{tab.label}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
