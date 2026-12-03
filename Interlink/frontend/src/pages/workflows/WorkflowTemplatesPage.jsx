import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { Layers, Copy, Clock, ShieldCheck, ArrowRight, Search } from "lucide-react";
import { listWorkflowTemplates, cloneWorkflowTemplate } from "../../api/workflowApi";
import { PROCESS_TYPE_META } from "../../components/workflows/workflowTokens";
import {
    ProcessBadge,
    WorkflowLoadingSkeleton,
    WorkflowEmptyState,
    WorkflowNoSearchResults,
    WorkflowErrorState,
    WorkflowPermissionDenied,
    WorkflowNavHeader
} from "../../components/workflows/workflowUi";

export default function WorkflowTemplatesPage() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [templates, setTemplates] = useState([]);
    const [processFilter, setProcessFilter] = useState("");
    const [search, setSearch] = useState("");
    const [cloningId, setCloningId] = useState(null);

    const loadTemplates = useCallback(async () => {
        try {
            setLoading(true);
            setError("");
            setPermissionDenied(false);
            const res = await listWorkflowTemplates(processFilter ? { process_type: processFilter } : {});
            setTemplates(res.data?.templates || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load workflow templates.");
        } finally {
            setLoading(false);
        }
    }, [processFilter]);

    useEffect(() => {
        const t = setTimeout(() => loadTemplates(), 0);
        return () => clearTimeout(t);
    }, [loadTemplates]);

    const handleUseTemplate = async (tpl) => {
        try {
            setCloningId(tpl.id);
            const res = await cloneWorkflowTemplate(tpl.id, {
                name: `${tpl.name} (${new Date().toLocaleDateString()})`
            });
            toast.success("Template cloned as editable draft.");
            navigate(`/workflows/designer/${res.data?.definition_id}`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to clone template.");
        } finally {
            setCloningId(null);
        }
    };

    if (permissionDenied) {
        return <WorkflowPermissionDenied onBack={() => navigate("/workflows/inbox")} />;
    }

    const filtered = templates.filter((t) => {
        if (!search.trim()) return true;
        const q = search.trim().toLowerCase();
        return (
            t.name.toLowerCase().includes(q) ||
            (t.description || "").toLowerCase().includes(q) ||
            t.process_type.toLowerCase().includes(q)
        );
    });

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4" data-screen-id="WF-04">
            <WorkflowNavHeader
                screenId="WF-04"
                title="Workflow Templates"
                subtitle="Pre-configured approval blueprints for Expenses, Timesheets, Document Review, Access Requests, and Administrative Requests."
                activePath="/workflows/templates"
                onNavigate={navigate}
            />

            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setProcessFilter("")}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                            !processFilter ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                        }`}
                    >
                        All Processes
                    </button>
                    {Object.values(PROCESS_TYPE_META).map((p) => (
                        <button
                            key={p.key}
                            type="button"
                            onClick={() => setProcessFilter(p.key)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                                processFilter === p.key ? "bg-[#17365D] text-white" : "bg-[#F6F8FB] text-[#5B6573]"
                            }`}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>

                <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#5B6573] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search templates..."
                        className="pl-8 pr-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] text-xs text-[#17212F] w-56 focus:outline-none focus:border-[#2878C7]"
                    />
                </div>
            </div>

            {loading ? (
                <WorkflowLoadingSkeleton count={4} />
            ) : error ? (
                <WorkflowErrorState message={error} onRetry={loadTemplates} />
            ) : filtered.length === 0 ? (
                search.trim() || processFilter ? (
                    <WorkflowNoSearchResults
                        query={search}
                        onClear={() => {
                            setProcessFilter("");
                            setSearch("");
                        }}
                    />
                ) : (
                    <WorkflowEmptyState
                        title="No templates available"
                        description="Create a workflow directly in the Visual Designer."
                        actionLabel="Open Designer"
                        onAction={() => navigate("/workflows/designer")}
                        icon={Layers}
                    />
                )
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filtered.map((tpl) => {
                        const steps = Array.isArray(tpl.steps_json) ? tpl.steps_json : [];
                        const sod = tpl.sod_policy_json || {};
                        return (
                            <div
                                key={tpl.id}
                                className="bg-white rounded-2xl border border-[#E2E8F0] p-5 flex flex-col justify-between gap-4 hover:border-[#2878C7]/60 transition-all"
                            >
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <ProcessBadge processType={tpl.process_type} />
                                        <span className="text-[11px] font-semibold text-[#5B6573]">
                                            {tpl.template_category}
                                        </span>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-bold text-[#17212F]">{tpl.name}</h3>
                                        <p className="text-xs text-[#5B6573] mt-1 leading-relaxed">{tpl.description}</p>
                                    </div>

                                    {/* Mini step flow preview */}
                                    <div className="bg-[#F6F8FB] rounded-xl border border-[#E2E8F0] p-3 space-y-1.5">
                                        <div className="text-[10px] font-bold uppercase text-[#5B6573]">Approval Flow</div>
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            {steps.map((s, idx) => (
                                                <div key={s.step_key || idx} className="flex items-center gap-1.5">
                                                    <span className="px-2 py-0.5 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#17212F]">
                                                        {s.step_order}. {s.step_name}
                                                        {s.execution_mode === "PARALLEL" ? " (Parallel)" : ""}
                                                    </span>
                                                    {idx < steps.length - 1 && (
                                                        <ArrowRight className="w-3 h-3 text-[#5B6573]" />
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-3 text-[11px] text-[#5B6573]">
                                        <span className="inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3 text-[#2878C7]" />
                                            Trigger: {tpl.trigger_event}
                                        </span>
                                        {sod.block_self_approval && (
                                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                                <ShieldCheck className="w-3 h-3" />
                                                SoD Protected
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    disabled={cloningId === tpl.id}
                                    onClick={() => handleUseTemplate(tpl)}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#17365D] hover:bg-[#2878C7] text-white text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
                                >
                                    <Copy className="w-3.5 h-3.5" />
                                    {cloningId === tpl.id ? "Cloning..." : "Use & Customize Template"}
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
