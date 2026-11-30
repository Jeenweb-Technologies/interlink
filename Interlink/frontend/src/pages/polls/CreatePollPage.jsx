import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
    createPoll,
    updatePoll,
    getPollById,
    getAudienceTargets
} from "../../api/pollApi";

const QUESTION_TYPES = [
    { id: "single_choice", label: "Single Choice (Radio)", icon: "fa-solid fa-circle-dot" },
    { id: "multiple_choice", label: "Multiple Choice (Checkbox)", icon: "fa-solid fa-square-check" },
    { id: "rating", label: "Star Rating (1 - 5 or 10)", icon: "fa-solid fa-star" },
    { id: "likert_scale", label: "Likert Scale (1 - 5)", icon: "fa-solid fa-sliders" },
    { id: "yes_no", label: "Yes / No", icon: "fa-solid fa-thumbs-up" },
    { id: "short_text", label: "Short Text", icon: "fa-solid fa-font" },
    { id: "long_text", label: "Paragraph / Long Text", icon: "fa-solid fa-paragraph" },
    { id: "dropdown", label: "Dropdown Select", icon: "fa-solid fa-caret-down" },
    { id: "number", label: "Number Input", icon: "fa-solid fa-hashtag" },
    { id: "date", label: "Date Picker", icon: "fa-solid fa-calendar" }
];

const CATEGORIES = [
    { id: "general", label: "General Feedback" },
    { id: "workplace", label: "Workplace & Facilities" },
    { id: "hr", label: "HR & People Culture" },
    { id: "pulse", label: "Team Pulse Check" },
    { id: "event", label: "Event & Meeting Feedback" },
    { id: "it", label: "IT & Tooling Survey" }
];

export default function CreatePollPage() {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = Boolean(id);

    // Active wizard step / tab: 'setup' | 'questions' | 'privacy' | 'preview'
    const [activeTab, setActiveTab] = useState("setup");
    const [submitting, setSubmitting] = useState(false);
    const [fetchingPoll, setFetchingPoll] = useState(isEdit);

    // Setup fields
    const [type, setType] = useState("poll"); // poll | form | survey
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [category, setCategory] = useState("general");
    const [targetType, setTargetType] = useState("company");
    const [targetIds, setTargetIds] = useState([]);
    const [startAt, setStartAt] = useState("");
    const [hasExpiry, setHasExpiry] = useState(false);
    const [endAt, setEndAt] = useState("");

    // Privacy & Governance fields
    const [responseMode, setResponseMode] = useState("identified"); // anonymous | identified
    const [anonymityNotice, setAnonymityNotice] = useState("");
    const [isResponseLimitEnabled, setIsResponseLimitEnabled] = useState(false);
    const [maxResponsesPerUser, setMaxResponsesPerUser] = useState(1);
    const [hasTotalCap, setHasTotalCap] = useState(false);
    const [maxTotalResponses, setMaxTotalResponses] = useState(100);
    const [resultsVisibility, setResultsVisibility] = useState("respondents_after_vote"); // creator_only | respondents_after_vote | public_immediate
    const [allowComments, setAllowComments] = useState(false);
    const [isPinned, setIsPinned] = useState(false);
    const [remindersEnabled, setRemindersEnabled] = useState(true);
    const [reminderFrequencyDays, setReminderFrequencyDays] = useState(3);
    const [retentionPolicy, setRetentionPolicy] = useState("forever");

    // Questions array
    const [questions, setQuestions] = useState([
        {
            id: "q-1",
            question_text: "",
            description: "",
            question_type: "single_choice",
            is_required: true,
            options: ["Option 1", "Option 2"],
            rating_scale: 5,
            min_value: null,
            max_value: null,
            validation_rules: {},
            conditional_logic: null
        }
    ]);

    // Audience metadata (departments, teams, users)
    const [audienceTargets, setAudienceTargets] = useState({ departments: [], teams: [], users: [] });
    const [targetSearchTerm, setTargetSearchTerm] = useState("");

    // Live Simulator / Preview answers state
    const [previewAnswers, setPreviewAnswers] = useState({});

    // ─── Fetch Audience Targets ──────────────────────────────────────────────
    useEffect(() => {
        getAudienceTargets()
            .then(res => {
                if (res.data?.success && res.data.targets) {
                    setAudienceTargets(res.data.targets);
                }
            })
            .catch(err => {
                console.error("Failed to load audience targets:", err);
            });
    }, []);

    // ─── Fetch Existing Poll if Edit Mode ────────────────────────────────────
    useEffect(() => {
        if (!id) return;
        setFetchingPoll(true);
        getPollById(id)
            .then(res => {
                if (res.data?.success && res.data.poll) {
                    const p = res.data.poll;
                    setType(p.type || "poll");
                    setTitle(p.title || "");
                    setDescription(p.description || "");
                    setCategory(p.category || "general");
                    setTargetType(p.target_type || "company");
                    setTargetIds(Array.isArray(p.target_ids) ? p.target_ids : []);
                    setResponseMode(p.response_mode || "identified");
                    setAnonymityNotice(p.anonymity_notice || "");
                    setIsResponseLimitEnabled(Boolean(p.is_response_limit_enabled));
                    setMaxResponsesPerUser(p.max_responses_per_user || 1);
                    setHasTotalCap(Boolean(p.max_total_responses));
                    setMaxTotalResponses(p.max_total_responses || 100);
                    setResultsVisibility(p.results_visibility || "respondents_after_vote");
                    setAllowComments(Boolean(p.allow_comments));
                    setIsPinned(Boolean(p.is_pinned));
                    setRemindersEnabled(p.reminders_enabled !== false);
                    setReminderFrequencyDays(p.reminder_frequency_days || 3);
                    setRetentionPolicy(p.retention_policy || "forever");

                    if (p.start_at) {
                        setStartAt(p.start_at.replace("T", " ").slice(0, 16));
                    }
                    if (p.end_at) {
                        setHasExpiry(true);
                        setEndAt(p.end_at.replace("T", " ").slice(0, 16));
                    } else {
                        setHasExpiry(false);
                        setEndAt("");
                    }

                    if (Array.isArray(p.questions) && p.questions.length > 0) {
                        setQuestions(p.questions.map((q, idx) => ({
                            ...q,
                            id: q.id || `q-${idx + 1}`,
                            options: Array.isArray(q.options) ? q.options : ["Option 1", "Option 2"]
                        })));
                    }
                } else {
                    toast.error("Could not load poll data");
                    navigate("/polls");
                }
            })
            .catch(err => {
                toast.error(err.response?.data?.message || "Failed to load poll details");
                navigate("/polls");
            })
            .finally(() => {
                setFetchingPoll(false);
            });
    }, [id, navigate]);

    // ─── Question Management ─────────────────────────────────────────────────
    const handleAddQuestion = () => {
        const nextId = `q-${Date.now()}`;
        setQuestions(prev => [
            ...prev,
            {
                id: nextId,
                question_text: "",
                description: "",
                question_type: type === "poll" ? "single_choice" : "short_text",
                is_required: true,
                options: ["Option 1", "Option 2"],
                rating_scale: 5,
                min_value: null,
                max_value: null,
                validation_rules: {},
                conditional_logic: null
            }
        ]);
    };

    const handleDuplicateQuestion = (index) => {
        const source = questions[index];
        const nextId = `q-${Date.now()}`;
        const duplicate = {
            ...source,
            id: nextId,
            question_text: source.question_text ? `${source.question_text} (Copy)` : "",
            options: source.options ? [...source.options] : ["Option 1", "Option 2"],
            conditional_logic: null // Reset conditional logic on copy to prevent circular refs
        };
        setQuestions(prev => {
            const next = [...prev];
            next.splice(index + 1, 0, duplicate);
            return next;
        });
        toast.success("Question duplicated");
    };

    const handleUpdateQuestion = (index, updates) => {
        setQuestions(prev => {
            const next = [...prev];
            next[index] = { ...next[index], ...updates };
            return next;
        });
    };

    const handleRemoveQuestion = (index) => {
        if (questions.length <= 1) {
            toast.error("A poll or survey must contain at least one question");
            return;
        }
        setQuestions(prev => prev.filter((_, i) => i !== index));
    };

    const handleMoveQuestion = (index, direction) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= questions.length) return;
        setQuestions(prev => {
            const copy = [...prev];
            const temp = copy[index];
            copy[index] = copy[targetIndex];
            copy[targetIndex] = temp;
            return copy;
        });
    };

    // Option manipulation
    const handleAddOption = (qIdx) => {
        setQuestions(prev => {
            const next = [...prev];
            const opts = [...(next[qIdx].options || [])];
            opts.push(`Option ${opts.length + 1}`);
            next[qIdx].options = opts;
            return next;
        });
    };

    const handleUpdateOption = (qIdx, optIdx, val) => {
        setQuestions(prev => {
            const next = [...prev];
            const opts = [...(next[qIdx].options || [])];
            opts[optIdx] = val;
            next[qIdx].options = opts;
            return next;
        });
    };

    const handleRemoveOption = (qIdx, optIdx) => {
        setQuestions(prev => {
            const next = [...prev];
            const opts = next[qIdx].options.filter((_, i) => i !== optIdx);
            if (opts.length < 2 && ["single_choice", "multiple_choice", "dropdown"].includes(next[qIdx].question_type)) {
                toast.error("At least 2 options are required for choice questions");
                return prev;
            }
            next[qIdx].options = opts;
            return next;
        });
    };

    // Audience selection
    const handleToggleTargetId = (targetId) => {
        setTargetIds(prev =>
            prev.includes(targetId) ? prev.filter(x => x !== targetId) : [...prev, targetId]
        );
    };

    const handleSelectAllTargets = (list) => {
        const allIds = list.map(item => item.id);
        const hasAll = allIds.every(tid => targetIds.includes(tid));
        if (hasAll) {
            setTargetIds(prev => prev.filter(x => !allIds.includes(x)));
        } else {
            setTargetIds(prev => Array.from(new Set([...prev, ...allIds])));
        }
    };

    // ─── Filtered Targets by Search ──────────────────────────────────────────
    const filteredDepartments = useMemo(() => {
        if (!targetSearchTerm.trim()) return audienceTargets.departments;
        return audienceTargets.departments.filter(d =>
            d.name.toLowerCase().includes(targetSearchTerm.toLowerCase())
        );
    }, [audienceTargets.departments, targetSearchTerm]);

    const filteredTeams = useMemo(() => {
        if (!targetSearchTerm.trim()) return audienceTargets.teams;
        return audienceTargets.teams.filter(t =>
            t.name.toLowerCase().includes(targetSearchTerm.toLowerCase())
        );
    }, [audienceTargets.teams, targetSearchTerm]);

    const filteredUsers = useMemo(() => {
        if (!targetSearchTerm.trim()) return audienceTargets.users;
        const q = targetSearchTerm.toLowerCase();
        return audienceTargets.users.filter(u =>
            (u.name && u.name.toLowerCase().includes(q)) ||
            (u.email && u.email.toLowerCase().includes(q)) ||
            (u.designation && u.designation.toLowerCase().includes(q)) ||
            (u.department_name && u.department_name.toLowerCase().includes(q))
        );
    }, [audienceTargets.users, targetSearchTerm]);

    // ─── Validation & Submit ─────────────────────────────────────────────────
    const handleSubmit = async (publishStatus = "published") => {
        if (!title.trim()) {
            toast.error("Please provide a title for this item");
            setActiveTab("setup");
            return;
        }

        if (targetType !== "company" && targetIds.length === 0) {
            toast.error(`Please select at least one targeted ${targetType === "department" ? "department" : targetType === "team" ? "team" : "employee"}`);
            setActiveTab("setup");
            return;
        }

        // Validate questions
        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            if (!q.question_text.trim()) {
                toast.error(`Question ${i + 1} is missing question text`);
                setActiveTab("questions");
                return;
            }
            if (["single_choice", "multiple_choice", "dropdown"].includes(q.question_type)) {
                if (!q.options || q.options.length < 2) {
                    toast.error(`Question ${i + 1} must have at least 2 choices`);
                    setActiveTab("questions");
                    return;
                }
            }
        }

        setSubmitting(true);
        try {
            const payload = {
                type,
                title: title.trim(),
                description: description.trim() || null,
                category,
                status: publishStatus,
                response_mode: responseMode,
                anonymity_notice: anonymityNotice.trim() || null,
                target_type: targetType,
                target_ids: targetType === "company" ? [] : targetIds,
                start_at: startAt ? startAt.replace("T", " ") : new Date(),
                end_at: hasExpiry && endAt ? endAt.replace("T", " ") : null,
                is_response_limit_enabled: isResponseLimitEnabled,
                max_responses_per_user: maxResponsesPerUser,
                max_total_responses: hasTotalCap ? Number(maxTotalResponses) : null,
                results_visibility: resultsVisibility,
                allow_comments: allowComments,
                is_pinned: isPinned,
                reminders_enabled: remindersEnabled,
                reminder_frequency_days: reminderFrequencyDays,
                retention_policy: retentionPolicy,
                questions: questions.map((q, idx) => ({
                    question_order: idx + 1,
                    question_text: q.question_text.trim(),
                    description: q.description?.trim() || null,
                    question_type: q.question_type,
                    is_required: q.is_required !== false,
                    options: q.options || [],
                    rating_scale: q.rating_scale || 5,
                    min_value: q.min_value,
                    max_value: q.max_value,
                    validation_rules: q.validation_rules || {},
                    conditional_logic: q.conditional_logic || null
                }))
            };

            let res;
            if (isEdit) {
                res = await updatePoll(id, payload);
                toast.success("Poll updated successfully!");
            } else {
                res = await createPoll(payload);
                toast.success(`${type.toUpperCase()} published successfully!`);
            }

            if (res.data?.success) {
                navigate("/polls");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || "Failed to save poll");
        } finally {
            setSubmitting(false);
        }
    };

    // ─── Conditional Logic Evaluation for Preview Simulator ──────────────────
    const isQuestionVisibleInPreview = (q, allQuestions, answers) => {
        if (!q.conditional_logic) return true;
        const { depends_on_question_id, operator, value } = q.conditional_logic;
        if (!depends_on_question_id) return true;

        const parentAnswer = answers[depends_on_question_id];
        if (parentAnswer === undefined || parentAnswer === null || parentAnswer === "") return false;

        const strVal = String(value).toLowerCase().trim();
        const parentStr = Array.isArray(parentAnswer)
            ? parentAnswer.map(v => String(v).toLowerCase().trim())
            : String(parentAnswer).toLowerCase().trim();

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

    if (fetchingPoll) {
        return (
            <div className="w-full min-h-screen bg-slate-50 flex items-center justify-center p-8">
                <div className="flex flex-col items-center gap-3 text-slate-500">
                    <i className="fa-solid fa-spinner fa-spin text-3xl text-teal-600"></i>
                    <p className="text-sm font-semibold">Loading poll configuration...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full min-h-screen bg-slate-50/70 flex flex-col pb-24">
            {/* ═════════════════ TOP STICKY BAR ═════════════════ */}
            <div className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-xs">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
                    {/* Breadcrumbs */}
                    <nav className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                        <Link to="/user/home" className="hover:text-teal-600 transition-colors">
                            Dashboard
                        </Link>
                        <span>/</span>
                        <Link to="/polls" className="hover:text-teal-600 transition-colors">
                            Polls &amp; Surveys
                        </Link>
                        <span>/</span>
                        <span className="font-semibold text-slate-800">
                            {isEdit ? "Edit Poll" : "New Poll & Form"}
                        </span>
                    </nav>

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                            <button
                                type="button"
                                onClick={() => navigate("/polls")}
                                className="w-9 h-9 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                title="Back to Polls"
                            >
                                <i className="fa-solid fa-arrow-left text-xs"></i>
                            </button>

                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                                        {isEdit ? "Edit Form & Settings" : "Create Poll, Form or Survey"}
                                    </h1>
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-teal-50 text-teal-700 border border-teal-200">
                                        {type}
                                    </span>
                                    {responseMode === "anonymous" ? (
                                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                            <i className="fa-solid fa-user-shield text-[10px]"></i>
                                            Zero-Knowledge Anonymous
                                        </span>
                                    ) : (
                                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                                            <i className="fa-solid fa-id-badge text-[10px]"></i>
                                            Identified
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Top Action Buttons */}
                        <div className="flex items-center gap-2.5 self-end md:self-auto shrink-0">
                            <button
                                type="button"
                                onClick={() => navigate("/polls")}
                                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                                Discard
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSubmit("draft")}
                                disabled={submitting}
                                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 transition-all cursor-pointer shadow-2xs"
                            >
                                Save Draft
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSubmit("published")}
                                disabled={submitting}
                                className="px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white shadow-md shadow-teal-500/20 transition-all cursor-pointer flex items-center gap-2"
                            >
                                <i className="fa-solid fa-paper-plane text-xs"></i>
                                <span>{submitting ? "Publishing..." : isEdit ? "Save Changes" : "Publish Live"}</span>
                            </button>
                        </div>
                    </div>

                    {/* Step Tabs Navigation */}
                    <div className="flex items-center gap-1 sm:gap-2 mt-5 pt-3 border-t border-slate-100 overflow-x-auto no-scrollbar">
                        <button
                            type="button"
                            onClick={() => setActiveTab("setup")}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                                activeTab === "setup"
                                    ? "bg-teal-50 text-teal-800 border border-teal-200 shadow-2xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                            }`}
                        >
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                                activeTab === "setup" ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-600"
                            }`}>
                                1
                            </span>
                            <span>1. Setup &amp; Audience</span>
                            {title.trim() && (
                                <i className="fa-solid fa-circle-check text-emerald-500 text-[11px]"></i>
                            )}
                        </button>

                        <div className="w-4 h-0.5 bg-slate-200 shrink-0"></div>

                        <button
                            type="button"
                            onClick={() => setActiveTab("questions")}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                                activeTab === "questions"
                                    ? "bg-teal-50 text-teal-800 border border-teal-200 shadow-2xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                            }`}
                        >
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                                activeTab === "questions" ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-600"
                            }`}>
                                2
                            </span>
                            <span>2. Questions &amp; Logic</span>
                            <span className="px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                                {questions.length}
                            </span>
                        </button>

                        <div className="w-4 h-0.5 bg-slate-200 shrink-0"></div>

                        <button
                            type="button"
                            onClick={() => setActiveTab("privacy")}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                                activeTab === "privacy"
                                    ? "bg-teal-50 text-teal-800 border border-teal-200 shadow-2xs"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                            }`}
                        >
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold ${
                                activeTab === "privacy" ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-600"
                            }`}>
                                3
                            </span>
                            <span>3. Privacy &amp; Governance</span>
                        </button>

                        <div className="w-4 h-0.5 bg-slate-200 shrink-0"></div>

                        <button
                            type="button"
                            onClick={() => setActiveTab("preview")}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                                activeTab === "preview"
                                    ? "bg-teal-600 text-white shadow-xs"
                                    : "text-teal-700 hover:bg-teal-50"
                            }`}
                        >
                            <i className="fa-solid fa-eye text-xs"></i>
                            <span>4. Live Simulator &amp; Test</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* ═════════════════ MAIN BODY CONTAINER ═════════════════ */}
            <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 mt-6">
                {/* ─────────────────────────────────────────────────────────────
                    TAB 1: SETUP & AUDIENCE
                ───────────────────────────────────────────────────────────── */}
                {activeTab === "setup" && (
                    <div className="space-y-6 animate-in fade-in duration-150">
                        {/* Format Type Selector */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                Form Structure &amp; Format
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                {[
                                    {
                                        id: "poll",
                                        title: "Quick Poll",
                                        desc: "1-2 focused questions for rapid voting, team consensus, and real-time tallying.",
                                        icon: "fa-solid fa-square-poll-vertical",
                                        badge: "Instant Engagement"
                                    },
                                    {
                                        id: "survey",
                                        title: "Feedback Survey",
                                        desc: "Multi-question in-depth feedback with star ratings, Likert scales, and open remarks.",
                                        icon: "fa-solid fa-clipboard-question",
                                        badge: "Deep Insights"
                                    },
                                    {
                                        id: "form",
                                        title: "Custom Form",
                                        desc: "Structured data intake with validations, date pickers, numbers, and conditional flows.",
                                        icon: "fa-solid fa-list-check",
                                        badge: "Structured Data"
                                    }
                                ].map(item => (
                                    <div
                                        key={item.id}
                                        onClick={() => setType(item.id)}
                                        className={`p-5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
                                            type === item.id
                                                ? "border-teal-500 bg-teal-50/40 shadow-xs"
                                                : "border-slate-200 hover:border-slate-300 bg-white"
                                        }`}
                                    >
                                        <div>
                                            <div className="flex items-center justify-between mb-2">
                                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm ${
                                                    type === item.id ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-600"
                                                }`}>
                                                    <i className={item.icon}></i>
                                                </div>
                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                                    type === item.id ? "bg-teal-100 text-teal-800" : "bg-slate-100 text-slate-600"
                                                }`}>
                                                    {item.badge}
                                                </span>
                                            </div>
                                            <h3 className="text-sm font-bold text-slate-900 mb-1">{item.title}</h3>
                                            <p className="text-xs text-slate-500 leading-relaxed">{item.desc}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Title, Category & Context */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Title <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder="e.g. Q4 Workplace Pulse & Hybrid Schedule Feedback"
                                        className="w-full px-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-semibold text-slate-800"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Category
                                    </label>
                                    <select
                                        value={category}
                                        onChange={(e) => setCategory(e.target.value)}
                                        className="w-full px-4 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-semibold"
                                    >
                                        {CATEGORIES.map(c => (
                                            <option key={c.id} value={c.id}>{c.label}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Description &amp; Guidelines (Optional)
                                </label>
                                <textarea
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    rows={3}
                                    placeholder="Explain the background of this survey, how responses will drive workplace decisions, estimated completion time, and any instructions..."
                                    className="w-full p-4 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 leading-relaxed font-sans"
                                />
                            </div>
                        </div>

                        {/* Audience Targeting Card */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                            <div>
                                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Audience Targeting
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Define who should receive this poll or survey across your organization
                                </p>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {[
                                    { id: "company", label: "Entire Organization", desc: "All active company employees", icon: "fa-solid fa-building" },
                                    { id: "department", label: "Departments", desc: "Selected departmental units", icon: "fa-solid fa-sitemap" },
                                    { id: "team", label: "Teams / Roles", desc: "Specific teams & groups", icon: "fa-solid fa-users" },
                                    { id: "users", label: "Selected Individuals", desc: "Targeted single accounts", icon: "fa-solid fa-user-check" }
                                ].map(target => (
                                    <div
                                        key={target.id}
                                        onClick={() => {
                                            setTargetType(target.id);
                                            setTargetIds([]);
                                        }}
                                        className={`p-4 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5 ${
                                            targetType === target.id
                                                ? "border-teal-500 bg-teal-50/50 shadow-xs text-teal-900 font-bold"
                                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                                        }`}
                                    >
                                        <i className={`${target.icon} text-lg ${targetType === target.id ? "text-teal-600" : "text-slate-400"}`}></i>
                                        <span className="text-xs font-bold">{target.label}</span>
                                        <span className="text-[10px] text-slate-400 leading-tight">{target.desc}</span>
                                    </div>
                                ))}
                            </div>

                            {/* Specific Target Selector Area */}
                            {targetType !== "company" && (
                                <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-slate-700">
                                                Selected {targetType === "department" ? "Departments" : targetType === "team" ? "Teams" : "Employees"}:
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-bold">
                                                {targetIds.length} chosen
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            {/* Search box inside targets */}
                                            <div className="relative">
                                                <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                                                <input
                                                    type="text"
                                                    value={targetSearchTerm}
                                                    onChange={(e) => setTargetSearchTerm(e.target.value)}
                                                    placeholder="Search options..."
                                                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500 w-44 sm:w-56"
                                                />
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const list = targetType === "department"
                                                        ? filteredDepartments
                                                        : targetType === "team"
                                                            ? filteredTeams
                                                            : filteredUsers;
                                                    handleSelectAllTargets(list);
                                                }}
                                                className="px-3 py-1.5 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer"
                                            >
                                                Select All
                                            </button>
                                        </div>
                                    </div>

                                    {/* Chips selection grid */}
                                    <div className="flex flex-wrap gap-2 max-h-52 overflow-y-auto p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
                                        {targetType === "department" && (
                                            filteredDepartments.length === 0 ? (
                                                <div className="text-xs text-slate-400 py-2">No departments match your filter.</div>
                                            ) : (
                                                filteredDepartments.map(dept => {
                                                    const isSelected = targetIds.includes(dept.id);
                                                    return (
                                                        <button
                                                            key={dept.id}
                                                            type="button"
                                                            onClick={() => handleToggleTargetId(dept.id)}
                                                            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer flex items-center gap-2 ${
                                                                isSelected
                                                                    ? "bg-teal-600 text-white border-teal-600 shadow-xs font-semibold"
                                                                    : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                                                            }`}
                                                        >
                                                            <i className={`fa-solid ${isSelected ? "fa-check" : "fa-plus"} text-[10px]`}></i>
                                                            <span>{dept.name}</span>
                                                            <span className={`text-[10px] ${isSelected ? "text-teal-200" : "text-slate-400"}`}>
                                                                ({dept.user_count || 0})
                                                            </span>
                                                        </button>
                                                    );
                                                })
                                            )
                                        )}

                                        {targetType === "team" && (
                                            filteredTeams.length === 0 ? (
                                                <div className="text-xs text-slate-400 py-2">No teams match your filter.</div>
                                            ) : (
                                                filteredTeams.map(team => {
                                                    const isSelected = targetIds.includes(team.id);
                                                    return (
                                                        <button
                                                            key={team.id}
                                                            type="button"
                                                            onClick={() => handleToggleTargetId(team.id)}
                                                            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer flex items-center gap-2 ${
                                                                isSelected
                                                                    ? "bg-teal-600 text-white border-teal-600 shadow-xs font-semibold"
                                                                    : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                                                            }`}
                                                        >
                                                            <i className={`fa-solid ${isSelected ? "fa-check" : "fa-plus"} text-[10px]`}></i>
                                                            <span>{team.name}</span>
                                                            <span className={`text-[10px] ${isSelected ? "text-teal-200" : "text-slate-400"}`}>
                                                                ({team.user_count || 0})
                                                            </span>
                                                        </button>
                                                    );
                                                })
                                            )
                                        )}

                                        {targetType === "users" && (
                                            filteredUsers.length === 0 ? (
                                                <div className="text-xs text-slate-400 py-2">No users match your filter.</div>
                                            ) : (
                                                filteredUsers.map(u => {
                                                    const isSelected = targetIds.includes(u.id);
                                                    return (
                                                        <button
                                                            key={u.id}
                                                            type="button"
                                                            onClick={() => handleToggleTargetId(u.id)}
                                                            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer flex items-center gap-2 ${
                                                                isSelected
                                                                    ? "bg-teal-600 text-white border-teal-600 shadow-xs font-semibold"
                                                                    : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                                                            }`}
                                                        >
                                                            <i className={`fa-solid ${isSelected ? "fa-check" : "fa-plus"} text-[10px]`}></i>
                                                            <span>{u.name}</span>
                                                            <span className={`text-[10px] ${isSelected ? "text-teal-200" : "text-slate-400"}`}>
                                                                {u.designation ? `(${u.designation})` : ""}
                                                            </span>
                                                        </button>
                                                    );
                                                })
                                            )
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Timing, Schedule & Response Deadline */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                            <div>
                                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Schedule &amp; Response Deadline
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Configure active launch timing and automatic closure criteria
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2">
                                    <label className="text-xs font-bold text-slate-800 flex items-center gap-2">
                                        <i className="fa-solid fa-hourglass-start text-teal-600"></i>
                                        <span>Start Date &amp; Time</span>
                                    </label>
                                    <input
                                        type="datetime-local"
                                        value={startAt}
                                        onChange={(e) => setStartAt(e.target.value)}
                                        className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-semibold text-slate-700"
                                    />
                                    <span className="text-[11px] text-slate-400 block">
                                        Leave empty to open immediately once published
                                    </span>
                                </div>

                                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-bold text-slate-800 flex items-center gap-2">
                                            <i className="fa-solid fa-hourglass-end text-rose-500"></i>
                                            <span>Set Response Deadline</span>
                                        </label>
                                        <input
                                            type="checkbox"
                                            checked={hasExpiry}
                                            onChange={(e) => setHasExpiry(e.target.checked)}
                                            className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-0"
                                        />
                                    </div>

                                    {hasExpiry ? (
                                        <input
                                            type="datetime-local"
                                            value={endAt}
                                            onChange={(e) => setEndAt(e.target.value)}
                                            required={hasExpiry}
                                            className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-semibold text-slate-700"
                                        />
                                    ) : (
                                        <div className="text-xs text-slate-400 italic py-2">
                                            No deadline set. Submissions will remain open indefinitely until manually closed.
                                        </div>
                                    )}
                                    <span className="text-[11px] text-slate-400 block">
                                        Once the deadline passes, submissions are automatically closed.
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Step 1 Footer */}
                        <div className="flex items-center justify-between pt-2">
                            <button
                                type="button"
                                onClick={() => navigate("/polls")}
                                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors"
                            >
                                Cancel
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    if (!title.trim()) {
                                        toast.error("Please enter a title before proceeding");
                                        return;
                                    }
                                    setActiveTab("questions");
                                }}
                                className="px-6 py-2.5 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
                            >
                                <span>Continue to Questions</span>
                                <i className="fa-solid fa-arrow-right text-[11px]"></i>
                            </button>
                        </div>
                    </div>
                )}

                {/* ─────────────────────────────────────────────────────────────
                    TAB 2: QUESTIONS & LOGIC
                ───────────────────────────────────────────────────────────── */}
                {activeTab === "questions" && (
                    <div className="space-y-6 animate-in fade-in duration-150">
                        {/* Questions Header Bar */}
                        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                    <span>Form Questions &amp; Interactive Inputs</span>
                                    <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-xs font-extrabold">
                                        {questions.length} question{questions.length !== 1 ? "s" : ""}
                                    </span>
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Reorder, configure 10 input types, set required constraints, and wire conditional branching
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={handleAddQuestion}
                                className="px-4 py-2.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-2 transition-all cursor-pointer self-start sm:self-auto shrink-0"
                            >
                                <i className="fa-solid fa-plus text-xs"></i>
                                <span>Add New Question</span>
                            </button>
                        </div>

                        {/* Question Cards List */}
                        <div className="space-y-5">
                            {questions.map((q, qIdx) => (
                                <div
                                    key={q.id || qIdx}
                                    className="p-6 rounded-3xl border-2 border-slate-200/90 bg-white hover:border-slate-300 transition-all shadow-xs space-y-5 relative"
                                >
                                    {/* Top Question Row: Type, Number, Reorder, Required, Delete */}
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <span className="w-7 h-7 rounded-xl bg-teal-600 text-white text-xs font-extrabold flex items-center justify-center shadow-xs">
                                                {qIdx + 1}
                                            </span>

                                            {/* Question Type selector */}
                                            <div className="relative">
                                                <select
                                                    value={q.question_type}
                                                    onChange={(e) => handleUpdateQuestion(qIdx, { question_type: e.target.value })}
                                                    className="pl-3 pr-8 py-1.5 text-xs font-bold rounded-xl bg-slate-100 border border-slate-200 text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 cursor-pointer"
                                                >
                                                    {QUESTION_TYPES.map(t => (
                                                        <option key={t.id} value={t.id}>{t.label}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 self-end sm:self-auto">
                                            {/* Required checkbox toggle */}
                                            <label className="flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100">
                                                <input
                                                    type="checkbox"
                                                    checked={q.is_required}
                                                    onChange={(e) => handleUpdateQuestion(qIdx, { is_required: e.target.checked })}
                                                    className="w-3.5 h-3.5 text-teal-600 rounded border-slate-300 focus:ring-0"
                                                />
                                                <span>Required</span>
                                            </label>

                                            {/* Reorder Buttons */}
                                            <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                                                <button
                                                    type="button"
                                                    disabled={qIdx === 0}
                                                    onClick={() => handleMoveQuestion(qIdx, -1)}
                                                    className="w-7 h-7 text-slate-400 hover:text-slate-800 hover:bg-slate-200 disabled:opacity-30 cursor-pointer flex items-center justify-center"
                                                    title="Move Question Up"
                                                >
                                                    <i className="fa-solid fa-chevron-up text-xs"></i>
                                                </button>
                                                <div className="w-[1px] h-4 bg-slate-200"></div>
                                                <button
                                                    type="button"
                                                    disabled={qIdx === questions.length - 1}
                                                    onClick={() => handleMoveQuestion(qIdx, 1)}
                                                    className="w-7 h-7 text-slate-400 hover:text-slate-800 hover:bg-slate-200 disabled:opacity-30 cursor-pointer flex items-center justify-center"
                                                    title="Move Question Down"
                                                >
                                                    <i className="fa-solid fa-chevron-down text-xs"></i>
                                                </button>
                                            </div>

                                            {/* Duplicate Button */}
                                            <button
                                                type="button"
                                                onClick={() => handleDuplicateQuestion(qIdx)}
                                                className="w-7 h-7 rounded-lg text-slate-400 hover:text-teal-600 hover:bg-teal-50 cursor-pointer flex items-center justify-center"
                                                title="Duplicate Question"
                                            >
                                                <i className="fa-regular fa-copy text-xs"></i>
                                            </button>

                                            {/* Remove Question Button */}
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveQuestion(qIdx)}
                                                className="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer flex items-center justify-center"
                                                title="Delete Question"
                                            >
                                                <i className="fa-solid fa-trash-can text-xs"></i>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Question Text & Description */}
                                    <div className="space-y-2.5">
                                        <input
                                            type="text"
                                            value={q.question_text}
                                            onChange={(e) => handleUpdateQuestion(qIdx, { question_text: e.target.value })}
                                            placeholder={`e.g. ${
                                                q.question_type === "rating"
                                                    ? "How satisfied are you with our hybrid working setup?"
                                                    : q.question_type === "likert_scale"
                                                        ? "I feel empowered to make autonomous decisions in my role."
                                                        : "What is your primary office location?"
                                            }`}
                                            className="w-full px-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-bold text-slate-900"
                                        />

                                        <input
                                            type="text"
                                            value={q.description || ""}
                                            onChange={(e) => handleUpdateQuestion(qIdx, { description: e.target.value })}
                                            placeholder="Optional subtitle / instructional hint shown beneath question..."
                                            className="w-full px-3.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none text-slate-600"
                                        />
                                    </div>

                                    {/* ─── Question Type Specific Configs ─── */}
                                    {/* Single Choice / Multiple Choice / Dropdown */}
                                    {["single_choice", "multiple_choice", "dropdown"].includes(q.question_type) && (
                                        <div className="pt-2 space-y-2.5 bg-slate-50/60 p-4 rounded-2xl border border-slate-200/60">
                                            <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center justify-between">
                                                <span>Answer Choices:</span>
                                                <span className="text-slate-400 font-normal">Min 2 choices required</span>
                                            </div>

                                            <div className="space-y-2">
                                                {(q.options || []).map((opt, optIdx) => (
                                                    <div key={optIdx} className="flex items-center gap-2.5">
                                                        <i className={
                                                            q.question_type === "single_choice"
                                                                ? "fa-regular fa-circle text-slate-400 text-xs"
                                                                : q.question_type === "dropdown"
                                                                    ? "fa-solid fa-list-ol text-slate-400 text-xs"
                                                                    : "fa-regular fa-square text-slate-400 text-xs"
                                                        }></i>
                                                        <input
                                                            type="text"
                                                            value={opt}
                                                            onChange={(e) => handleUpdateOption(qIdx, optIdx, e.target.value)}
                                                            placeholder={`Choice ${optIdx + 1}`}
                                                            className="flex-1 px-3.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-medium text-slate-800"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveOption(qIdx, optIdx)}
                                                            className="w-7 h-7 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg cursor-pointer flex items-center justify-center"
                                                            title="Delete Choice"
                                                        >
                                                            <i className="fa-solid fa-xmark text-xs"></i>
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => handleAddOption(qIdx)}
                                                className="text-xs font-bold text-teal-600 hover:text-teal-700 flex items-center gap-1.5 pt-1 cursor-pointer"
                                            >
                                                <i className="fa-solid fa-plus text-[10px]"></i>
                                                <span>Add Another Choice</span>
                                            </button>
                                        </div>
                                    )}

                                    {/* Star Rating Scale */}
                                    {q.question_type === "rating" && (
                                        <div className="pt-2 flex items-center gap-3 bg-slate-50/60 p-4 rounded-2xl border border-slate-200/60">
                                            <span className="text-xs font-bold text-slate-700">Rating Scale Maximum:</span>
                                            <div className="flex items-center gap-2">
                                                {[5, 10].map(scale => (
                                                    <button
                                                        key={scale}
                                                        type="button"
                                                        onClick={() => handleUpdateQuestion(qIdx, { rating_scale: scale })}
                                                        className={`px-4 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                                                            (q.rating_scale || 5) === scale
                                                                ? "bg-amber-400 text-amber-950 border-amber-500 shadow-2xs"
                                                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                        }`}
                                                    >
                                                        <i className="fa-solid fa-star text-amber-500"></i>
                                                        <span>{scale} Stars</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Likert Scale Hint */}
                                    {q.question_type === "likert_scale" && (
                                        <div className="p-3 rounded-2xl bg-slate-50 text-xs text-slate-600 border border-slate-200/60 flex items-center gap-2">
                                            <i className="fa-solid fa-sliders text-teal-600"></i>
                                            <span>
                                                Standard 5-point Likert scale will be rendered: <strong>Strongly Disagree (1)</strong> to <strong>Strongly Agree (5)</strong>.
                                            </span>
                                        </div>
                                    )}

                                    {/* Yes / No Hint */}
                                    {q.question_type === "yes_no" && (
                                        <div className="p-3 rounded-2xl bg-slate-50 text-xs text-slate-600 border border-slate-200/60 flex items-center gap-2">
                                            <i className="fa-solid fa-thumbs-up text-teal-600"></i>
                                            <span>
                                                Two-option boolean binary prompt: <strong>Yes</strong> or <strong>No</strong> buttons with thumbs icons.
                                            </span>
                                        </div>
                                    )}

                                    {/* Number range config */}
                                    {q.question_type === "number" && (
                                        <div className="grid grid-cols-2 gap-3 bg-slate-50/60 p-4 rounded-2xl border border-slate-200/60">
                                            <div>
                                                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                                    Minimum Value
                                                </label>
                                                <input
                                                    type="number"
                                                    value={q.min_value ?? ""}
                                                    onChange={(e) => handleUpdateQuestion(qIdx, { min_value: e.target.value === "" ? null : Number(e.target.value) })}
                                                    placeholder="e.g. 0"
                                                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                                    Maximum Value
                                                </label>
                                                <input
                                                    type="number"
                                                    value={q.max_value ?? ""}
                                                    onChange={(e) => handleUpdateQuestion(qIdx, { max_value: e.target.value === "" ? null : Number(e.target.value) })}
                                                    placeholder="e.g. 100"
                                                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none"
                                                />
                                            </div>
                                        </div>
                                    )}

                                    {/* ─── Conditional Branching Logic Section ─── */}
                                    <div className="pt-3 border-t border-slate-100">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                                <i className="fa-solid fa-code-branch text-purple-600"></i>
                                                <span>Conditional Branching Logic</span>
                                                {q.conditional_logic && (
                                                    <span className="px-2 py-0.2 rounded-full bg-purple-100 text-purple-800 text-[10px] font-bold">
                                                        Active Rule
                                                    </span>
                                                )}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (q.conditional_logic) {
                                                        handleUpdateQuestion(qIdx, { conditional_logic: null });
                                                    } else {
                                                        const potentialParents = questions.slice(0, qIdx);
                                                        const parentId = potentialParents[0]?.id || "";
                                                        handleUpdateQuestion(qIdx, {
                                                            conditional_logic: {
                                                                depends_on_question_id: parentId,
                                                                operator: "equals",
                                                                value: ""
                                                            }
                                                        });
                                                    }
                                                }}
                                                className="text-xs font-bold text-purple-600 hover:text-purple-700 transition-colors cursor-pointer"
                                            >
                                                {q.conditional_logic ? "Remove Rule" : "+ Add Show/Hide Rule"}
                                            </button>
                                        </div>

                                        {q.conditional_logic && (
                                            <div className="mt-3 p-4 rounded-2xl bg-purple-50/70 border border-purple-200/80 text-xs flex flex-wrap items-center gap-2.5">
                                                <span className="font-bold text-purple-900">Show this question ONLY IF</span>
                                                <select
                                                    value={q.conditional_logic.depends_on_question_id || ""}
                                                    onChange={(e) => {
                                                        const nextLogic = { ...q.conditional_logic, depends_on_question_id: e.target.value };
                                                        handleUpdateQuestion(qIdx, { conditional_logic: nextLogic });
                                                    }}
                                                    className="px-3 py-1.5 rounded-xl bg-white border border-purple-200 font-bold text-slate-800 focus:outline-none"
                                                >
                                                    <option value="">Select Question...</option>
                                                    {questions.slice(0, qIdx).map((parentQ, pIdx) => (
                                                        <option key={parentQ.id} value={parentQ.id}>
                                                            Q{pIdx + 1}: {parentQ.question_text ? parentQ.question_text.slice(0, 35) : "Untitled"}...
                                                        </option>
                                                    ))}
                                                </select>

                                                <select
                                                    value={q.conditional_logic.operator || "equals"}
                                                    onChange={(e) => {
                                                        const nextLogic = { ...q.conditional_logic, operator: e.target.value };
                                                        handleUpdateQuestion(qIdx, { conditional_logic: nextLogic });
                                                    }}
                                                    className="px-3 py-1.5 rounded-xl bg-white border border-purple-200 font-bold text-slate-800 focus:outline-none"
                                                >
                                                    <option value="equals">equals</option>
                                                    <option value="not_equals">does not equal</option>
                                                    <option value="contains">contains</option>
                                                </select>

                                                <input
                                                    type="text"
                                                    value={q.conditional_logic.value || ""}
                                                    onChange={(e) => {
                                                        const nextLogic = { ...q.conditional_logic, value: e.target.value };
                                                        handleUpdateQuestion(qIdx, { conditional_logic: nextLogic });
                                                    }}
                                                    placeholder="Target Value / Choice Text"
                                                    className="px-3 py-1.5 rounded-xl bg-white border border-purple-200 font-medium text-slate-800 focus:outline-none"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Add Another Question Floating Trigger */}
                        <div className="flex justify-center pt-2">
                            <button
                                type="button"
                                onClick={handleAddQuestion}
                                className="px-5 py-2.5 rounded-2xl border-2 border-dashed border-teal-300 hover:border-teal-500 bg-teal-50/50 hover:bg-teal-50 text-teal-800 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer"
                            >
                                <i className="fa-solid fa-plus text-xs"></i>
                                <span>Add Another Question ({questions.length + 1})</span>
                            </button>
                        </div>

                        {/* Step 2 Footer */}
                        <div className="flex items-center justify-between pt-4">
                            <button
                                type="button"
                                onClick={() => setActiveTab("setup")}
                                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                <span>Back to Setup</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab("privacy")}
                                className="px-6 py-2.5 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
                            >
                                <span>Continue to Privacy &amp; Limits</span>
                                <i className="fa-solid fa-arrow-right text-[11px]"></i>
                            </button>
                        </div>
                    </div>
                )}

                {/* ─────────────────────────────────────────────────────────────
                    TAB 3: PRIVACY & GOVERNANCE
                ───────────────────────────────────────────────────────────── */}
                {activeTab === "privacy" && (
                    <div className="space-y-6 animate-in fade-in duration-150">
                        {/* Anonymity Mode Cards */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                            <div>
                                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Response Anonymity Mode <span className="text-red-500">*</span>
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Set whether employee identities are linked or cryptographically decoupled from survey answers
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div
                                    onClick={() => setResponseMode("anonymous")}
                                    className={`p-5 rounded-3xl border-2 transition-all cursor-pointer flex items-start gap-4 ${
                                        responseMode === "anonymous"
                                            ? "border-emerald-500 bg-emerald-50/50 shadow-xs ring-1 ring-emerald-500/20"
                                            : "border-slate-200 bg-white hover:border-slate-300"
                                    }`}
                                >
                                    <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 text-lg shadow-xs">
                                        <i className="fa-solid fa-user-shield"></i>
                                    </div>
                                    <div>
                                        <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                            <span>🔒 Zero-Knowledge Anonymous</span>
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                                GDPR Compliant
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-500 leading-relaxed mt-1">
                                            User names, user IDs, and emails are <strong>never written or joined</strong> to poll answers. The backend stores voter participation independently to prevent duplicate voting, guaranteeing that survey results can never be reverse-engineered or linked to individual respondents.
                                        </p>
                                    </div>
                                </div>

                                <div
                                    onClick={() => setResponseMode("identified")}
                                    className={`p-5 rounded-3xl border-2 transition-all cursor-pointer flex items-start gap-4 ${
                                        responseMode === "identified"
                                            ? "border-blue-500 bg-blue-50/50 shadow-xs ring-1 ring-blue-500/20"
                                            : "border-slate-200 bg-white hover:border-slate-300"
                                    }`}
                                >
                                    <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 text-lg shadow-xs">
                                        <i className="fa-solid fa-id-badge"></i>
                                    </div>
                                    <div>
                                        <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                            <span>👤 Identified Mode</span>
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                                                Account Linked
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-500 leading-relaxed mt-1">
                                            Submissions are linked to the user's account name, email, and department. Ideal for formal sign-offs, training certifications, equipment requests, and internal project assessments.
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Custom Anonymity Disclosure Message */}
                            <div className="pt-2">
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Custom Privacy Disclosure Message (Shown on respondent view)
                                </label>
                                <input
                                    type="text"
                                    value={anonymityNotice}
                                    onChange={(e) => setAnonymityNotice(e.target.value)}
                                    placeholder={
                                        responseMode === "anonymous"
                                            ? "Your responses are 100% confidential. No identifying information is stored."
                                            : "Your name, department and submission timestamp will be recorded."
                                    }
                                    className="w-full px-4 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-700"
                                />
                            </div>
                        </div>

                        {/* Participation & Response Limits */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                            <div>
                                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Participation &amp; Volume Limits
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Prevent ballot stuffing and limit submission volume
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                        Per-Employee Submissions
                                    </h4>
                                    <div className="space-y-2">
                                        <label className="flex items-center justify-between text-xs text-slate-700">
                                            <span>Submissions allowed per user:</span>
                                            <select
                                                value={maxResponsesPerUser}
                                                onChange={(e) => setMaxResponsesPerUser(Number(e.target.value))}
                                                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold"
                                            >
                                                <option value={1}>1 (Single submission only)</option>
                                                <option value={0}>Unlimited submissions</option>
                                            </select>
                                        </label>
                                    </div>
                                </div>

                                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                            Total Response Cap
                                        </h4>
                                        <input
                                            type="checkbox"
                                            checked={hasTotalCap}
                                            onChange={(e) => setHasTotalCap(e.target.checked)}
                                            className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-0"
                                        />
                                    </div>

                                    {hasTotalCap ? (
                                        <div className="flex items-center justify-between text-xs text-slate-700 pt-1">
                                            <span>Stop accepting responses after:</span>
                                            <div className="flex items-center gap-1.5">
                                                <input
                                                    type="number"
                                                    value={maxTotalResponses}
                                                    onChange={(e) => setMaxTotalResponses(e.target.value)}
                                                    min={1}
                                                    className="w-24 px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold text-center"
                                                />
                                                <span className="text-slate-400">responses</span>
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-400 italic">
                                            No total cap set. Will accept all responses until closed.
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Results Visibility & Data Retention */}
                        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
                            <div>
                                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                                    Results Visibility, Comments &amp; Retention Policy
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Configure who sees aggregate charts, allow feedback comments, and compliance data retention
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <label className="flex items-center justify-between text-xs text-slate-700">
                                        <span className="font-bold">Results Visibility:</span>
                                        <select
                                            value={resultsVisibility}
                                            onChange={(e) => setResultsVisibility(e.target.value)}
                                            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold"
                                        >
                                            <option value="respondents_after_vote">Respondents after voting</option>
                                            <option value="public_immediate">Public to all immediately</option>
                                            <option value="creator_only">Admins &amp; Creator only</option>
                                        </select>
                                    </label>

                                    <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-700">
                                        <span className="font-bold">Allow Respondent Discussion:</span>
                                        <input
                                            type="checkbox"
                                            checked={allowComments}
                                            onChange={(e) => setAllowComments(e.target.checked)}
                                            className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-0"
                                        />
                                    </div>
                                </div>

                                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <label className="flex items-center justify-between text-xs text-slate-700">
                                        <span className="font-bold">Data Retention Policy:</span>
                                        <select
                                            value={retentionPolicy}
                                            onChange={(e) => setRetentionPolicy(e.target.value)}
                                            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold"
                                        >
                                            <option value="forever">Indefinite (Keep forever)</option>
                                            <option value="30_days">Auto-purge responses after 30 days</option>
                                            <option value="90_days">Auto-purge responses after 90 days</option>
                                            <option value="180_days">Auto-purge responses after 180 days</option>
                                            <option value="365_days">Auto-purge responses after 1 year</option>
                                        </select>
                                    </label>

                                    <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-700">
                                        <span className="font-bold">Pin to Top of Hub:</span>
                                        <input
                                            type="checkbox"
                                            checked={isPinned}
                                            onChange={(e) => setIsPinned(e.target.checked)}
                                            className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-0"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Step 3 Footer */}
                        <div className="flex items-center justify-between pt-4">
                            <button
                                type="button"
                                onClick={() => setActiveTab("questions")}
                                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                <span>Back to Questions</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setActiveTab("preview")}
                                className="px-6 py-2.5 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-xs transition-colors flex items-center gap-2 cursor-pointer"
                            >
                                <span>Proceed to Preview Simulator</span>
                                <i className="fa-solid fa-eye text-[11px]"></i>
                            </button>
                        </div>
                    </div>
                )}

                {/* ─────────────────────────────────────────────────────────────
                    TAB 4: LIVE PREVIEW & TEST SIMULATOR
                ───────────────────────────────────────────────────────────── */}
                {activeTab === "preview" && (
                    <div className="space-y-6 animate-in fade-in duration-150">
                        {/* Interactive Banner */}
                        <div className="p-4 rounded-3xl bg-teal-50 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-teal-800">
                            <div className="flex items-center gap-2.5">
                                <i className="fa-solid fa-wand-magic-sparkles text-teal-600 text-base"></i>
                                <span>
                                    <strong>Live Interactive Simulator:</strong> Test your form branching logic and test how respondents will see and interact with this form. Answers here are for testing only.
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPreviewAnswers({})}
                                className="px-3 py-1.5 rounded-xl bg-white text-teal-800 border border-teal-200 hover:bg-teal-100/50 font-bold cursor-pointer shrink-0"
                            >
                                Reset Test Answers
                            </button>
                        </div>

                        {/* Simulated Respondent View Container */}
                        <div className="max-w-3xl mx-auto p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-md space-y-6">
                            {/* Header */}
                            <div className="border-b border-slate-100 pb-5 space-y-3">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                                        {type}
                                    </span>
                                    {responseMode === "anonymous" ? (
                                        <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                            <i className="fa-solid fa-user-shield text-[9px]"></i>
                                            Anonymous Response
                                        </span>
                                    ) : (
                                        <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                                            <i className="fa-solid fa-id-badge text-[9px]"></i>
                                            Identified Response
                                        </span>
                                    )}
                                </div>

                                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug">
                                    {title || "Untitled Poll / Survey"}
                                </h1>

                                {description && (
                                    <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                                        {description}
                                    </p>
                                )}

                                {/* Privacy Disclosure Banner */}
                                <div className={`p-3.5 rounded-2xl border text-xs flex items-center gap-3 ${
                                    responseMode === "anonymous"
                                        ? "bg-emerald-50/70 border-emerald-200 text-emerald-800"
                                        : "bg-blue-50/70 border-blue-200 text-blue-800"
                                }`}>
                                    <i className={`fa-solid ${responseMode === "anonymous" ? "fa-shield-halved text-emerald-600" : "fa-user-check text-blue-600"} text-base`}></i>
                                    <span>
                                        {anonymityNotice || (responseMode === "anonymous"
                                            ? "Your responses are strictly anonymous. Names and emails will not be accessible to survey organizers."
                                            : "Your name, department, and submission timestamp will be recorded with this response.")}
                                    </span>
                                </div>
                            </div>

                            {/* Questions in Simulator */}
                            <div className="space-y-6">
                                {questions.map((q, qIdx) => {
                                    const isVisible = isQuestionVisibleInPreview(q, questions, previewAnswers);
                                    if (!isVisible) return null;

                                    return (
                                        <div
                                            key={q.id || qIdx}
                                            className="p-5 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-3 transition-all"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                                        <span>{qIdx + 1}. {q.question_text || "Untitled Question"}</span>
                                                        {q.is_required && <span className="text-red-500 font-bold">*</span>}
                                                    </h3>
                                                    {q.description && (
                                                        <p className="text-xs text-slate-500 mt-0.5">{q.description}</p>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Single Choice (Radio) */}
                                            {q.question_type === "single_choice" && (
                                                <div className="space-y-2 pt-1">
                                                    {(q.options || []).map((opt, optIdx) => (
                                                        <label
                                                            key={optIdx}
                                                            className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                                                                previewAnswers[q.id] === opt
                                                                    ? "bg-teal-50 border-teal-400 text-teal-900 font-bold"
                                                                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                                            }`}
                                                        >
                                                            <input
                                                                type="radio"
                                                                name={`preview-${q.id}`}
                                                                value={opt}
                                                                checked={previewAnswers[q.id] === opt}
                                                                onChange={() => setPreviewAnswers(prev => ({ ...prev, [q.id]: opt }))}
                                                                className="w-4 h-4 text-teal-600 focus:ring-0"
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
                                                        const currentArr = Array.isArray(previewAnswers[q.id]) ? previewAnswers[q.id] : [];
                                                        const isChecked = currentArr.includes(opt);
                                                        return (
                                                            <label
                                                                key={optIdx}
                                                                className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                                                                    isChecked
                                                                        ? "bg-teal-50 border-teal-400 text-teal-900 font-bold"
                                                                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                                                }`}
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isChecked}
                                                                    onChange={(e) => {
                                                                        const nextArr = e.target.checked
                                                                            ? [...currentArr, opt]
                                                                            : currentArr.filter(x => x !== opt);
                                                                        setPreviewAnswers(prev => ({ ...prev, [q.id]: nextArr }));
                                                                    }}
                                                                    className="w-4 h-4 text-teal-600 rounded focus:ring-0"
                                                                />
                                                                <span className="text-xs">{opt}</span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Star Rating */}
                                            {q.question_type === "rating" && (
                                                <div className="flex items-center gap-2 pt-1 flex-wrap">
                                                    {Array.from({ length: q.rating_scale || 5 }, (_, i) => i + 1).map(star => (
                                                        <button
                                                            key={star}
                                                            type="button"
                                                            onClick={() => setPreviewAnswers(prev => ({ ...prev, [q.id]: star }))}
                                                            className={`w-9 h-9 rounded-xl border text-sm transition-all cursor-pointer flex items-center justify-center ${
                                                                (previewAnswers[q.id] || 0) >= star
                                                                    ? "bg-amber-400 text-white border-amber-500 shadow-xs"
                                                                    : "bg-white text-slate-400 border-slate-200 hover:text-amber-400"
                                                            }`}
                                                        >
                                                            <i className="fa-solid fa-star"></i>
                                                        </button>
                                                    ))}
                                                    {previewAnswers[q.id] && (
                                                        <span className="text-xs font-bold text-amber-700 ml-2">
                                                            {previewAnswers[q.id]} / {q.rating_scale || 5} Stars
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
                                                                onClick={() => setPreviewAnswers(prev => ({ ...prev, [q.id]: score }))}
                                                                className={`p-2.5 rounded-xl border text-xs transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                                                                    previewAnswers[q.id] === score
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

                                            {/* Short Text */}
                                            {q.question_type === "short_text" && (
                                                <input
                                                    type="text"
                                                    value={previewAnswers[q.id] || ""}
                                                    onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                                    placeholder="Type short response..."
                                                    className="w-full px-4 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-800"
                                                />
                                            )}

                                            {/* Long Text */}
                                            {q.question_type === "long_text" && (
                                                <textarea
                                                    value={previewAnswers[q.id] || ""}
                                                    onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                                    rows={3}
                                                    placeholder="Write detailed remarks or comments..."
                                                    className="w-full p-3.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-sans text-slate-800"
                                                />
                                            )}

                                            {/* Dropdown Select */}
                                            {q.question_type === "dropdown" && (
                                                <select
                                                    value={previewAnswers[q.id] || ""}
                                                    onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                                    className="w-full px-4 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-medium"
                                                >
                                                    <option value="">Select option...</option>
                                                    {(q.options || []).map((opt, optIdx) => (
                                                        <option key={optIdx} value={opt}>{opt}</option>
                                                    ))}
                                                </select>
                                            )}

                                            {/* Yes / No */}
                                            {q.question_type === "yes_no" && (
                                                <div className="grid grid-cols-2 gap-3 pt-1">
                                                    {["Yes", "No"].map(opt => (
                                                        <button
                                                            key={opt}
                                                            type="button"
                                                            onClick={() => setPreviewAnswers(prev => ({ ...prev, [q.id]: opt }))}
                                                            className={`p-3 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                                                                previewAnswers[q.id] === opt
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

                                            {/* Number */}
                                            {q.question_type === "number" && (
                                                <input
                                                    type="number"
                                                    value={previewAnswers[q.id] || ""}
                                                    onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                                    placeholder="Enter numeric response..."
                                                    className="w-full px-4 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-800"
                                                />
                                            )}

                                            {/* Date */}
                                            {q.question_type === "date" && (
                                                <input
                                                    type="date"
                                                    value={previewAnswers[q.id] || ""}
                                                    onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                                    className="w-full px-4 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 text-slate-800"
                                                />
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Simulated Submit Button */}
                            <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                                <span className="text-xs text-slate-400">
                                    Simulated respondent view — test answering above
                                </span>
                                <button
                                    type="button"
                                    onClick={() => toast.success("This is a live simulator preview! Form logic validated.")}
                                    className="px-5 py-2.5 rounded-xl text-xs font-bold bg-teal-600 text-white shadow-xs cursor-pointer hover:bg-teal-700 transition-colors"
                                >
                                    Submit Feedback (Test)
                                </button>
                            </div>
                        </div>

                        {/* Step 4 Footer */}
                        <div className="flex items-center justify-between pt-4">
                            <button
                                type="button"
                                onClick={() => setActiveTab("privacy")}
                                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                                <i className="fa-solid fa-arrow-left text-[11px]"></i>
                                <span>Back to Privacy</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleSubmit("published")}
                                disabled={submitting}
                                className="px-6 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white shadow-md shadow-teal-500/20 transition-all cursor-pointer flex items-center gap-2"
                            >
                                <i className="fa-solid fa-paper-plane text-xs"></i>
                                <span>{submitting ? "Publishing..." : isEdit ? "Save Changes" : "Publish Live Now"}</span>
                            </button>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}
