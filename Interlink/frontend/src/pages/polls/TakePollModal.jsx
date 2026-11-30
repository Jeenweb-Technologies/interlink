import React, { useState, useEffect, useRef } from "react";
import toast from "react-hot-toast";
import { getPollById, submitPollResponse } from "../../api/pollApi";

export default function TakePollModal({
    pollId,
    onClose,
    onSubmitted,
    onViewResults
}) {
    const [poll, setPoll] = useState(null);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [answers, setAnswers] = useState({});
    const [submittedSuccess, setSubmittedSuccess] = useState(false);
    const startTimeRef = useRef(Date.now());

    useEffect(() => {
        if (!pollId) return;
        setLoading(true);
        getPollById(pollId)
            .then(res => {
                if (res.data?.success && res.data.poll) {
                    setPoll(res.data.poll);
                    // Prepopulate if user already voted
                    if (res.data.poll.my_answers) {
                        const prefill = {};
                        Object.entries(res.data.poll.my_answers).forEach(([qId, ans]) => {
                            if (ans.selected_options?.length) {
                                prefill[qId] = ans.selected_options.length === 1 ? ans.selected_options[0] : ans.selected_options;
                            } else if (ans.number_value !== null) {
                                prefill[qId] = ans.number_value;
                            } else if (ans.text_value) {
                                prefill[qId] = ans.text_value;
                            } else if (ans.date_value) {
                                prefill[qId] = ans.date_value;
                            }
                        });
                        setAnswers(prefill);
                    }
                }
            })
            .catch(err => {
                toast.error("Failed to load poll details");
                onClose();
            })
            .finally(() => setLoading(false));
    }, [pollId]);

    if (!pollId) return null;

    // ─── Conditional Logic Evaluation ────────────────────────────────────────
    const isQuestionVisible = (q, allQuestions, currentAnswers) => {
        if (!q.conditional_logic) return true;
        const { depends_on_question_id, operator, value } = q.conditional_logic;
        if (!depends_on_question_id) return true;

        const parentAnswer = currentAnswers[depends_on_question_id];
        if (parentAnswer === undefined || parentAnswer === null) return false;

        const strVal = String(value).toLowerCase();
        const parentStr = Array.isArray(parentAnswer)
            ? parentAnswer.map(v => String(v).toLowerCase())
            : String(parentAnswer).toLowerCase();

        if (operator === "equals") {
            return Array.isArray(parentStr) ? parentStr.includes(strVal) : parentStr === strVal;
        }
        if (operator === "not_equals") {
            return Array.isArray(parentStr) ? !parentStr.includes(strVal) : parentStr !== strVal;
        }
        if (operator === "contains") {
            return Array.isArray(parentStr)
                ? parentStr.some(p => p.includes(strVal))
                : parentStr.includes(strVal);
        }
        return true;
    };

    // ─── Answer handlers ─────────────────────────────────────────────────────
    const handleSetAnswer = (qId, val) => {
        setAnswers(prev => ({ ...prev, [qId]: val }));
    };

    const handleToggleMultiChoice = (qId, opt) => {
        setAnswers(prev => {
            const current = Array.isArray(prev[qId]) ? prev[qId] : [];
            const next = current.includes(opt) ? current.filter(x => x !== opt) : [...current, opt];
            return { ...prev, [qId]: next };
        });
    };

    // ─── Submit Form ─────────────────────────────────────────────────────────
    const handleSubmit = async (e) => {
        e?.preventDefault();

        if (!poll) return;

        const visibleQuestions = (poll.questions || []).filter(q =>
            isQuestionVisible(q, poll.questions, answers)
        );

        // Required check
        for (const q of visibleQuestions) {
            if (q.is_required) {
                const ans = answers[q.id];
                const isEmpty = ans === undefined || ans === null || ans === "" || (Array.isArray(ans) && ans.length === 0);
                if (isEmpty) {
                    toast.error(`Please answer required question: "${q.question_text}"`);
                    return;
                }
            }
        }

        const timeSpent = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));

        // Format answers array for payload
        const formattedAnswers = visibleQuestions.map(q => {
            const raw = answers[q.id];
            const answerPayload = { question_id: q.id };

            if (["single_choice", "dropdown", "yes_no"].includes(q.question_type)) {
                answerPayload.selected_options = raw ? [raw] : [];
            } else if (q.question_type === "multiple_choice") {
                answerPayload.selected_options = Array.isArray(raw) ? raw : (raw ? [raw] : []);
            } else if (["rating", "likert_scale", "number"].includes(q.question_type)) {
                answerPayload.number_value = raw !== undefined && raw !== null ? Number(raw) : null;
            } else if (["short_text", "long_text"].includes(q.question_type)) {
                answerPayload.text_value = raw || "";
            } else if (q.question_type === "date") {
                answerPayload.date_value = raw || null;
            }

            return answerPayload;
        });

        setSubmitting(true);
        try {
            const res = await submitPollResponse(poll.id, {
                answers: formattedAnswers,
                time_spent_seconds: timeSpent
            });

            if (res.data?.success) {
                toast.success(res.data.message || "Response submitted!");
                setSubmittedSuccess(true);
                if (onSubmitted) onSubmitted(poll.id);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || "Failed to submit response");
        } finally {
            setSubmitting(false);
        }
    };

    const isAnonymous = poll?.response_mode === "anonymous";

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-2.5">
                        <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                            {poll?.type || "Poll"}
                        </span>
                        {isAnonymous ? (
                            <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                <i className="fa-solid fa-lock text-[9px]"></i>
                                Anonymous
                            </span>
                        ) : (
                            <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                                <i className="fa-solid fa-id-badge text-[9px]"></i>
                                Identified
                            </span>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
                    >
                        <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                </div>

                {/* Body Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {loading ? (
                        <div className="py-20 text-center space-y-3">
                            <i className="fa-solid fa-spinner fa-spin text-2xl text-teal-600"></i>
                            <p className="text-xs text-slate-500 font-medium">Loading questionnaire...</p>
                        </div>
                    ) : submittedSuccess ? (
                        /* Thank You / Confirmation Screen */
                        <div className="py-12 text-center space-y-4 animate-in zoom-in-95 duration-200">
                            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-2xl mx-auto shadow-sm">
                                <i className="fa-solid fa-check"></i>
                            </div>
                            <div>
                                <h3 className="text-xl font-bold text-slate-900">
                                    Thank You for Your Feedback!
                                </h3>
                                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 leading-relaxed">
                                    {isAnonymous
                                        ? "Your answers have been recorded anonymously. Your identity remains strictly protected."
                                        : "Your response has been successfully recorded."}
                                </p>
                            </div>

                            <div className="pt-4 flex items-center justify-center gap-3">
                                {poll.results_visibility !== "creator_only" && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            if (onViewResults) onViewResults(poll.id);
                                        }}
                                        className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                        <i className="fa-solid fa-chart-pie text-xs"></i>
                                        <span>View Live Results</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                                >
                                    Close Window
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Poll Header Title & Anonymity Callout */}
                            <div className="space-y-2 border-b border-slate-100 pb-4">
                                <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                                    {poll.title}
                                </h2>

                                {poll.description && (
                                    <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                                        {poll.description}
                                    </p>
                                )}

                                {/* Privacy Disclosure Banner */}
                                <div className={`p-3 rounded-2xl border text-xs flex items-center gap-2.5 ${
                                    isAnonymous
                                        ? "bg-emerald-50/70 border-emerald-200 text-emerald-800"
                                        : "bg-blue-50/70 border-blue-200 text-blue-800"
                                }`}>
                                    <i className={`fa-solid ${isAnonymous ? "fa-shield-halved text-emerald-600" : "fa-user-check text-blue-600"} text-base shrink-0`}></i>
                                    <span>
                                        {poll.anonymity_notice || (isAnonymous
                                            ? "🔒 Strict Anonymity: Your answers are stored without any user ID or email link. Survey organizers cannot trace your identity."
                                            : "👤 Identified Notice: Your response will be recorded with your user profile name and department.")}
                                    </span>
                                </div>
                            </div>

                            {/* Questions List */}
                            <form onSubmit={handleSubmit} className="space-y-6">
                                {(poll.questions || []).map((q, qIdx) => {
                                    const isVisible = isQuestionVisible(q, poll.questions, answers);
                                    if (!isVisible) return null;

                                    return (
                                        <div
                                            key={q.id}
                                            className="p-5 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-3 transition-all"
                                        >
                                            <div>
                                                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                                    <span>{qIdx + 1}. {q.question_text}</span>
                                                    {q.is_required && <span className="text-red-500 font-bold">*</span>}
                                                </h3>
                                                {q.description && (
                                                    <p className="text-xs text-slate-500 mt-0.5">{q.description}</p>
                                                )}
                                            </div>

                                            {/* Single Choice (Radio) */}
                                            {q.question_type === "single_choice" && (
                                                <div className="space-y-2 pt-1">
                                                    {(q.options || []).map((opt, optIdx) => (
                                                        <label
                                                            key={optIdx}
                                                            className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                                                                answers[q.id] === opt
                                                                    ? "bg-teal-50 border-teal-400 text-teal-900 font-semibold shadow-xs"
                                                                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                                            }`}
                                                        >
                                                            <input
                                                                type="radio"
                                                                name={`question-${q.id}`}
                                                                value={opt}
                                                                checked={answers[q.id] === opt}
                                                                onChange={() => handleSetAnswer(q.id, opt)}
                                                                className="w-4 h-4 text-teal-600 focus:ring-0 cursor-pointer"
                                                            />
                                                            <span className="text-xs">{opt}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Multiple Choice (Checkbox) */}
                                            {q.question_type === "multiple_choice" && (
                                                <div className="space-y-2 pt-1">
                                                    {(q.options || []).map((opt, optIdx) => {
                                                        const currentArr = Array.isArray(answers[q.id]) ? answers[q.id] : [];
                                                        const isChecked = currentArr.includes(opt);
                                                        return (
                                                            <label
                                                                key={optIdx}
                                                                className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                                                                    isChecked
                                                                        ? "bg-teal-50 border-teal-400 text-teal-900 font-semibold shadow-xs"
                                                                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                                                }`}
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isChecked}
                                                                    onChange={() => handleToggleMultiChoice(q.id, opt)}
                                                                    className="w-4 h-4 text-teal-600 rounded focus:ring-0 cursor-pointer"
                                                                />
                                                                <span className="text-xs">{opt}</span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Star Rating */}
                                            {q.question_type === "rating" && (
                                                <div className="flex items-center gap-2 pt-1">
                                                    {Array.from({ length: q.rating_scale || 5 }, (_, i) => i + 1).map(star => (
                                                        <button
                                                            key={star}
                                                            type="button"
                                                            onClick={() => handleSetAnswer(q.id, star)}
                                                            className={`w-9 h-9 rounded-xl border text-sm transition-all cursor-pointer flex items-center justify-center ${
                                                                (answers[q.id] || 0) >= star
                                                                    ? "bg-amber-400 text-white border-amber-500 shadow-xs"
                                                                    : "bg-white text-slate-400 border-slate-200 hover:text-amber-400"
                                                            }`}
                                                        >
                                                            <i className="fa-solid fa-star"></i>
                                                        </button>
                                                    ))}
                                                    {answers[q.id] && (
                                                        <span className="text-xs font-bold text-amber-700 ml-2">
                                                            {answers[q.id]} / {q.rating_scale || 5} Stars
                                                        </span>
                                                    )}
                                                </div>
                                            )}

                                            {/* Likert Scale */}
                                            {q.question_type === "likert_scale" && (
                                                <div className="grid grid-cols-5 gap-2 pt-1 text-center">
                                                    {["Strongly Disagree", "Disagree", "Neutral", "Agree", "Strongly Agree"].map((label, idx) => {
                                                        const score = idx + 1;
                                                        return (
                                                            <button
                                                                key={score}
                                                                type="button"
                                                                onClick={() => handleSetAnswer(q.id, score)}
                                                                className={`p-2.5 rounded-xl border text-xs transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                                                                    answers[q.id] === score
                                                                        ? "bg-teal-600 text-white border-teal-700 font-bold shadow-xs"
                                                                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                                }`}
                                                            >
                                                                <span className="text-sm font-extrabold">{score}</span>
                                                                <span className="text-[10px] leading-tight opacity-90">{label}</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Yes / No */}
                                            {q.question_type === "yes_no" && (
                                                <div className="grid grid-cols-2 gap-3 pt-1">
                                                    {["Yes", "No"].map(opt => (
                                                        <button
                                                            key={opt}
                                                            type="button"
                                                            onClick={() => handleSetAnswer(q.id, opt)}
                                                            className={`p-3 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                                                                answers[q.id] === opt
                                                                    ? "bg-teal-600 text-white border-teal-700 shadow-xs"
                                                                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                            }`}
                                                        >
                                                            <i className={`fa-solid ${opt === "Yes" ? "fa-thumbs-up" : "fa-thumbs-down"}`}></i>
                                                            <span>{opt}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Dropdown Selection */}
                                            {q.question_type === "dropdown" && (
                                                <select
                                                    value={answers[q.id] || ""}
                                                    onChange={(e) => handleSetAnswer(q.id, e.target.value)}
                                                    className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-medium"
                                                >
                                                    <option value="">Select an option...</option>
                                                    {(q.options || []).map((opt, optIdx) => (
                                                        <option key={optIdx} value={opt}>{opt}</option>
                                                    ))}
                                                </select>
                                            )}

                                            {/* Short Text */}
                                            {q.question_type === "short_text" && (
                                                <input
                                                    type="text"
                                                    value={answers[q.id] || ""}
                                                    onChange={(e) => handleSetAnswer(q.id, e.target.value)}
                                                    placeholder="Enter your response..."
                                                    className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-medium"
                                                />
                                            )}

                                            {/* Long Text */}
                                            {q.question_type === "long_text" && (
                                                <textarea
                                                    value={answers[q.id] || ""}
                                                    onChange={(e) => handleSetAnswer(q.id, e.target.value)}
                                                    rows={3}
                                                    placeholder="Type your detailed remarks..."
                                                    className="w-full p-3 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-sans leading-relaxed"
                                                />
                                            )}

                                            {/* Date */}
                                            {q.question_type === "date" && (
                                                <input
                                                    type="date"
                                                    value={answers[q.id] || ""}
                                                    onChange={(e) => handleSetAnswer(q.id, e.target.value)}
                                                    className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500"
                                                />
                                            )}

                                            {/* Number */}
                                            {q.question_type === "number" && (
                                                <input
                                                    type="number"
                                                    value={answers[q.id] || ""}
                                                    onChange={(e) => handleSetAnswer(q.id, e.target.value)}
                                                    min={q.min_value !== null ? q.min_value : undefined}
                                                    max={q.max_value !== null ? q.max_value : undefined}
                                                    placeholder="Enter number..."
                                                    className="w-48 px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-medium"
                                                />
                                            )}
                                        </div>
                                    );
                                })}

                                <div className="pt-2">
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="w-full py-3 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white rounded-2xl text-xs font-bold shadow-lg shadow-teal-500/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                                    >
                                        <i className="fa-solid fa-paper-plane text-xs"></i>
                                        <span>{submitting ? "Submitting..." : "Submit My Response"}</span>
                                    </button>
                                </div>
                            </form>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
