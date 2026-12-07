import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    listTeamReviews,
    getReviewDetail,
    saveManagerReview,
    calibrateReview,
    getPerformanceMeta
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import RatingScaleInput from "../../components/performance/RatingScaleInput";
import GoalProgressSlider from "../../components/performance/GoalProgressSlider";
import AnonymityBadge from "../../components/performance/AnonymityBadge";
import { Lock, Save, Send, ShieldAlert } from "lucide-react";

export default function ManagerReviewPage() {
    const { reviewId } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [teamReviews, setTeamReviews] = useState([]);
    const [selectedId, setSelectedId] = useState(reviewId || "");
    const [detail, setDetail] = useState(null);
    const [meta, setMeta] = useState(null);

    const [mgrRatings, setMgrRatings] = useState({ sections: {}, competencies: [] });
    const [mgrSummary, setMgrSummary] = useState("");
    const [privateNotes, setPrivateNotes] = useState("");
    const [calibration, setCalibration] = useState({
        calibrated_score: "",
        hr_confidential_notes: "",
        legal_hold: false
    });
    const [saving, setSaving] = useState(false);

    const loadQueue = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const [qRes, mRes] = await Promise.all([listTeamReviews(), getPerformanceMeta()]);
            const list = qRes.data?.data || [];
            setTeamReviews(list);
            if (mRes.data?.success) setMeta(mRes.data.data);
            if (!reviewId && list.length > 0) setSelectedId(String(list[0].id));
            else if (reviewId) setSelectedId(String(reviewId));
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load manager review queue.");
        } finally {
            setLoading(false);
        }
    }, [reviewId]);

    const loadDetail = useCallback(async (id) => {
        if (!id) return;
        try {
            const res = await getReviewDetail(id);
            if (res.data?.success) {
                const d = res.data.data;
                setDetail(d);
                const mr = d.review?.manager_ratings_json || {};
                setMgrRatings({ sections: mr.sections || {}, competencies: mr.competencies || [] });
                setMgrSummary(d.review?.manager_summary || "");
                setPrivateNotes(d.review?.private_manager_notes || "");
                setCalibration({
                    calibrated_score: d.review?.calibrated_score ?? "",
                    hr_confidential_notes: d.review?.hr_confidential_notes || "",
                    legal_hold: Boolean(d.review?.legal_hold)
                });
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load review.");
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadQueue(); }, 0);
        return () => clearTimeout(timer);
    }, [loadQueue]);

    useEffect(() => {
        if (!selectedId) return;
        const timer = setTimeout(() => { loadDetail(selectedId); }, 0);
        return () => clearTimeout(timer);
    }, [selectedId, loadDetail]);

    const handleSectionRating = (secKey, field, val) => {
        setMgrRatings((prev) => ({
            ...prev,
            sections: {
                ...prev.sections,
                [secKey]: { ...(prev.sections?.[secKey] || {}), [field]: val }
            }
        }));
    };

    const handleCompRating = (compId, score) => {
        setMgrRatings((prev) => {
            const existing = prev.competencies || [];
            const idx = existing.findIndex((c) => Number(c.competency_id) === Number(compId));
            const next = [...existing];
            if (idx >= 0) next[idx] = { ...next[idx], score };
            else next.push({ competency_id: compId, score });
            return { ...prev, competencies: next };
        });
    };

    const handleSave = async ({ submitToCalibration = false, releaseNow = false }) => {
        setSaving(true);
        try {
            const res = await saveManagerReview(selectedId, {
                manager_ratings_json: mgrRatings,
                manager_summary: mgrSummary,
                private_manager_notes: privateNotes,
                submitToCalibration,
                releaseNow
            });
            toast.success(res.data?.message || "Manager evaluation saved.");
            loadQueue();
            loadDetail(selectedId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save manager evaluation.");
        } finally {
            setSaving(false);
        }
    };

    const handleCalibrate = async () => {
        try {
            await calibrateReview(selectedId, calibration);
            toast.success("Calibration & legal hold updated.");
            loadQueue();
            loadDetail(selectedId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update calibration.");
        }
    };

    const rev = detail?.review;
    const isHrAdmin = meta?.permissions?.isAdmin || meta?.permissions?.performance_admin?.update;
    const scale = detail?.template?.rating_scale_json || [];
    const sections = detail?.template?.sections_json || [];

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-07" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Manager Review & Calibration</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Evaluate direct reports with side-by-side self-assessments, OKRs, and role-restricted calibration notes.
                        </p>
                    </div>
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={teamReviews.length === 0}
                    onRetry={loadQueue}
                    emptyTitle="No Team Reviews Assigned"
                    emptyDescription="Reviews for your direct reports or department members will appear here once a cycle is launched."
                >
                    <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
                        {/* Left Team Queue */}
                        <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 space-y-2 h-fit">
                            <div className="text-xs font-bold text-[#5B6573] uppercase px-2 py-1">
                                Direct Reports ({teamReviews.length})
                            </div>
                            {teamReviews.map((r) => {
                                const active = String(r.id) === String(selectedId);
                                return (
                                    <button
                                        key={r.id}
                                        onClick={() => {
                                            setSelectedId(String(r.id));
                                            navigate(`/performance/manager-review/${r.id}`);
                                        }}
                                        className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                                            active
                                                ? "bg-[#17365D] text-white border-[#17365D]"
                                                : "bg-white text-[#17212F] border-[#E2E8F0] hover:bg-[#F6F8FB]"
                                        }`}
                                    >
                                        <div className="text-xs font-bold truncate">{r.employee_name}</div>
                                        <div className={`text-[11px] mt-0.5 ${active ? "text-blue-100" : "text-[#5B6573]"}`}>
                                            {r.cycle_name}
                                        </div>
                                        <div className={`text-[10px] font-semibold mt-1 ${active ? "text-sky-200" : "text-[#2878C7]"}`}>
                                            {r.status.replace(/_/g, " ")}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Evaluation Workspace */}
                        {rev && (
                            <div className="lg:col-span-3 space-y-5">
                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-base font-bold text-[#17212F]">
                                            {rev.employee_name} {rev.employee_designation ? `· ${rev.employee_designation}` : ""}
                                        </h2>
                                        <p className="text-xs text-[#5B6573]">
                                            {rev.cycle_name} · {rev.department_name || "General"} · Calculated Score:{" "}
                                            <strong className="text-[#17212F]">{rev.calculated_score ?? "Pending"}</strong>
                                        </p>
                                    </div>
                                    <span className="px-2.5 py-1 rounded-full bg-sky-50 text-[#2878C7] text-xs font-bold">
                                        {rev.status.replace(/_/g, " ")}
                                    </span>
                                </div>

                                {/* Side-by-side Self-Assessment + Goals */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                                        <h3 className="text-xs font-bold uppercase text-[#5B6573]">Employee Self-Assessment</h3>
                                        <p className="text-xs text-[#17212F] bg-[#F6F8FB] p-3 rounded-lg">
                                            {rev.self_summary || "Employee has not submitted a self-assessment summary yet."}
                                        </p>
                                        {sections.map((sec) => {
                                            const sr = rev.self_ratings_json?.sections?.[sec.key];
                                            if (!sr) return null;
                                            return (
                                                <div key={sec.key} className="text-xs border-t border-slate-100 pt-2">
                                                    <div className="font-semibold text-[#17212F]">
                                                        {sec.title}: Self Rating {sr.score || "-"}/5
                                                    </div>
                                                    {sr.comment && <p className="text-[#5B6573] mt-0.5">{sr.comment}</p>}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                                        <h3 className="text-xs font-bold uppercase text-[#5B6573]">Goals & Peer Feedback Context</h3>
                                        {(detail?.goals || []).slice(0, 4).map((g) => (
                                            <GoalProgressSlider key={g.id} value={g.progress_pct} label={g.title} />
                                        ))}
                                        {(detail?.peerFeedback || []).map((fb) => (
                                            <div key={fb.id} className="p-2.5 rounded-lg border border-[#E2E8F0] text-xs space-y-1">
                                                <div className="flex justify-between">
                                                    <span className="font-bold">{fb.author_name}</span>
                                                    <AnonymityBadge mode={fb.anonymity_mode} />
                                                </div>
                                                {fb.strengths && <p>{fb.strengths}</p>}
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Manager Scoring Form */}
                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
                                    <h3 className="text-sm font-bold text-[#17212F]">Manager Evaluation</h3>
                                    {sections.map((sec) => (
                                        <div key={sec.key} className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]/50 space-y-3">
                                            <div className="flex justify-between items-center">
                                                <span className="text-xs font-bold text-[#17212F]">{sec.title}</span>
                                                <span className="text-xs font-bold text-[#2878C7]">Weight {sec.weight}%</span>
                                            </div>
                                            {sec.type === "COMPETENCY_RATINGS" ? (
                                                <div className="space-y-2.5">
                                                    {(detail?.competencies || []).map((comp) => {
                                                        const found = (mgrRatings.competencies || []).find(
                                                            (c) => Number(c.competency_id) === Number(comp.id)
                                                        );
                                                        return (
                                                            <div key={comp.id} className="bg-white p-3 rounded-lg border border-[#E2E8F0] space-y-1.5">
                                                                <div className="text-xs font-semibold text-[#17212F]">{comp.name}</div>
                                                                <RatingScaleInput
                                                                    value={found?.score || 0}
                                                                    scale={scale}
                                                                    onChange={(s) => handleCompRating(comp.id, s)}
                                                                />
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ) : (
                                                <>
                                                    <RatingScaleInput
                                                        value={mgrRatings.sections?.[sec.key]?.score || 0}
                                                        scale={scale}
                                                        onChange={(s) => handleSectionRating(sec.key, "score", s)}
                                                    />
                                                    <textarea
                                                        rows={2}
                                                        value={mgrRatings.sections?.[sec.key]?.comment || ""}
                                                        onChange={(e) => handleSectionRating(sec.key, "comment", e.target.value)}
                                                        placeholder="Manager evaluation comments..."
                                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                                                    />
                                                </>
                                            )}
                                        </div>
                                    ))}

                                    <div>
                                        <label className="block text-xs font-bold text-[#17212F] mb-1">
                                            Manager Summary (Shared with Employee upon Release)
                                        </label>
                                        <textarea
                                            rows={3}
                                            value={mgrSummary}
                                            onChange={(e) => setMgrSummary(e.target.value)}
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                        />
                                    </div>

                                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                                        <label className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                                            <Lock className="w-3.5 h-3.5" />
                                            Private Manager Notes (Strictly Hidden from Employee)
                                        </label>
                                        <textarea
                                            rows={2}
                                            value={privateNotes}
                                            onChange={(e) => setPrivateNotes(e.target.value)}
                                            placeholder="Calibration context or succession notes..."
                                            className="w-full px-3 py-2 border border-amber-200 rounded-lg text-xs bg-white"
                                        />
                                    </div>

                                    <div className="flex flex-wrap justify-end gap-2 pt-2">
                                        <button
                                            disabled={saving}
                                            onClick={() => handleSave({})}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#17212F] cursor-pointer"
                                        >
                                            <Save className="w-3.5 h-3.5" /> Save Draft
                                        </button>
                                        <button
                                            disabled={saving}
                                            onClick={() => handleSave({ submitToCalibration: true })}
                                            className="px-4 py-2 rounded-lg bg-[#2878C7] text-white text-xs font-semibold cursor-pointer"
                                        >
                                            Submit for Calibration
                                        </button>
                                        <button
                                            disabled={saving}
                                            onClick={() => handleSave({ releaseNow: true })}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                        >
                                            <Send className="w-3.5 h-3.5" /> Release to Employee
                                        </button>
                                    </div>
                                </div>

                                {isHrAdmin && (
                                    <div className="bg-white border border-indigo-200 rounded-xl p-5 space-y-3">
                                        <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                                            <ShieldAlert className="w-4 h-4 text-indigo-600" />
                                            HR Calibration & Retention Legal Hold (Admin Only)
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            <div>
                                                <label className="block text-xs font-semibold mb-1">Calibrated Score (1.0–5.0)</label>
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min="1"
                                                    max="5"
                                                    value={calibration.calibrated_score}
                                                    onChange={(e) => setCalibration({ ...calibration, calibrated_score: e.target.value })}
                                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                                                />
                                            </div>
                                            <div className="flex items-end pb-2">
                                                <label className="flex items-center gap-2 text-xs font-semibold text-[#17212F]">
                                                    <input
                                                        type="checkbox"
                                                        checked={calibration.legal_hold}
                                                        onChange={(e) => setCalibration({ ...calibration, legal_hold: e.target.checked })}
                                                    />
                                                    Apply Retention Legal Hold (blocks automated archive/purge)
                                                </label>
                                            </div>
                                            <div className="sm:col-span-2">
                                                <label className="block text-xs font-semibold mb-1">HR Confidential Notes</label>
                                                <textarea
                                                    rows={2}
                                                    value={calibration.hr_confidential_notes}
                                                    onChange={(e) => setCalibration({ ...calibration, hr_confidential_notes: e.target.value })}
                                                    className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs"
                                                />
                                            </div>
                                        </div>
                                        <div className="flex justify-end">
                                            <button
                                                onClick={handleCalibrate}
                                                className="px-4 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                                            >
                                                Save Calibration Override
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </StateContainer>
            </div>
        </div>
    );
}
