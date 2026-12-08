import { useNavigate, useLocation } from "react-router-dom";
import { usePermission } from "../../context/PermissionContext";
import {
    LayoutDashboard,
    Target,
    MessageSquareHeart,
    GraduationCap,
    ClipboardCheck,
    CalendarCog,
    BarChart3
} from "lucide-react";

export default function PerformanceSubNav({ screenId = "PERF-01" }) {
    const navigate = useNavigate();
    const location = useLocation();
    const { hasPermission, isAdmin } = usePermission();

    const p = location.pathname;

    const tabs = [
        {
            label: "Overview",
            path: "/performance",
            active: p === "/performance",
            icon: LayoutDashboard,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Goals",
            path: "/performance/goals",
            active: p.startsWith("/performance/goals") || p.startsWith("/performance/kpis"),
            icon: Target,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Reviews & Feedback",
            path: "/performance/self-assessment",
            active: p.startsWith("/performance/self-assessment") || p.startsWith("/performance/feedback"),
            icon: MessageSquareHeart,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "Growth",
            path: "/performance/skills",
            active: p.startsWith("/performance/skills") || p.startsWith("/performance/development-plan"),
            icon: GraduationCap,
            visible: isAdmin || hasPermission("performance", "read")
        },
        {
            label: "My Team",
            path: "/performance/manager-review",
            active: p.startsWith("/performance/manager-review"),
            icon: ClipboardCheck,
            visible: isAdmin || hasPermission("performance_reviews", "read")
        },
        {
            label: "Cycle Setup",
            path: "/performance/cycles",
            active: p.startsWith("/performance/cycles"),
            icon: CalendarCog,
            visible: isAdmin || hasPermission("performance_admin", "read")
        },
        {
            label: "Reports",
            path: "/performance/reports",
            active: p.startsWith("/performance/reports"),
            icon: BarChart3,
            visible: isAdmin || hasPermission("performance_reports", "read")
        }
    ].filter((t) => t.visible);

    return (
        <div className="bg-white border border-[#E2E8F0] rounded-xl px-4 py-3 mb-5 shadow-xs flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded bg-[#17365D] text-white text-[11px] font-bold tracking-wider">
                        {screenId}
                    </span>
                    <span className="text-xs font-semibold text-[#5B6573] uppercase tracking-wider">
                        Performance Management
                    </span>
                </div>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {tabs.map((tab) => {
                    const Icon = tab.icon;
                    return (
                        <button
                            key={tab.path}
                            onClick={() => navigate(tab.path)}
                            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                tab.active
                                    ? "bg-[#17365D] text-white shadow-xs"
                                    : "text-[#5B6573] hover:text-[#17212F] hover:bg-[#F6F8FB]"
                            }`}
                        >
                            <Icon className={`w-3.5 h-3.5 ${tab.active ? "text-white" : "text-[#2878C7]"}`} />
                            <span>{tab.label}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
