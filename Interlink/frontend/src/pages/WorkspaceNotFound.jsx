import { useState } from "react";
import toast from "react-hot-toast";
import { findWorkspace } from "../api/authApi";
import { buildClientTenantUrl, getDisplayRootDomain } from "../context/TenantContext";
import { InterlinkLogo } from "../components/Sidebar";

export default function WorkspaceNotFound({ requestedSlug }) {
    const [slugInput, setSlugInput] = useState("");
    const [checking, setChecking] = useState(false);
    const rootDomain = getDisplayRootDomain();
    const rootUrl = buildClientTenantUrl(null);

    const handleFind = async (e) => {
        e.preventDefault();
        const clean = slugInput.trim().toLowerCase();
        if (!clean) {
            toast.error("Enter a workspace subdomain");
            return;
        }
        setChecking(true);
        try {
            const res = await findWorkspace(clean);
            if (res.data?.success && res.data.workspace?.slug) {
                window.location.href = buildClientTenantUrl(res.data.workspace.slug);
                return;
            }
            toast.error("Workspace not found");
        } catch (err) {
            toast.error(err.response?.data?.message || `No workspace found for "${clean}"`);
        } finally {
            setChecking(false);
        }
    };

    return (
        <div className="min-h-screen w-full flex flex-col items-center justify-center bg-gradient-to-br from-[#f8fbff] via-[#eef5ff] to-[#e4efff] px-4 py-10 text-slate-800">
            <div className="w-full max-w-md bg-white/95 backdrop-blur-xl rounded-3xl p-8 shadow-[0_24px_60px_-15px_rgba(15,45,95,0.12)] border border-white text-center">
                <div className="flex justify-center mb-5">
                    <InterlinkLogo size="md" />
                </div>

                <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-4">
                    <i className="fa-solid fa-compass text-lg"></i>
                </div>

                <h1 className="text-xl font-bold text-slate-900">Workspace Not Found</h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-2 leading-relaxed">
                    We couldn&apos;t find an organization registered at{" "}
                    <span className="font-mono font-semibold text-slate-700">
                        {requestedSlug ? `${requestedSlug}.${rootDomain}` : window.location.hostname}
                    </span>
                    .
                </p>

                <form onSubmit={handleFind} className="mt-6 text-left space-y-2.5">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Try another workspace URL
                    </label>
                    <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 focus-within:border-blue-600 focus-within:bg-white transition-all overflow-hidden">
                        <input
                            type="text"
                            value={slugInput}
                            onChange={(e) => setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                            placeholder="your-org"
                            className="flex-1 px-3.5 py-2.5 text-sm bg-transparent outline-none font-medium text-slate-800"
                        />
                        <span className="pr-3.5 text-xs font-mono text-slate-400 select-none">.{rootDomain}</span>
                    </div>
                    <button
                        type="submit"
                        disabled={checking}
                        className="w-full py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#0056cf] to-[#0284c7] hover:from-[#004ab5] hover:to-[#0273b0] transition-all cursor-pointer disabled:opacity-60"
                    >
                        {checking ? "Checking..." : "Go to Workspace"}
                    </button>
                </form>

                <div className="mt-5 pt-4 border-t border-slate-100">
                    <a
                        href={rootUrl}
                        className="text-xs font-semibold text-[#0066e6] hover:underline inline-flex items-center gap-1.5"
                    >
                        <i className="fa-solid fa-arrow-left text-[10px]"></i>
                        <span>Back to {rootDomain}</span>
                    </a>
                </div>
            </div>
        </div>
    );
}
