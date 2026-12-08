import { useNavigate, useLocation } from "react-router-dom";

export default function HubSubTabs({ items = [] }) {
    const navigate = useNavigate();
    const location = useLocation();

    return (
        <div className="inline-flex flex-wrap items-center gap-1 bg-white border border-[#E2E8F0] rounded-xl p-1 mb-4">
            {items.map((item) => {
                const active = location.pathname.startsWith(item.matchPrefix || item.path);
                return (
                    <button
                        key={item.path}
                        type="button"
                        onClick={() => navigate(item.path)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            active
                                ? "bg-[#2878C7] text-white shadow-xs"
                                : "text-[#5B6573] hover:text-[#17212F] hover:bg-[#F6F8FB]"
                        }`}
                    >
                        {item.label}
                    </button>
                );
            })}
        </div>
    );
}
