import React, { useState, useEffect, useMemo } from "react";
import toast from "react-hot-toast";
import { createPoll, updatePoll, getAudienceTargets } from "../../api/pollApi";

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

export default function FormBuilderModal({
    isOpen,
    onClose,
    onSaved,
    pollToEdit = null
}) {
    const isEdit = Boolean(pollToEdit);
    const [activeTab, setActiveTab] = useState("setup"); // setup | questions | privacy | preview
    const [submitting, setSubmitting] = useState(false);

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
    const [loadingTargets, setLoadingTargets] = useState(false);

    // Simulator / Preview answers state
    const [previewAnswers, setPreviewAnswers] = useState({});

    useEffect(() => {
        if (!isOpen) return;
        setLoadingTargets(true);
        getAudienceTargets()
            .then(res => {
                if (res.data?.success && res.data.targets) {
                    setAudienceTargets(res.data.targets);
                }
            })
            .catch(() => {})
            .finally(() => setLoadingTargets(false));
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;

        if (pollToEdit) {
            setType(pollToEdit.type || "poll");
            setTitle(pollToEdit.title || "");
            setDescription(pollToEdit.description || "");
            setCategory(pollToEdit.category || "general");
            setTargetType(pollToEdit.target_type || "company");
            setTargetIds(pollToEdit.target_ids || []);
            setResponseMode(pollToEdit.response_mode || "identified");
            setAnonymityNotice(pollToEdit.anonymity_notice || "");
            setIsResponseLimitEnabled(Boolean(pollToEdit.is_response_limit_enabled));
            setMaxResponsesPerUser(pollToEdit.max_responses_per_user || 1);
            setHasTotalCap(Boolean(pollToEdit.max_total_responses));
            setMaxTotalResponses(pollToEdit.max_total_responses || 100);
            setResultsVisibility(pollToEdit.results_visibility || "respondents_after_vote");
            setAllowComments(Boolean(pollToEdit.allow_comments));
            setIsPinned(Boolean(pollToEdit.is_pinned));
            setRemindersEnabled(pollToEdit.reminders_enabled !== false);
            setReminderFrequencyDays(pollToEdit.reminder_frequency_days || 3);
            setRetentionPolicy(pollToEdit.retention_policy || "forever");

            if (pollToEdit.end_at) {
                setHasExpiry(true);
                setEndAt(pollToEdit.end_at.replace("T", " ").slice(0, 16));
            } else {
                setHasExpiry(false);
                setEndAt("");
            }

            if (Array.isArray(pollToEdit.questions) && pollToEdit.questions.length > 0) {
                setQuestions(pollToEdit.questions.map((q, idx) => ({
                    ...q,
                    id: q.id || `q-${idx + 1}`,
                    options: Array.isArray(q.options) ? q.options : ["Option 1", "Option 2"]
                })));
            }
        } else {
            // Reset to clean defaults
            setType("poll");
            setTitle("");
            setDescription("");
            setCategory("general");
            setTargetType("company");
            setTargetIds([]);
            setStartAt("");
            setHasExpiry(false);
            setEndAt("");
            setResponseMode("identified");
            setAnonymityNotice("");
            setIsResponseLimitEnabled(false);
            setMaxResponsesPerUser(1);
            setHasTotalCap(false);
            setMaxTotalResponses(100);
            setResultsVisibility("respondents_after_vote");
            setAllowComments(false);
            setIsPinned(false);
            setRemindersEnabled(true);
            setReminderFrequencyDays(3);
            setRetentionPolicy("forever");
            setQuestions([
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
        }
        setActiveTab("setup");
        setPreviewAnswers({});
    }, [isOpen, pollToEdit]);

    if (!isOpen) return null;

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

    // ─── Audience Target Toggle ──────────────────────────────────────────────
    const handleToggleTargetId = (id) => {
        setTargetIds(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    // ─── Validation & Submit ─────────────────────────────────────────────────
    const handleSubmit = async (publishStatus = "published") => {
        if (!title.trim()) {
            toast.error("Please provide a title for this item");
            setActiveTab("setup");
            return;
        }

        if (targetType !== "company" && targetIds.length === 0) {
            toast.error(`Please select targeted ${targetType === "department" ? "departments" : targetType === "team" ? "teams" : "users"}`);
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
                res = await updatePoll(pollToEdit.id, payload);
                toast.success("Poll updated successfully!");
            } else {
                res = await createPoll(payload);
                toast.success(`${type.toUpperCase()} published successfully!`);
            }

            if (res.data?.success) {
                onSaved(res.data.poll);
                onClose();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || "Failed to save");
        } finally {
            setSubmitting(false);
        }
    };

    // ─── Conditional Logic Evaluation for Preview ────────────────────────────
    const isQuestionVisibleInPreview = (q, allQuestions, answers) => {
        if (!q.conditional_logic) return true;
        const { depends_on_question_id, operator, value } = q.conditional_logic;
        if (!depends_on_question_id) return true;

        const parentAnswer = answers[depends_on_question_id];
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

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-teal-500 to-emerald-600 text-white flex items-center justify-center text-lg shadow-sm shadow-teal-500/20">
                            <i className={type === "poll" ? "fa-solid fa-square-poll-vertical" : type === "survey" ? "fa-solid fa-clipboard-question" : "fa-solid fa-list-check"}></i>
                        </div>
                        <div>
                            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                                <span>{isEdit ? "Edit" : "Create"} {type === "poll" ? "Quick Poll" : type === "survey" ? "Feedback Survey" : "Custom Form"}</span>
                                <span className="text-[11px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                                    {type}
                                </span>
                            </h2>
                            <p className="text-xs text-slate-500">
                                Design questions, configure branching logic, audience targeting, and anonymity rules
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Tab Switcher */}
                        <div className="flex bg-slate-200/70 p-1 rounded-xl text-xs font-semibold">
                            <button
                                type="button"
                                onClick={() => setActiveTab("setup")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                                    activeTab === "setup" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                Setup
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("questions")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                                    activeTab === "questions" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                <span>Questions</span>
                                <span className="w-4 h-4 rounded-full bg-teal-500 text-white text-[10px] flex items-center justify-center font-bold">
                                    {questions.length}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("privacy")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                                    activeTab === "privacy" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                Privacy &amp; Limits
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("preview")}
                                className={`px-3 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                                    activeTab === "preview" ? "bg-teal-600 text-white shadow-xs" : "text-teal-700 hover:text-teal-900"
                                }`}
                            >
                                <i className="fa-solid fa-eye text-[11px]"></i>
                                <span>Preview</span>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                        >
                            <i className="fa-solid fa-xmark text-sm"></i>
                        </button>
                    </div>
                </div>

                {/* Body Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {/* ═════════════════ TAB 1: SETUP & AUDIENCE ═════════════════ */}
                    {activeTab === "setup" && (
                        <div className="space-y-5 animate-in fade-in duration-150">
                            {/* Type selector */}
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                                    Format Type
                                </label>
                                <div className="grid grid-cols-3 gap-3">
                                    {[
                                        { id: "poll", title: "Quick Poll", desc: "1-2 questions for rapid votes and instant engagement", icon: "fa-solid fa-square-poll-vertical" },
                                        { id: "survey", title: "Survey", desc: "In-depth feedback with star ratings, Likert scales and text", icon: "fa-solid fa-clipboard-question" },
                                        { id: "form", title: "Structured Form", desc: "Data collection with validations, dates, and numbers", icon: "fa-solid fa-list-check" }
                                    ].map(item => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => setType(item.id)}
                                            className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                                                type === item.id
                                                    ? "border-teal-500 bg-teal-50/50 shadow-xs"
                                                    : "border-slate-200 hover:border-slate-300 bg-white"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 mb-1">
                                                <i className={`${item.icon} text-teal-600`}></i>
                                                <span className="text-xs font-bold text-slate-900">{item.title}</span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 leading-snug">{item.desc}</p>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Title & Category */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Title <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder="e.g. Q4 Workplace Satisfaction & Hybrid Schedule Survey"
                                        className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-medium text-slate-800"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Category
                                    </label>
                                    <select
                                        value={category}
                                        onChange={(e) => setCategory(e.target.value)}
                                        className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                                    >
                                        {CATEGORIES.map(c => (
                                            <option key={c.id} value={c.id}>{c.label}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {/* Description */}
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                    Description &amp; Context
                                </label>
                                <textarea
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    rows={3}
                                    placeholder="Explain the purpose of this poll/survey, how results will be used, and any guidelines..."
                                    className="w-full p-3 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 leading-relaxed font-sans"
                                />
                            </div>

                            {/* Audience Targeting */}
                            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Target Audience
                                    </label>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        {[
                                            { id: "company", label: "Entire Company", icon: "fa-solid fa-building" },
                                            { id: "department", label: "Departments", icon: "fa-solid fa-sitemap" },
                                            { id: "team", label: "Teams / Roles", icon: "fa-solid fa-users" },
                                            { id: "users", label: "Selected Users", icon: "fa-solid fa-user-check" }
                                        ].map(target => (
                                            <button
                                                key={target.id}
                                                type="button"
                                                onClick={() => {
                                                    setTargetType(target.id);
                                                    setTargetIds([]);
                                                }}
                                                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                                                    targetType === target.id
                                                        ? "border-teal-500 bg-white shadow-xs text-teal-800 font-bold"
                                                        : "border-slate-200 bg-white/60 text-slate-600 hover:bg-white"
                                                }`}
                                            >
                                                <i className={`${target.icon} text-sm ${targetType === target.id ? "text-teal-600" : "text-slate-400"}`}></i>
                                                <span className="text-xs">{target.label}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Target multi-select items */}
                                {targetType !== "company" && (
                                    <div className="pt-2">
                                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                                            Select {targetType === "department" ? "Departments" : targetType === "team" ? "Teams" : "Employees"}:
                                        </div>
                                        <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-2 bg-white rounded-xl border border-slate-200">
                                            {targetType === "department" && audienceTargets.departments.map(dept => (
                                                <button
                                                    key={dept.id}
                                                    type="button"
                                                    onClick={() => handleToggleTargetId(dept.id)}
                                                    className={`px-3 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                                                        targetIds.includes(dept.id)
                                                            ? "bg-teal-50 border-teal-300 text-teal-800 font-semibold"
                                                            : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                                                    }`}
                                                >
                                                    <i className={`fa-solid ${targetIds.includes(dept.id) ? "fa-check text-teal-600" : "fa-plus text-slate-400"} text-[10px]`}></i>
                                                    <span>{dept.name}</span>
                                                    <span className="text-[10px] text-slate-400">({dept.user_count})</span>
                                                </button>
                                            ))}

                                            {targetType === "team" && audienceTargets.teams.map(team => (
                                                <button
                                                    key={team.id}
                                                    type="button"
                                                    onClick={() => handleToggleTargetId(team.id)}
                                                    className={`px-3 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                                                        targetIds.includes(team.id)
                                                            ? "bg-teal-50 border-teal-300 text-teal-800 font-semibold"
                                                            : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                                                    }`}
                                                >
                                                    <i className={`fa-solid ${targetIds.includes(team.id) ? "fa-check text-teal-600" : "fa-plus text-slate-400"} text-[10px]`}></i>
                                                    <span>{team.name}</span>
                                                    <span className="text-[10px] text-slate-400">({team.user_count})</span>
                                                </button>
                                            ))}

                                            {targetType === "users" && audienceTargets.users.map(u => (
                                                <button
                                                    key={u.id}
                                                    type="button"
                                                    onClick={() => handleToggleTargetId(u.id)}
                                                    className={`px-3 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                                                        targetIds.includes(u.id)
                                                            ? "bg-teal-50 border-teal-300 text-teal-800 font-semibold"
                                                            : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                                                    }`}
                                                >
                                                    <i className={`fa-solid ${targetIds.includes(u.id) ? "fa-check text-teal-600" : "fa-plus text-slate-400"} text-[10px]`}></i>
                                                    <span>{u.name}</span>
                                                    <span className="text-[10px] text-slate-400">({u.designation || u.role})</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Schedule & Expiry */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2">
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                            <i className="fa-solid fa-hourglass-start text-teal-600"></i>
                                            Start Date &amp; Time
                                        </span>
                                    </label>
                                    <input
                                        type="datetime-local"
                                        value={startAt}
                                        onChange={(e) => setStartAt(e.target.value)}
                                        className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
                                    />
                                    <span className="text-[10px] text-slate-400 block">Leave blank to open immediately upon publish</span>
                                </div>

                                <div className="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2">
                                    <label className="flex items-center justify-between cursor-pointer">
                                        <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                            <i className="fa-solid fa-hourglass-end text-rose-500"></i>
                                            Set Response Deadline
                                        </span>
                                        <input
                                            type="checkbox"
                                            checked={hasExpiry}
                                            onChange={(e) => setHasExpiry(e.target.checked)}
                                            className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-0"
                                        />
                                    </label>
                                    {hasExpiry && (
                                        <input
                                            type="datetime-local"
                                            value={endAt}
                                            onChange={(e) => setEndAt(e.target.value)}
                                            required={hasExpiry}
                                            className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
                                        />
                                    )}
                                    <span className="text-[10px] text-slate-400 block">Submissions are automatically closed after this deadline</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═════════════════ TAB 2: QUESTIONS & LOGIC ═════════════════ */}
                    {activeTab === "questions" && (
                        <div className="space-y-5 animate-in fade-in duration-150">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Form Questions ({questions.length})</h3>
                                    <p className="text-xs text-slate-500">Configure inputs, choices, validations, and conditional branching logic</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleAddQuestion}
                                    className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                    <i className="fa-solid fa-plus text-[10px]"></i>
                                    <span>Add Question</span>
                                </button>
                            </div>

                            <div className="space-y-4">
                                {questions.map((q, qIdx) => (
                                    <div
                                        key={q.id || qIdx}
                                        className="p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition-all shadow-xs space-y-4 relative group"
                                    >
                                        {/* Question Header & Order */}
                                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                            <div className="flex items-center gap-2">
                                                <span className="w-6 h-6 rounded-lg bg-teal-100 text-teal-800 text-xs font-bold flex items-center justify-center">
                                                    {qIdx + 1}
                                                </span>
                                                <select
                                                    value={q.question_type}
                                                    onChange={(e) => handleUpdateQuestion(qIdx, { question_type: e.target.value })}
                                                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-100 border border-slate-200 text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500"
                                                >
                                                    {QUESTION_TYPES.map(t => (
                                                        <option key={t.id} value={t.id}>{t.label}</option>
                                                    ))}
                                                </select>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                {/* Required Toggle */}
                                                <label className="flex items-center gap-1.5 text-xs text-slate-600 font-medium cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={q.is_required}
                                                        onChange={(e) => handleUpdateQuestion(qIdx, { is_required: e.target.checked })}
                                                        className="w-3.5 h-3.5 text-teal-600 rounded border-slate-300 focus:ring-0"
                                                    />
                                                    <span>Required</span>
                                                </label>

                                                {/* Reorder Buttons */}
                                                <button
                                                    type="button"
                                                    disabled={qIdx === 0}
                                                    onClick={() => handleMoveQuestion(qIdx, -1)}
                                                    className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer flex items-center justify-center"
                                                    title="Move Up"
                                                >
                                                    <i className="fa-solid fa-chevron-up text-xs"></i>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={qIdx === questions.length - 1}
                                                    onClick={() => handleMoveQuestion(qIdx, 1)}
                                                    className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer flex items-center justify-center"
                                                    title="Move Down"
                                                >
                                                    <i className="fa-solid fa-chevron-down text-xs"></i>
                                                </button>

                                                {/* Remove Button */}
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveQuestion(qIdx)}
                                                    className="w-6 h-6 rounded-md text-slate-400 hover:text-red-500 hover:bg-red-50 cursor-pointer flex items-center justify-center"
                                                    title="Delete Question"
                                                >
                                                    <i className="fa-solid fa-trash-can text-xs"></i>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Question Text */}
                                        <div className="space-y-2">
                                            <input
                                                type="text"
                                                value={q.question_text}
                                                onChange={(e) => handleUpdateQuestion(qIdx, { question_text: e.target.value })}
                                                placeholder={`e.g. ${q.question_type === "rating" ? "How satisfied are you with our project onboarding?" : "Please select your primary office location:"}`}
                                                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 font-medium text-slate-900"
                                            />
                                            <input
                                                type="text"
                                                value={q.description || ""}
                                                onChange={(e) => handleUpdateQuestion(qIdx, { description: e.target.value })}
                                                placeholder="Optional hint or instruction text below question..."
                                                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none text-slate-600"
                                            />
                                        </div>

                                        {/* Options Editor (For choices, dropdown, yes/no) */}
                                        {["single_choice", "multiple_choice", "dropdown"].includes(q.question_type) && (
                                            <div className="pt-1 space-y-2 pl-2">
                                                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                                    Choices / Options:
                                                </div>
                                                <div className="space-y-1.5">
                                                    {(q.options || []).map((opt, optIdx) => (
                                                        <div key={optIdx} className="flex items-center gap-2">
                                                            <i className={q.question_type === "single_choice" ? "fa-regular fa-circle text-slate-400 text-xs" : "fa-regular fa-square text-slate-400 text-xs"}></i>
                                                            <input
                                                                type="text"
                                                                value={opt}
                                                                onChange={(e) => handleUpdateOption(qIdx, optIdx, e.target.value)}
                                                                placeholder={`Choice ${optIdx + 1}`}
                                                                className="flex-1 px-3 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRemoveOption(qIdx, optIdx)}
                                                                className="text-slate-400 hover:text-red-500 p-1 cursor-pointer"
                                                                title="Delete Option"
                                                            >
                                                                <i className="fa-solid fa-xmark text-xs"></i>
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddOption(qIdx)}
                                                    className="text-xs font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1 pt-1 cursor-pointer"
                                                >
                                                    <i className="fa-solid fa-plus text-[10px]"></i>
                                                    <span>Add Another Option</span>
                                                </button>
                                            </div>
                                        )}

                                        {/* Rating Scale configuration */}
                                        {q.question_type === "rating" && (
                                            <div className="flex items-center gap-3 pt-1 pl-2">
                                                <span className="text-xs text-slate-600 font-medium">Scale Maximum:</span>
                                                <div className="flex items-center gap-1.5">
                                                    {[5, 10].map(scale => (
                                                        <button
                                                            key={scale}
                                                            type="button"
                                                            onClick={() => handleUpdateQuestion(qIdx, { rating_scale: scale })}
                                                            className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                                                                (q.rating_scale || 5) === scale
                                                                    ? "bg-amber-500 text-white border-amber-600"
                                                                    : "bg-slate-100 text-slate-700 border-slate-200"
                                                            }`}
                                                        >
                                                            {scale} Stars
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* Conditional Logic Branching Accordion */}
                                        <div className="pt-2 border-t border-slate-100">
                                            <div className="flex items-center justify-between text-xs">
                                                <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                                                    <i className="fa-solid fa-code-branch text-purple-600"></i>
                                                    Conditional Branching Logic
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
                                                    className="text-[11px] font-semibold text-purple-600 hover:underline cursor-pointer"
                                                >
                                                    {q.conditional_logic ? "Remove Logic" : "+ Add Show/Hide Rule"}
                                                </button>
                                            </div>

                                            {q.conditional_logic && (
                                                <div className="mt-2.5 p-3 rounded-xl bg-purple-50/60 border border-purple-200/80 text-xs flex flex-wrap items-center gap-2">
                                                    <span>Show this question ONLY IF</span>
                                                    <select
                                                        value={q.conditional_logic.depends_on_question_id || ""}
                                                        onChange={(e) => {
                                                            const nextLogic = { ...q.conditional_logic, depends_on_question_id: e.target.value };
                                                            handleUpdateQuestion(qIdx, { conditional_logic: nextLogic });
                                                        }}
                                                        className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 font-semibold"
                                                    >
                                                        <option value="">Select Question...</option>
                                                        {questions.slice(0, qIdx).map((parentQ, pIdx) => (
                                                            <option key={parentQ.id} value={parentQ.id}>
                                                                Question {pIdx + 1}: {parentQ.question_text.slice(0, 30)}...
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <select
                                                        value={q.conditional_logic.operator || "equals"}
                                                        onChange={(e) => {
                                                            const nextLogic = { ...q.conditional_logic, operator: e.target.value };
                                                            handleUpdateQuestion(qIdx, { conditional_logic: nextLogic });
                                                        }}
                                                        className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 font-semibold"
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
                                                        placeholder="Target Value / Option"
                                                        className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 font-medium"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* ═════════════════ TAB 3: PRIVACY & LIMITS ═════════════════ */}
                    {activeTab === "privacy" && (
                        <div className="space-y-6 animate-in fade-in duration-150">
                            {/* Response Mode (Anonymous vs Identified) */}
                            <div className="space-y-3">
                                <div>
                                    <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                                        Response Anonymity Mode <span className="text-red-500">*</span>
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        Choose whether respondent identities are visible or cryptographically separated
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div
                                        onClick={() => setResponseMode("anonymous")}
                                        className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                                            responseMode === "anonymous"
                                                ? "border-emerald-500 bg-emerald-50/50 shadow-xs ring-1 ring-emerald-500/20"
                                                : "border-slate-200 bg-white hover:border-slate-300"
                                        }`}
                                    >
                                        <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 text-base">
                                            <i className="fa-solid fa-user-shield"></i>
                                        </div>
                                        <div>
                                            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                                <span>🔒 Anonymous Mode</span>
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                                    Zero-Knowledge
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-500 leading-relaxed mt-1">
                                                Names and emails are never linked or stored with answers. Administrators cannot trace answers back to individuals.
                                            </p>
                                        </div>
                                    </div>

                                    <div
                                        onClick={() => setResponseMode("identified")}
                                        className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                                            responseMode === "identified"
                                                ? "border-blue-500 bg-blue-50/50 shadow-xs ring-1 ring-blue-500/20"
                                                : "border-slate-200 bg-white hover:border-slate-300"
                                        }`}
                                    >
                                        <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 text-base">
                                            <i className="fa-solid fa-id-badge"></i>
                                        </div>
                                        <div>
                                            <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                                <span>👤 Identified Mode</span>
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                                                    Account Linked
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-500 leading-relaxed mt-1">
                                                Submissions are linked to the user's account name and department for formal tracking and audit compliance.
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* Custom anonymity disclosure message */}
                                <div className="pt-2">
                                    <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                                        Custom Anonymity Disclosure Message (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={anonymityNotice}
                                        onChange={(e) => setAnonymityNotice(e.target.value)}
                                        placeholder={
                                            responseMode === "anonymous"
                                                ? "Your responses are 100% confidential. No identifying information is stored."
                                                : "Your name and department will be attached to your response."
                                        }
                                        className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500"
                                    />
                                </div>
                            </div>

                            {/* Response Limits & Visibility */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-3 border-t border-slate-100">
                                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                        Participation Rules
                                    </h4>

                                    <div className="space-y-2">
                                        <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
                                            <span>Max Submissions Per Employee:</span>
                                            <select
                                                value={maxResponsesPerUser}
                                                onChange={(e) => setMaxResponsesPerUser(Number(e.target.value))}
                                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold"
                                            >
                                                <option value={1}>1 (Single submission only)</option>
                                                <option value={0}>Unlimited submissions</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer pt-2 border-t border-slate-200/60">
                                            <span>Cap Maximum Total Responses:</span>
                                            <input
                                                type="checkbox"
                                                checked={hasTotalCap}
                                                onChange={(e) => setHasTotalCap(e.target.checked)}
                                                className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-0"
                                            />
                                        </label>

                                        {hasTotalCap && (
                                            <div className="flex items-center justify-between text-xs text-slate-700 pl-2">
                                                <span>Stop accepting after:</span>
                                                <div className="flex items-center gap-1.5">
                                                    <input
                                                        type="number"
                                                        value={maxTotalResponses}
                                                        onChange={(e) => setMaxTotalResponses(e.target.value)}
                                                        min={1}
                                                        className="w-20 px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold text-center"
                                                    />
                                                    <span className="text-slate-400">responses</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                        Results &amp; Retention
                                    </h4>

                                    <div className="space-y-2">
                                        <label className="flex items-center justify-between text-xs text-slate-700">
                                            <span>Results Visibility:</span>
                                            <select
                                                value={resultsVisibility}
                                                onChange={(e) => setResultsVisibility(e.target.value)}
                                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold"
                                            >
                                                <option value="respondents_after_vote">Respondents after voting</option>
                                                <option value="public_immediate">Public to all immediately</option>
                                                <option value="creator_only">Admins &amp; Creator only</option>
                                            </select>
                                        </label>

                                        <label className="flex items-center justify-between text-xs text-slate-700 pt-2 border-t border-slate-200/60">
                                            <span>Data Retention Policy:</span>
                                            <select
                                                value={retentionPolicy}
                                                onChange={(e) => setRetentionPolicy(e.target.value)}
                                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold"
                                            >
                                                <option value="forever">Indefinite (Keep forever)</option>
                                                <option value="30_days">Auto-purge after 30 days</option>
                                                <option value="90_days">Auto-purge after 90 days</option>
                                                <option value="180_days">Auto-purge after 180 days</option>
                                                <option value="365_days">Auto-purge after 1 year</option>
                                            </select>
                                        </label>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═════════════════ TAB 4: PREVIEW & PUBLISH ═════════════════ */}
                    {activeTab === "preview" && (
                        <div className="space-y-6 animate-in fade-in duration-150">
                            <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-between gap-3 text-xs text-teal-800">
                                <div className="flex items-center gap-2">
                                    <i className="fa-solid fa-circle-info text-teal-600 text-sm"></i>
                                    <span>
                                        <strong>Live Interactive Simulator:</strong> Test your form branching logic and respondent experience. Answers here are not saved.
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setPreviewAnswers({})}
                                    className="px-2.5 py-1 rounded-lg bg-white text-teal-800 border border-teal-200 hover:bg-teal-100/50 font-semibold cursor-pointer"
                                >
                                    Reset Preview
                                </button>
                            </div>

                            {/* Simulated Respondent View */}
                            <div className="p-6 rounded-3xl bg-white border border-slate-200 shadow-md space-y-6">
                                {/* Header Preview */}
                                <div className="border-b border-slate-100 pb-4 space-y-2">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                                            {type}
                                        </span>
                                        {responseMode === "anonymous" ? (
                                            <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                                <i className="fa-solid fa-lock text-[9px]"></i>
                                                Anonymous Response
                                            </span>
                                        ) : (
                                            <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                                                <i className="fa-solid fa-id-badge text-[9px]"></i>
                                                Identified Response
                                            </span>
                                        )}
                                    </div>

                                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug">
                                        {title || "Untitled Poll / Survey"}
                                    </h1>

                                    {description && (
                                        <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                                            {description}
                                        </p>
                                    )}

                                    {/* Privacy Banner Callout */}
                                    <div className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 ${
                                        responseMode === "anonymous"
                                            ? "bg-emerald-50/70 border-emerald-200 text-emerald-800"
                                            : "bg-blue-50/70 border-blue-200 text-blue-800"
                                    }`}>
                                        <i className={`fa-solid ${responseMode === "anonymous" ? "fa-shield-halved text-emerald-600" : "fa-user-check text-blue-600"} text-sm`}></i>
                                        <span>
                                            {anonymityNotice || (responseMode === "anonymous"
                                                ? "Your responses are strictly anonymous. Names and emails will not be accessible to survey organizers."
                                                : "Your name and department will be recorded along with your submission.")}
                                        </span>
                                    </div>
                                </div>

                                {/* Questions List */}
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
                                                                        ? "bg-teal-50 border-teal-400 text-teal-900 font-semibold"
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
                                                                            ? "bg-teal-50 border-teal-400 text-teal-900 font-semibold"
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
                                                    <div className="flex items-center gap-2 pt-1">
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
                                                        placeholder="Type your response..."
                                                        className="w-full px-3.5 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500"
                                                    />
                                                )}

                                                {/* Long Text */}
                                                {q.question_type === "long_text" && (
                                                    <textarea
                                                        value={previewAnswers[q.id] || ""}
                                                        onChange={(e) => setPreviewAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                                        rows={3}
                                                        placeholder="Write detailed remarks or comments..."
                                                        className="w-full p-3 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-teal-500 font-sans"
                                                    />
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
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer Controls */}
                <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/80">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 transition-colors cursor-pointer"
                    >
                        Cancel
                    </button>

                    <div className="flex items-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => handleSubmit("draft")}
                            disabled={submitting}
                            className="px-4 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
                        >
                            Save as Draft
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
            </div>
        </div>
    );
}
