import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { Lock, KeyRound, ArrowLeft } from "lucide-react";
import {
    accessSharedLink,
    requestDocumentMfa,
    verifyDocumentMfa,
    fetchDocumentStreamBlob
} from "../../api/documentApi";
import DocumentPreviewPane from "../../components/documents/DocumentPreviewPane";
import { ClassificationBadge, DocLoadingSkeleton } from "../../components/documents/docConstants";

export default function SharedDocumentPage() {
    const { token } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [doc, setDoc] = useState(null);
    const [shareCaps, setShareCaps] = useState({ allowDownload: false });
    const [errorState, setErrorState] = useState(null); // { code, message, documentId }
    const [password, setPassword] = useState("");
    const [otp, setOtp] = useState("");
    const [otpRequested, setOtpRequested] = useState(false);

    const resolveLink = useCallback(async (pwd = "") => {
        try {
            setLoading(true);
            setErrorState(null);
            const res = await accessSharedLink(token, pwd ? { password: pwd } : {});
            setDoc(res.data?.document || null);
            setShareCaps(res.data?.shareCapabilities || { allowDownload: false });
        } catch (err) {
            const d = err.response?.data || {};
            setErrorState({
                code: d.code || "DENIED",
                message: d.message || "Unable to open shared link.",
                documentId: d.documentId
            });
        } finally {
            setLoading(false);
        }
    }, [token]);

    useEffect(() => {
        const t = setTimeout(() => {
            resolveLink();
        }, 0);
        return () => clearTimeout(t);
    }, [resolveLink]);

    const handlePasswordSubmit = (e) => {
        e.preventDefault();
        resolveLink(password);
    };

    const handleSendMfa = async () => {
        if (!errorState?.documentId) return;
        try {
            const res = await requestDocumentMfa(errorState.documentId, "share_link");
            setOtpRequested(true);
            toast.success(res.data?.message || "Verification code sent.");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to send MFA code.");
        }
    };

    const handleVerifyMfa = async (e) => {
        e.preventDefault();
        try {
            await verifyDocumentMfa(errorState.documentId, otp);
            toast.success("MFA verified.");
            resolveLink(password);
        } catch (err) {
            toast.error(err.response?.data?.message || "Invalid code.");
        }
    };

    const handleDownload = async () => {
        if (!doc) return;
        try {
            const res = await fetchDocumentStreamBlob(doc.id, "download");
            const url = URL.createObjectURL(res.data);
            const a = document.createElement("a");
            a.href = url;
            a.download = doc.original_filename || doc.title;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err) {
            toast.error(err.response?.data?.message || "Download restricted.");
        }
    };

    if (loading) {
        return (
            <div className="p-6 bg-[#F6F8FB] min-h-full">
                <DocLoadingSkeleton count={2} />
            </div>
        );
    }

    if (errorState?.code === "SHARE_PASSWORD_REQUIRED") {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center">
                <form onSubmit={handlePasswordSubmit} className="bg-white rounded-2xl border border-[#E2E8F0] p-6 w-full max-w-md space-y-4">
                    <div className="flex items-center gap-2 text-[#17365D]">
                        <Lock className="w-5 h-5" />
                        <h2 className="text-base font-bold">Password Protected Share</h2>
                    </div>
                    <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter share password"
                        className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                    />
                    <button type="submit" className="w-full py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                        Unlock Document
                    </button>
                </form>
            </div>
        );
    }

    if (errorState?.code === "MFA_REQUIRED") {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center">
                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 w-full max-w-md space-y-4">
                    <div className="flex items-center gap-2 text-[#17365D]">
                        <KeyRound className="w-5 h-5 text-[#2878C7]" />
                        <h2 className="text-base font-bold">MFA Verification Required</h2>
                    </div>
                    <p className="text-xs text-[#5B6573]">{errorState.message}</p>
                    {!otpRequested ? (
                        <button type="button" onClick={handleSendMfa} className="w-full py-2 rounded-xl bg-[#2878C7] text-white text-xs font-bold cursor-pointer">
                            Send Verification OTP to Email
                        </button>
                    ) : (
                        <form onSubmit={handleVerifyMfa} className="space-y-3">
                            <input
                                type="text"
                                required
                                value={otp}
                                onChange={(e) => setOtp(e.target.value)}
                                placeholder="Enter 6-digit OTP"
                                className="w-full px-3 py-2 text-xs rounded-xl border border-[#E2E8F0]"
                            />
                            <button type="submit" className="w-full py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                                Verify &amp; Open Document
                            </button>
                        </form>
                    )}
                </div>
            </div>
        );
    }

    if (errorState || !doc) {
        return (
            <div className="min-h-full bg-[#F6F8FB] p-6 flex items-center justify-center">
                <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center max-w-md space-y-3">
                    <Lock className="w-8 h-8 text-amber-600 mx-auto" />
                    <h2 className="text-base font-bold text-[#17212F]">Share Link Unavailable</h2>
                    <p className="text-xs text-[#5B6573]">{errorState?.message || "Invalid share link."}</p>
                    <button type="button" onClick={() => navigate("/documents")} className="px-4 py-2 rounded-xl bg-[#17365D] text-white text-xs font-bold cursor-pointer">
                        Go to Document Center
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-full bg-[#F6F8FB] p-4 sm:p-6 space-y-4">
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex items-center justify-between">
                <div className="space-y-1">
                    <button type="button" onClick={() => navigate("/documents")} className="inline-flex items-center gap-1 text-xs font-bold text-[#2878C7] cursor-pointer">
                        <ArrowLeft className="w-3.5 h-3.5" /> Document Center
                    </button>
                    <div className="flex items-center gap-2">
                        <h1 className="text-base font-bold text-[#17212F]">{doc.title}</h1>
                        <ClassificationBadge level={doc.classification_key} />
                    </div>
                </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4">
                <DocumentPreviewPane documentItem={doc} onDownload={shareCaps.allowDownload ? handleDownload : null} />
            </div>
        </div>
    );
}
