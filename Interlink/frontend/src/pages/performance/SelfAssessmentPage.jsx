import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
    listMyReviews,
    getReviewDetail,
    saveSelfAssessment,
    acknowledgeReview
} from "../../api/performanceApi";
import PerformanceSubNav from "../../components/performance/PerformanceSubNav";
import StateContainer from "../../components/performance/StateContainer";
import RatingScaleInput from "../../components/performance/RatingScaleInput";
import GoalProgressSlider from "../../components/performance/GoalProgressSlider";
import AnonymityBadge from "../../components/performance/AnonymityBadge";
import { CheckCircle2, Save, Send, Award } from "lucide-react";

export default function SelfAssessmentPage() {
    const { reviewId } = useParams();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [permissionDenied, setPermissionDenied] = useState(false);

    const [myReviews, setMyReviews] = useState([]);
    const [selectedId, setSelectedId] = useState(reviewId || "");
    const [detail, setDetail] = useState(null);

    const [ratings, setRatings] = useState({ sections: {}, competencies: [] });
    const [summary, setSummary] = useState("");
    const [ackComment, setAckComment] = useState("");
    const [saving, setSaving] = useState(false);

    const loadList = useCallback(async () => {
        setLoading(true);
        setError(null);
        setPermissionDenied(false);
        try {
            const res = await listMyReviews();
            const list = res.data?.data || [];
            setMyReviews(list);
            if (!reviewId && list.length > 0) {
                setSelectedId(String(list[0].id));
            } else if (reviewId) {
                setSelectedId(String(reviewId));
            }
        } catch (err) {
            if (err.response?.status === 403) setPermissionDenied(true);
            else setError(err.response?.data?.message || "Failed to load your reviews.");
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
                const existing = d.review?.self_ratings_json || {};
                setRatings({
                    sections: existing.sections || {},
                    competencies: existing.competencies || []
                });
                setSummary(d.review?.self_summary || "");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load review detail.");
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => { loadList(); }, 0);
        return () => clearTimeout(timer);
    }, [loadList]);

    useEffect(() => {
        if (!selectedId) return;
        const timer = setTimeout(() => { loadDetail(selectedId); }, 0);
        return () => clearTimeout(timer);
    }, [selectedId, loadDetail]);

    const handleSectionRating = (secKey, field, val) => {
        setRatings((prev) => ({
            ...prev,
            sections: {
                ...prev.sections,
                [secKey]: { ...(prev.sections?.[secKey] || {}), [field]: val }
            }
        }));
    };

    const handleCompRating = (compId, score) => {
        setRatings((prev) => {
            const existing = prev.competencies || [];
            const idx = existing.findIndex((c) => Number(c.competency_id) === Number(compId));
            const next = [...existing];
            if (idx >= 0) next[idx] = { ...next[idx], score };
            else next.push({ competency_id: compId, score });
            return { ...prev, competencies: next };
        });
    };

    const handleSave = async (submit = false) => {
        if (!selectedId) return;
        setSaving(true);
        try {
            const res = await saveSelfAssessment(selectedId, {
                self_ratings_json: ratings,
                self_summary: summary,
                submit
            });
            toast.success(res.data?.message || (submit ? "Self-assessment submitted." : "Draft saved."));
            loadList();
            loadDetail(selectedId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save self-assessment.");
        } finally {
            setSaving(false);
        }
    };

    const handleAcknowledge = async () => {
        try {
            await acknowledgeReview(selectedId, ackComment);
            toast.success("Review acknowledged.");
            loadList();
            loadDetail(selectedId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to acknowledge review.");
        }
    };

    const rev = detail?.review;
    const isLocked = rev && ["RELEASED", "ACKNOWLEDGED"].includes(rev.status);
    const scale = detail?.template?.rating_scale_json || [];
    const sections = detail?.template?.sections_json || [];

    return (
        <div className="min-h-screen bg-[#F6F8FB] p-4 md:p-6">
            <div className="max-w-7xl mx-auto">
                <PerformanceSubNav screenId="PERF-03" />

                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl font-bold text-[#17212F]">Self-Assessment & Appraisal</h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Reflect on your goal attainment, competencies, and view released appraisal outcomes.
                        </p>
                    </div>
                    {myReviews.length > 0 && (
                        <select
                            value={selectedId}
                            onChange={(e) => {
                                setSelectedId(e.target.value);
                                navigate(`/performance/self-assessment/${e.target.value}`);
                            }}
                            className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs font-semibold bg-white"
                        >
                            {myReviews.map((r) => (
                                <option key={r.id} value={r.id}>
                                    {r.cycle_name} ({r.status.replace(/_/g, " ")})
                                </option>
                            ))}
                        </select>
                    )}
                </div>

                <StateContainer
                    loading={loading}
                    error={error}
                    permissionDenied={permissionDenied}
                    isEmpty={myReviews.length === 0}
                    onRetry={loadList}
                    emptyTitle="No Appraisal Assigned Yet"
                    emptyDescription="Once HR launches a performance review cycle, your self-assessment will appear here."
                >
                    {rev && (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            {/* Main Self-Assessment Form */}
                            <div className="lg:col-span-2 space-y-5">
                                {rev.released_to_employee && (
                                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                                                <Award className="w-5 h-5" />
                                                Final Released Rating: {rev.final_rating_label || "Completed"}{" "}
                                                ({rev.calibrated_score ?? rev.calculated_score ?? "N/A"} / 5)
                                            </div>
                                            <span className="text-xs font-semibold text-emerald-700">
                                                Status: {rev.status}
                                            </span>
                                        </div>
                                        {rev.manager_summary && (
                                            <p className="text-xs text-emerald-900 bg-white/70 rounded-lg p-3 border border-emerald-100">
                                                <strong className="block mb-1">Manager Summary:</strong>
                                                {rev.manager_summary}
                                            </p>
                                        )}
                                        {rev.status === "RELEASED" && (
                                            <div className="flex flex-wrap gap-2 pt-1">
                                                <input
                                                    value={ackComment}
                                                    onChange={(e) => setAckComment(e.target.value)}
                                                    placeholder="Optional acknowledgement comment..."
                                                    className="flex-1 min-w-[200px] px-3 py-1.5 border border-emerald-200 rounded-lg text-xs bg-white"
                                                />
                                                <button
                                                    onClick={handleAcknowledge}
                                                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" /> Acknowledge Review
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-5">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                        <div>
                                            <h2 className="text-sm font-bold text-[#17212F]">{rev.cycle_name}</h2>
                                            <p className="text-xs text-[#5B6573]">
                                                Manager: {rev.manager_name || "Unassigned"} · Status: {rev.status.replace(/_/g, " ")}
                                            </p>
                                        </div>
                                        {rev.self_review_deadline && (
                                            <span className="text-xs font-semibold text-[#2878C7]">
                                                Due: {String(rev.self_review_deadline).slice(0, 10)}
                                            </span>
                                        )}
                                    </div>

                                    {sections.map((sec) => (
                                        <div key={sec.key} className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F6F8FB]/50 space-y-3">
                                            <div className="flex justify-between items-center">
                                                <h3 className="text-sm font-bold text-[#17212F]">{sec.title}</h3>
                                                <span className="text-xs font-bold text-[#2878C7]">Weight {sec.weight}%</span>
                                            </div>
                                            <p className="text-xs text-[#5B6573]">{sec.prompt}</p>

                                            {sec.type === "COMPETENCY_RATINGS" ? (
                                                <div className="space-y-3">
                                                    {(detail?.competencies || []).map((comp) => {
                                                        const found = (ratings.competencies || []).find(
                                                            (c) => Number(c.competency_id) === Number(comp.id)
                                                        );
                                                        return (
                                                            <div key={comp.id} className="bg-white p-3 rounded-lg border border-[#E2E8F0] space-y-2">
                                                                <div className="text-xs font-bold text-[#17212F]">{comp.name}</div>
                                                                <RatingScaleInput
                                                                    value={found?.score || 0}
                                                                    disabled={isLocked}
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
                                                        value={ratings.sections?.[sec.key]?.score || 0}
                                                        disabled={isLocked}
                                                        scale={scale}
                                                        onChange={(s) => handleSectionRating(sec.key, "score", s)}
                                                    />
                                                    <textarea
                                                        rows={3}
                                                        disabled={isLocked}
                                                        value={ratings.sections?.[sec.key]?.comment || ""}
                                                        onChange={(e) => handleSectionRating(sec.key, "comment", e.target.value)}
                                                        placeholder="Provide concrete outcomes, metrics, and evidence..."
                                                        className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs bg-white"
                                                    />
                                                </>
                                            )}
                                        </div>
                                    ))}

                                    <div>
                                        <label className="block text-xs font-bold text-[#17212F] mb-1.5">
                                            Overall Self-Assessment Summary
                                        </label>
                                        <textarea
                                            rows={4}
                                            disabled={isLocked}
                                            value={summary}
                                            onChange={(e) => setSummary(e.target.value)}
                                            placeholder="Summarize key achievements, challenges overcome, and focus for next cycle..."
                                            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm bg-white"
                                        />
                                    </div>

                                    {!isLocked && (
                                        <div className="flex flex-wrap justify-end gap-2 pt-2">
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => handleSave(false)}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold text-[#17212F] cursor-pointer"
                                            >
                                                <Save className="w-3.5 h-3.5" /> Save Draft
                                            </button>
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => handleSave(true)}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17365D] text-white text-xs font-semibold cursor-pointer"
                                            >
                                                <Send className="w-3.5 h-3.5" /> Submit Self-Assessment
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Side Reference: Goals & Disclosed Peer Feedback */}
                            <div className="space-y-5">
                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                                    <h3 className="text-sm font-bold text-[#17212F]">Your OKRs & Goal Attainment</h3>
                                    {(detail?.goals || []).length === 0 ? (
                                        <p className="text-xs text-[#5B6573]">No active goals linked.</p>
                                    ) : (
                                        <div className="space-y-3">
                                            {detail.goals.map((g) => (
                                                <div key={g.id} className="p-2.5 rounded-lg bg-[#F6F8FB] border border-[#E2E8F0]">
                                                    <div className="text-xs font-semibold text-[#17212F] mb-1">{g.title}</div>
                                                    <GoalProgressSlider value={g.progress_pct} label={g.period_label} />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                                    <h3 className="text-sm font-bold text-[#17212F]">Disclosed Peer Feedback</h3>
                                    {detail?.withheldFeedbackCount > 0 && (
                                        <p className="text-[11px] p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-[#17365D]">
                                            {detail.withheldFeedbackCount} anonymous response(s) are withheld until cycle release / minimum threshold.
                                        </p>
                                    )}
                                    {(detail?.peerFeedback || []).length === 0 ? (
                                        <p className="text-xs text-[#5B6573]">No disclosed peer feedback available yet.</p>
                                    ) : (
                                        <div className="space-y-2.5">
                                            {detail.peerFeedback.map((fb) => (
                                                <div key={fb.id} className="p-3 rounded-lg border border-[#E2E8F0] space-y-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-bold text-[#17212F]">{fb.author_name}</span>
                                                        <AnonymityBadge mode={fb.anonymity_mode} />
                                                    </div>
                                                    {fb.strengths && <p className="text-xs text-[#17212F]"><strong>Strengths:</strong> {fb.strengths}</p>}
                                                    {fb.growth_areas && <p className="text-xs text-[#5B6573]"><strong>Growth:</strong> {fb.growth_areas}</p>}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </StateContainer>
            </div>
        </div>
    );
}
