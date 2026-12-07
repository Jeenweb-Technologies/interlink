import { useEffect, useState, useCallback } from "react";
import toast from "react-hot-toast";
import {
    listFeedbackRequests,
    createFeedbackRequest,
    submitFeedbackRequest,
    declineFeedbackRequest,
    createContinuousFeedback,
    getFeedbackHistory,
    getPerformanceMeta,
    listReviewCycles
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import AnonymityBadge from "../../components/performance/AnonymityBadge";
import { Send, MessageSquarePlus, History, Inbox } from "lucide-react";

export default function PeerFeedbackPage() {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [activeTab, setActiveTab] = useState("INBOX");
    const [requests, setRequests] = useState({ incoming: [], outgoing: [] });
    const [history, setHistory] = useState({ received: [], given: [], withheldForPrivacyCount: 0, minAnonymousThreshold: 3 });
    const [meta, setMeta] = useState(null);
    const [cycles, setCycles] = useState([]);

    const [activeReq, setActiveReq] = useState(null);
    const [submitForm, setSubmitForm] = useState({ strengths: "", growth_areas: "" });

    const [reqForm, setReqForm] = useState({
        reviewer_user_id: "",
        cycle_id: "",
        relationship_type: "PEER",
        due_date: ""
    });

    const [contForm, setContForm] = useState({
        subject_user_id: "",
        feedback_type: "CONTINUOUS_PRAISE",
        anonymity_mode: "NAMED",
        visibility_scope: "SUBJECT_AND_MANAGER",
        strengths: "",
        growth_areas: ""
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [reqRes, histRes, metaRes, cycRes] = await Promise.all([
                listFeedbackRequests(),
                getFeedbackHistory(),
                getPerformanceMeta(),
                listReviewCycles()
            ]);
            if (reqRes.data?.success) setRequests(reqRes.data.data || { incoming: [], outgoing: [] });
            if (histRes.data?.success) setHistory(histRes.data.data || { received: [], given: [] });
            if (metaRes.data?.success) setMeta(metaRes.data.data);
            if (cycRes.data?.success) setCycles(cycRes.data.data || []);
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load peer feedback.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadAll(); }, 0);
        return () => clearTimeout(timer);
    }, [loadAll]);

    const handleSubmit360 = async (e) => {
        e.preventDefault();
        try {
            await submitFeedbackRequest(activeReq.id, submitForm);
            toast.success("360° peer feedback submitted.");
            setActiveReq(null);
            setSubmitForm({ strengths: "", growth_areas: "" });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit feedback.");
        }
    };

    const handleDecline = async (id) => {
        try {
            await declineFeedbackRequest(id);
            toast.success("Request declined.");
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to decline request.");
        }
    };

    const handleRequestFeedback = async (e) => {
        e.preventDefault();
        try {
            await createFeedbackRequest(reqForm);
            toast.success("360° peer feedback request sent.");
            setReqForm({ reviewer_user_id: "", cycle_id: "", relationship_type: "PEER", due_date: "" });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to send request.");
        }
    };

    const handleContinuousSubmit = async (e) => {
        e.preventDefault();
        try {
            await createContinuousFeedback(contForm);
            toast.success("Feedback shared.");
            setContForm({
                subject_user_id: "",
                feedback_type: "CONTINUOUS_PRAISE",
                anonymity_mode: "NAMED",
                visibility_scope: "SUBJECT_AND_MANAGER",
                strengths: "",
                growth_areas: ""
            });
            loadAll();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to share feedback.");
        }
    };

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-08" />

                <div className="mb-5">
                    <h1 className="text-xl font-bold text-[#17212F]">Peer Feedback & 360° History</h1>
                    <p className="text-xs text-[#5B6573] mt-0.5">
                        Give and request 360° feedback with transparent anonymity and minimum-threshold disclosure rules.
                    </p>
                </div>

                <div className="flex flex-wrap gap-2 mb-5">
                    {[
                        { key: "INBOX", label: `Pending Requests (${requests.incoming.filter((r) => r.status === "PENDING").length})`, icon: Inbox },
                        { key: "REQUEST", label: "Request / Give Feedback", icon: MessageSquarePlus },
                        { key: "HISTORY", label: "Feedback History", icon: History }
                    ].map((t) => {
                        const Icon = t.icon;
                        return (
                            <button
                                key={t.key}
                                onClick={() => setActiveTab(t.key)}
                                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                                    activeTab === t.key
                                        ? "bg-[#17365D] text-white border-[#17365D]"
                                        : "bg-white text-[#5B6573] border-[#E2E8F0]"
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" /> {t.label}
                            </button>
                        );
                    })}
                </div>

                <StateContainer loading={loading} error={error} permissionDenied={permissionDenied} onRetry={loadAll}>
                    {activeTab === "INBOX" && (
                        requests.incoming.length === 0 ? (
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center text-xs text-[#5B6573]">
                                You have no incoming 360° peer feedback requests right now.
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {requests.incoming.map((r) => (
                                    <div key={r.id} className="bg-white border border-[#E2E8F0] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                                        <div className="space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-bold text-[#17212F]">Feedback for {r.subject_name}</span>
                                                <AnonymityBadge mode={r.anonymity_mode} minThreshold={r.min_anonymous_responses || 3} />
                                                <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold">{r.status}</span>
                                            </div>
                                            <p className="text-xs text-[#5B6573]">
                                                Relationship: {r.relationship_type} · Requested by {r.requester_name}
                                                {r.cycle_name ? ` · Cycle: ${r.cycle_name}` : ""}
                                                {r.due_date ? ` · Due: ${String(r.due_date).slice(0, 10)}` : ""}
                                            </p>
                                        </div>
                                        {r.status === "PENDING" && (
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => handleDecline(r.id)}
                                                    className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                                                >
                                                    Decline
                                                </button>
                                                <button
                                                    onClick={() => setActiveReq(r)}
                                                    className="px-3.5 py-1.5 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer"
                                                >
                                                    Write Feedback
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )
                    )}

                    {activeTab === "REQUEST" && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <form onSubmit={handleRequestFeedback} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                                <h2 className="text-sm font-bold text-[#17212F]">Request 360° Peer Feedback for Yourself</h2>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Select Peer Reviewer *</label>
                                    <select
                                        required
                                        value={reqForm.reviewer_user_id}
                                        onChange={(e) => setReqForm({ ...reqForm, reviewer_user_id: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    >
                                        <option value="">Choose colleague...</option>
                                        {(meta?.users || [])
                                            .filter((u) => Number(u.id) !== Number(meta?.currentUserId))
                                            .map((u) => (
                                                <option key={u.id} value={u.id}>{u.name} {u.designation ? `(${u.designation})` : ""}</option>
                                            ))}
                                    </select>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold mb-1">Review Cycle (Optional)</label>
                                        <select
                                            value={reqForm.cycle_id}
                                            onChange={(e) => setReqForm({ ...reqForm, cycle_id: e.target.value })}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        >
                                            <option value="">Ad-hoc 360°</option>
                                            {cycles.map((c) => (
                                                <option key={c.id} value={c.id}>{c.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold mb-1">Relationship</label>
                                        <select
                                            value={reqForm.relationship_type}
                                            onChange={(e) => setReqForm({ ...reqForm, relationship_type: e.target.value })}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        >
                                            <option value="PEER">Peer</option>
                                            <option value="CROSS_FUNCTIONAL">Cross-Functional</option>
                                            <option value="UPWARD">Upward</option>
                                        </select>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold mb-1">Due Date</label>
                                    <input
                                        type="date"
                                        value={reqForm.due_date}
                                        onChange={(e) => setReqForm({ ...reqForm, due_date: e.target.value })}
                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                    />
                                </div>
                                <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">
                                    <Send className="w-3.5 h-3.5" /> Send Request
                                </button>
                            </form>

                            <form onSubmit={handleContinuousSubmit} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                                <h2 className="text-sm font-bold text-[#17212F]">Share Continuous Praise or Coaching</h2>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold mb-1">Recipient *</label>
                                        <select
                                            required
                                            value={contForm.subject_user_id}
                                            onChange={(e) => setContForm({ ...contForm, subject_user_id: e.target.value })}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        >
                                            <option value="">Choose colleague...</option>
                                            {(meta?.users || [])
                                                .filter((u) => Number(u.id) !== Number(meta?.currentUserId))
                                                .map((u) => (
                                                    <option key={u.id} value={u.id}>{u.name}</option>
                                                ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold mb-1">Feedback Type</label>
                                        <select
                                            value={contForm.feedback_type}
                                            onChange={(e) => setContForm({ ...contForm, feedback_type: e.target.value })}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        >
                                            <option value="CONTINUOUS_PRAISE">Praise / Kudos</option>
                                            <option value="CONTINUOUS_COACHING">Constructive Coaching</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold mb-1">Attribution</label>
                                        <select
                                            value={contForm.anonymity_mode}
                                            onChange={(e) => setContForm({ ...contForm, anonymity_mode: e.target.value })}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        >
                                            <option value="NAMED">Named</option>
                                            <option value="ANONYMOUS_TO_SUBJECT">Anonymous to Recipient</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold mb-1">Visibility</label>
                                        <select
                                            value={contForm.visibility_scope}
                                            onChange={(e) => setContForm({ ...contForm, visibility_scope: e.target.value })}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        >
                                            <option value="SUBJECT_AND_MANAGER">Recipient & Manager</option>
                                            <option value="MANAGER_ONLY">Manager Only</option>
                                        </select>
                                    </div>
                                </div>
                                <textarea
                                    rows={2}
                                    value={contForm.strengths}
                                    onChange={(e) => setContForm({ ...contForm, strengths: e.target.value })}
                                    placeholder="What went well / strengths observed..."
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                                <textarea
                                    rows={2}
                                    value={contForm.growth_areas}
                                    onChange={(e) => setContForm({ ...contForm, growth_areas: e.target.value })}
                                    placeholder="Suggestions or growth opportunities (optional)..."
                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                />
                                <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer">
                                    <Send className="w-3.5 h-3.5" /> Share Feedback
                                </button>
                            </form>
                        </div>
                    )}

                    {activeTab === "HISTORY" && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                                <h2 className="text-sm font-bold text-[#17212F]">Received Feedback</h2>
                                {history.withheldForPrivacyCount > 0 && (
                                    <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs text-[#17365D]">
                                        {history.withheldForPrivacyCount} anonymous peer response(s) are currently withheld to protect reviewer anonymity (minimum {history.minAnonymousThreshold} responses required).
                                    </div>
                                )}
                                {history.received.length === 0 ? (
                                    <p className="text-xs text-[#5B6573] py-6 text-center">No disclosed feedback received yet.</p>
                                ) : (
                                    history.received.map((fb) => (
                                        <div key={fb.id} className="p-3.5 rounded-lg border border-[#E2E8F0] space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-bold text-[#17212F]">{fb.author_name}</span>
                                                <AnonymityBadge mode={fb.anonymity_mode} minThreshold={history.minAnonymousThreshold} />
                                            </div>
                                            {fb.strengths && <p className="text-xs text-[#17212F]"><strong>Strengths:</strong> {fb.strengths}</p>}
                                            {fb.growth_areas && <p className="text-xs text-[#5B6573]"><strong>Growth:</strong> {fb.growth_areas}</p>}
                                            <div className="text-[10px] text-[#5B6573]">{String(fb.created_at).slice(0, 10)}</div>
                                        </div>
                                    ))
                                )}
                            </div>

                            <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
                                <h2 className="text-sm font-bold text-[#17212F]">Feedback You Shared</h2>
                                {history.given.length === 0 ? (
                                    <p className="text-xs text-[#5B6573] py-6 text-center">You haven't submitted feedback yet.</p>
                                ) : (
                                    history.given.map((fb) => (
                                        <div key={fb.id} className="p-3.5 rounded-lg border border-[#E2E8F0] space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-bold text-[#17212F]">To: {fb.subject_name}</span>
                                                <AnonymityBadge mode={fb.anonymity_mode} />
                                            </div>
                                            {fb.strengths && <p className="text-xs text-[#17212F]">{fb.strengths}</p>}
                                            {fb.growth_areas && <p className="text-xs text-[#5B6573]">{fb.growth_areas}</p>}
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </StateContainer>
            </div>

            {activeReq && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form onSubmit={handleSubmit360} className="bg-white rounded-xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-3">
                        <h3 className="text-base font-bold text-[#17212F]">360° Feedback for {activeReq.subject_name}</h3>
                        <AnonymityBadge mode={activeReq.anonymity_mode} minThreshold={activeReq.min_anonymous_responses || 3} />
                        <div>
                            <label className="block text-xs font-semibold mb-1">Key Strengths & Impact *</label>
                            <textarea
                                required
                                rows={3}
                                value={submitForm.strengths}
                                onChange={(e) => setSubmitForm({ ...submitForm, strengths: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1">Constructive Growth Areas</label>
                            <textarea
                                rows={3}
                                value={submitForm.growth_areas}
                                onChange={(e) => setSubmitForm({ ...submitForm, growth_areas: e.target.value })}
                                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setActiveReq(null)}
                                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#5B6573] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer">
                                Submit Feedback
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
