import React, { useState, useEffect, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import {
    getTeamAttendanceBoard,
    getAttendanceAdjustments,
    reviewAttendanceAdjustment,
    getLeaveRequests,
    reviewLeaveRequest,
    getWorkSchedules,
    createWorkSchedule,
    updateWorkSchedule,
    deleteWorkSchedule,
    getScheduleAssignments,
    assignUserSchedule,
    removeScheduleAssignment,
    getHolidays,
    createHoliday,
    deleteHoliday,
    getAttendancePolicy,
    updateAttendancePolicy,
    getAnomalyReport,
    exportAnomalyReportCsv
} from "../../api/attendanceApi";

const WEEKDAY_OPTIONS = [
    { id: 1, short: "Mon" },
    { id: 2, short: "Tue" },
    { id: 3, short: "Wed" },
    { id: 4, short: "Thu" },
    { id: 5, short: "Fri" },
    { id: 6, short: "Sat" },
    { id: 7, short: "Sun" }
];

const LOCATION_OPTIONS = [
    { id: "OFFICE", label: "Primary Office" },
    { id: "REMOTE", label: "Remote / WFH" },
    { id: "CLIENT_SITE", label: "Client Site" }
];

const INITIAL_SHIFT_FORM = {
    id: null,
    name: "",
    schedule_type: "FIXED",
    start_time: "09:00",
    end_time: "18:00",
    break_duration_minutes: 60,
    grace_period_minutes: 15,
    half_day_threshold_minutes: 240,
    full_day_threshold_minutes: 480,
    work_days: [1, 2, 3, 4, 5],
    is_default: false
};

export default function AttendanceAdminPanel({ currentUser, departments, preventSelfApproval }) {
    const [subTab, setSubTab] = useState("board"); // board | approvals | schedules | policy | anomalies

    // Team Board
    const [teamBoard, setTeamBoard] = useState([]);
    const [loadingBoard, setLoadingBoard] = useState(false);
    const [teamSearch, setTeamSearch] = useState("");
    const [selectedDept, setSelectedDept] = useState("");

    // Approvals Queue (Corrections & Leaves)
    const [approvalMode, setApprovalMode] = useState("adjustments"); // adjustments | leaves
    const [queueStatus, setQueueStatus] = useState("PENDING");
    const [adjustmentsQueue, setAdjustmentsQueue] = useState([]);
    const [leavesQueue, setLeavesQueue] = useState([]);
    const [loadingQueue, setLoadingQueue] = useState(false);
    const [reviewTarget, setReviewTarget] = useState(null); // { type: 'adjustment' | 'leave', item }
    const [reviewerComment, setReviewerComment] = useState("");
    const [submittingReview, setSubmittingReview] = useState(false);

    // Schedules & Shift Assignments
    const [schedules, setSchedules] = useState([]);
    const [assignments, setAssignments] = useState([]);
    const [loadingSchedules, setLoadingSchedules] = useState(false);
    const [shiftModalOpen, setShiftModalOpen] = useState(false);
    const [shiftForm, setShiftForm] = useState(INITIAL_SHIFT_FORM);
    const [savingShift, setSavingShift] = useState(false);
    const [assignForm, setAssignForm] = useState({
        mode: "user", // user | department
        user_id: "",
        department_id: "",
        schedule_id: "",
        effective_from: new Date().toISOString().slice(0, 10)
    });
    const [savingAssign, setSavingAssign] = useState(false);

    // Holidays & Disclosed Policy
    const [holidays, setHolidays] = useState([]);
    const [holidayForm, setHolidayForm] = useState({
        holiday_date: "",
        name: "",
        holiday_type: "PUBLIC"
    });
    const [policyForm, setPolicyForm] = useState(null);
    const [savingPolicy, setSavingPolicy] = useState(false);

    // Anomaly Reports
    const [anomalyRange, setAnomalyRange] = useState(() => {
        const end = new Date().toISOString().slice(0, 10);
        const startDt = new Date();
        startDt.setDate(startDt.getDate() - 30);
        return { start_date: startDt.toISOString().slice(0, 10), end_date: end, department_id: "" };
    });
    const [anomalyData, setAnomalyData] = useState(null);
    const [loadingAnomalies, setLoadingAnomalies] = useState(false);

    const loadBoard = useCallback(async () => {
        try {
            setLoadingBoard(true);
            const res = await getTeamAttendanceBoard({ department_id: selectedDept || undefined });
            if (res.data?.success) setTeamBoard(res.data.board || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load team attendance board");
        } finally {
            setLoadingBoard(false);
        }
    }, [selectedDept]);

    const loadQueues = useCallback(async () => {
        try {
            setLoadingQueue(true);
            const statusParam = queueStatus === "ALL" ? undefined : queueStatus;
            const [adjRes, lvRes] = await Promise.all([
                getAttendanceAdjustments({ queue: "manager", status: statusParam }),
                getLeaveRequests({ queue: "manager", status: statusParam })
            ]);
            if (adjRes.data?.success) setAdjustmentsQueue(adjRes.data.adjustments || []);
            if (lvRes.data?.success) setLeavesQueue(lvRes.data.leaves || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load approval queues");
        } finally {
            setLoadingQueue(false);
        }
    }, [queueStatus]);

    const loadSchedulesAndAssigns = useCallback(async () => {
        try {
            setLoadingSchedules(true);
            const [schRes, asRes, boardRes] = await Promise.all([
                getWorkSchedules(),
                getScheduleAssignments(),
                getTeamAttendanceBoard()
            ]);
            if (schRes.data?.success) {
                const list = schRes.data.schedules || [];
                setSchedules(list);
                setAssignForm((prev) => ({
                    ...prev,
                    schedule_id: prev.schedule_id || (list[0]?.id ? String(list[0].id) : "")
                }));
            }
            if (asRes.data?.success) setAssignments(asRes.data.assignments || []);
            if (boardRes.data?.success) setTeamBoard(boardRes.data.board || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load shifts & assignments");
        } finally {
            setLoadingSchedules(false);
        }
    }, []);

    const loadPolicyAndHolidays = useCallback(async () => {
        try {
            const [polRes, holRes] = await Promise.all([getAttendancePolicy(), getHolidays()]);
            if (polRes.data?.success) setPolicyForm(polRes.data.policy);
            if (holRes.data?.success) setHolidays(holRes.data.holidays || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load policy & holidays");
        }
    }, []);

    const loadAnomalies = useCallback(async () => {
        try {
            setLoadingAnomalies(true);
            const res = await getAnomalyReport({
                start_date: anomalyRange.start_date,
                end_date: anomalyRange.end_date,
                department_id: anomalyRange.department_id || undefined
            });
            if (res.data?.success) setAnomalyData(res.data.report);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to generate anomaly report");
        } finally {
            setLoadingAnomalies(false);
        }
    }, [anomalyRange]);

    useEffect(() => {
        if (subTab === "board") loadBoard();
        if (subTab === "approvals") loadQueues();
        if (subTab === "schedules") loadSchedulesAndAssigns();
        if (subTab === "policy") loadPolicyAndHolidays();
        if (subTab === "anomalies") loadAnomalies();
    }, [subTab, loadBoard, loadQueues, loadSchedulesAndAssigns, loadPolicyAndHolidays, loadAnomalies]);

    const filteredTeam = useMemo(() => {
        const q = teamSearch.toLowerCase();
        return teamBoard.filter((m) =>
            (m.name && m.name.toLowerCase().includes(q)) ||
            (m.email && m.email.toLowerCase().includes(q)) ||
            (m.department_name && m.department_name.toLowerCase().includes(q))
        );
    }, [teamBoard, teamSearch]);

    const handleSubmitReview = async (status) => {
        if (!reviewTarget) return;
        try {
            setSubmittingReview(true);
            if (reviewTarget.type === "adjustment") {
                await reviewAttendanceAdjustment(reviewTarget.item.id, { status, reviewer_comment: reviewerComment.trim() || undefined });
            } else {
                await reviewLeaveRequest(reviewTarget.item.id, { status, reviewer_comment: reviewerComment.trim() || undefined });
            }
            toast.success(`Request ${status.toLowerCase()}`);
            setReviewTarget(null);
            setReviewerComment("");
            loadQueues();
        } catch (err) {
            toast.error(err.response?.data?.message || "Review failed");
        } finally {
            setSubmittingReview(false);
        }
    };

    const handleSaveShift = async (e) => {
        e.preventDefault();
        if (!shiftForm.name.trim()) {
            toast.error("Shift name is required");
            return;
        }
        try {
            setSavingShift(true);
            const payload = {
                ...shiftForm,
                start_time: shiftForm.start_time.length === 5 ? `${shiftForm.start_time}:00` : shiftForm.start_time,
                end_time: shiftForm.end_time.length === 5 ? `${shiftForm.end_time}:00` : shiftForm.end_time
            };
            if (shiftForm.id) {
                await updateWorkSchedule(shiftForm.id, payload);
                toast.success("Shift updated");
            } else {
                await createWorkSchedule(payload);
                toast.success("Shift created");
            }
            setShiftModalOpen(false);
            setShiftForm(INITIAL_SHIFT_FORM);
            loadSchedulesAndAssigns();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save shift");
        } finally {
            setSavingShift(false);
        }
    };

    const handleDeleteShift = async (id) => {
        try {
            await deleteWorkSchedule(id);
            toast.success("Shift archived");
            loadSchedulesAndAssigns();
        } catch (err) {
            toast.error(err.response?.data?.message || "Unable to archive shift");
        }
    };

    const handleAssignShift = async (e) => {
        e.preventDefault();
        try {
            setSavingAssign(true);
            const payload = {
                schedule_id: Number(assignForm.schedule_id),
                effective_from: assignForm.effective_from,
                ...(assignForm.mode === "user" ? { user_id: Number(assignForm.user_id) } : { department_id: Number(assignForm.department_id) })
            };
            const res = await assignUserSchedule(payload);
            toast.success(res.data?.message || "Shift assigned");
            loadSchedulesAndAssigns();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to assign shift");
        } finally {
            setSavingAssign(false);
        }
    };

    const handleSaveHoliday = async (e) => {
        e.preventDefault();
        try {
            await createHoliday(holidayForm);
            toast.success("Holiday added");
            setHolidayForm({ holiday_date: "", name: "", holiday_type: "PUBLIC" });
            loadPolicyAndHolidays();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to save holiday");
        }
    };

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        if (!policyForm) return;
        try {
            setSavingPolicy(true);
            const res = await updateAttendancePolicy(policyForm);
            if (res.data?.policy) setPolicyForm(res.data.policy);
            toast.success("Attendance & location policy saved");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update policy");
        } finally {
            setSavingPolicy(false);
        }
    };

    const handleDownloadAnomaliesCsv = async () => {
        try {
            const res = await exportAnomalyReportCsv({
                start_date: anomalyRange.start_date,
                end_date: anomalyRange.end_date,
                department_id: anomalyRange.department_id || undefined
            });
            const url = URL.createObjectURL(res.data);
            const a = document.createElement("a");
            a.href = url;
            a.download = `attendance-anomalies-${anomalyRange.start_date}-to-${anomalyRange.end_date}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            toast.success("Exported anomaly report CSV");
        } catch (_) {
            toast.error("Failed to export CSV");
        }
    };

    return (
        <div className="space-y-6">
            {/* Sub-Tabs Navigation */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3 text-xs font-bold flex-wrap">
                {[
                    { id: "board", icon: "fa-users", label: "Live Team Board" },
                    { id: "approvals", icon: "fa-clipboard-check", label: "Approvals Queue" },
                    { id: "schedules", icon: "fa-business-time", label: "Shifts & Assignments" },
                    { id: "policy", icon: "fa-sliders", label: "Holidays & Location Policy" },
                    { id: "anomalies", icon: "fa-triangle-exclamation", label: "Anomaly Reports" }
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setSubTab(t.id)}
                        className={`px-4 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
                            subTab === t.id
                                ? "bg-[#17365D] text-white shadow-xs"
                                : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                        }`}
                    >
                        <i className={`fa-solid ${t.icon}`}></i>
                        <span>{t.label}</span>
                    </button>
                ))}
            </div>

            {/* ── SUBTAB 1: LIVE TEAM PRESENCE BOARD ────────────────────────────── */}
            {subTab === "board" && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="relative w-full sm:w-72">
                            <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                            <input
                                type="text"
                                value={teamSearch}
                                onChange={(e) => setTeamSearch(e.target.value)}
                                placeholder="Search employee, email, department..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#2878C7]"
                            />
                        </div>
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <select
                                value={selectedDept}
                                onChange={(e) => setSelectedDept(e.target.value)}
                                className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 font-semibold text-slate-700"
                            >
                                <option value="">All Departments</option>
                                {departments.map((d) => (
                                    <option key={d.id} value={d.id}>{d.department_name}</option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={loadBoard}
                                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                            >
                                <i className="fa-solid fa-rotate-right"></i>
                            </button>
                        </div>
                    </div>

                    {loadingBoard ? (
                        <div className="py-12 text-center text-slate-400">
                            <i className="fa-solid fa-spinner fa-spin text-xl text-[#2878C7]"></i>
                            <p className="text-xs mt-2 font-semibold">Loading live team roster...</p>
                        </div>
                    ) : filteredTeam.length === 0 ? (
                        <div className="py-12 text-center text-slate-400 text-xs">No active team members matched your filters.</div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {filteredTeam.map((emp) => (
                                <div key={emp.user_id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white transition-all flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2878C7] flex items-center justify-center font-bold text-sm shrink-0 border border-blue-100">
                                            {(emp.name || "U").charAt(0).toUpperCase()}
                                        </div>
                                        <div className="min-w-0">
                                            <h4 className="font-bold text-slate-900 text-xs truncate">{emp.name}</h4>
                                            <p className="text-[11px] text-slate-500 truncate">
                                                {emp.department_name || "General"} &bull; {emp.totalWorkHours} hrs today
                                            </p>
                                            <p className="text-[10px] text-slate-400 truncate">
                                                {emp.schedule_name || "Default Shift"}
                                                {emp.location_type ? ` • ${emp.location_type}` : ""}
                                            </p>
                                        </div>
                                    </div>

                                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-black shrink-0 ${
                                        emp.liveStatus === "CLOCKED_IN" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" :
                                        emp.liveStatus === "ON_BREAK" ? "bg-amber-50 text-amber-700 border border-amber-200" :
                                        emp.liveStatus === "CLOCKED_OUT" ? "bg-slate-100 text-slate-600" :
                                        "bg-rose-50 text-rose-700 border border-rose-200"
                                    }`}>
                                        {emp.liveStatus.replace("_", " ")}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ── SUBTAB 2: APPROVALS QUEUE (CORRECTIONS & LEAVES) ──────────────── */}
            {subTab === "approvals" && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold">
                            <button
                                type="button"
                                onClick={() => setApprovalMode("adjustments")}
                                className={`px-3.5 py-1.5 rounded-xl cursor-pointer ${
                                    approvalMode === "adjustments" ? "bg-[#0056cf] text-white" : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                Corrections ({adjustmentsQueue.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setApprovalMode("leaves")}
                                className={`px-3.5 py-1.5 rounded-xl cursor-pointer ${
                                    approvalMode === "leaves" ? "bg-[#0056cf] text-white" : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                Leave Requests ({leavesQueue.length})
                            </button>
                        </div>

                        <select
                            value={queueStatus}
                            onChange={(e) => setQueueStatus(e.target.value)}
                            className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-700"
                        >
                            <option value="PENDING">Pending Only</option>
                            <option value="APPROVED">Approved Only</option>
                            <option value="REJECTED">Rejected Only</option>
                            <option value="ALL">All Requests</option>
                        </select>
                    </div>

                    {loadingQueue ? (
                        <div className="py-12 text-center text-slate-400">
                            <i className="fa-solid fa-spinner fa-spin text-xl text-[#2878C7]"></i>
                        </div>
                    ) : approvalMode === "adjustments" ? (
                        adjustmentsQueue.length === 0 ? (
                            <div className="py-10 text-center text-slate-400 text-xs">No correction requests matching "{queueStatus}".</div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                        <tr>
                                            <th className="px-4 py-2.5">Employee</th>
                                            <th className="px-4 py-2.5">Work Date</th>
                                            <th className="px-4 py-2.5">Requested Timings</th>
                                            <th className="px-4 py-2.5">Reason</th>
                                            <th className="px-4 py-2.5">Status</th>
                                            <th className="px-4 py-2.5 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {adjustmentsQueue.map((req) => {
                                            const isSelf = preventSelfApproval && Number(req.user_id) === Number(currentUser?.id);
                                            return (
                                                <tr key={req.id} className="hover:bg-slate-50/70">
                                                    <td className="px-4 py-3 font-bold text-slate-900">
                                                        {req.user_name}
                                                        <span className="block text-[10px] text-slate-400 font-normal">{req.department_name || "General"}</span>
                                                    </td>
                                                    <td className="px-4 py-3 whitespace-nowrap">{new Date(req.work_date).toLocaleDateString()}</td>
                                                    <td className="px-4 py-3 font-mono font-bold">
                                                        {req.requested_clock_in?.slice(0, 5)} — {req.requested_clock_out?.slice(0, 5)}
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate" title={req.reason}>{req.reason}</td>
                                                    <td className="px-4 py-3">
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            req.status === "PENDING" ? "bg-amber-100 text-amber-800" :
                                                            req.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                                        }`}>
                                                            {req.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        {req.status === "PENDING" ? (
                                                            isSelf ? (
                                                                <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-md border border-amber-200">
                                                                    Self-approval disabled
                                                                </span>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => { setReviewTarget({ type: "adjustment", item: req }); setReviewerComment(""); }}
                                                                    className="px-3 py-1 rounded-lg bg-[#2878C7] hover:bg-[#1e63a8] text-white font-bold text-xs cursor-pointer"
                                                                >
                                                                    Review
                                                                </button>
                                                            )
                                                        ) : (
                                                            <span className="text-[10px] text-slate-400">By {req.reviewer_name || "Admin"}</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )
                    ) : leavesQueue.length === 0 ? (
                        <div className="py-10 text-center text-slate-400 text-xs">No leave requests matching "{queueStatus}".</div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                    <tr>
                                        <th className="px-4 py-2.5">Employee</th>
                                        <th className="px-4 py-2.5">Type</th>
                                        <th className="px-4 py-2.5">Dates</th>
                                        <th className="px-4 py-2.5">Days</th>
                                        <th className="px-4 py-2.5">Reason</th>
                                        <th className="px-4 py-2.5">Status</th>
                                        <th className="px-4 py-2.5 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {leavesQueue.map((lv) => {
                                        const isSelf = preventSelfApproval && Number(lv.user_id) === Number(currentUser?.id);
                                        return (
                                            <tr key={lv.id} className="hover:bg-slate-50/70">
                                                <td className="px-4 py-3 font-bold text-slate-900">
                                                    {lv.user_name}
                                                    <span className="block text-[10px] text-slate-400 font-normal">{lv.department_name || "General"}</span>
                                                </td>
                                                <td className="px-4 py-3 font-bold text-[#17365D]">{lv.leave_type}</td>
                                                <td className="px-4 py-3 whitespace-nowrap">
                                                    {new Date(lv.start_date).toLocaleDateString()} &rarr; {new Date(lv.end_date).toLocaleDateString()}
                                                </td>
                                                <td className="px-4 py-3 font-bold">{lv.total_days}</td>
                                                <td className="px-4 py-3 text-slate-600 max-w-xs truncate" title={lv.reason}>{lv.reason}</td>
                                                <td className="px-4 py-3">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                        lv.status === "PENDING" ? "bg-amber-100 text-amber-800" :
                                                        lv.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                                    }`}>
                                                        {lv.status}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    {lv.status === "PENDING" ? (
                                                        isSelf ? (
                                                            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-md border border-amber-200">
                                                                Self-approval disabled
                                                            </span>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => { setReviewTarget({ type: "leave", item: lv }); setReviewerComment(""); }}
                                                                className="px-3 py-1 rounded-lg bg-[#2878C7] hover:bg-[#1e63a8] text-white font-bold text-xs cursor-pointer"
                                                            >
                                                                Review
                                                            </button>
                                                        )
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400">By {lv.reviewer_name || "Admin"}</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* ── SUBTAB 3: SHIFTS CRUD & EMPLOYEE ASSIGNMENTS ──────────────────── */}
            {subTab === "schedules" && (
                <div className="space-y-6">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
                        <div className="flex items-center justify-between gap-4">
                            <div>
                                <h3 className="font-bold text-sm text-slate-900">Work Schedules &amp; Shifts</h3>
                                <p className="text-xs text-slate-400">Create fixed, flexible, or rotational shifts with custom working days and thresholds.</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => { setShiftForm(INITIAL_SHIFT_FORM); setShiftModalOpen(true); }}
                                className="px-4 py-2 rounded-xl bg-[#0056cf] hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                            >
                                <i className="fa-solid fa-plus"></i>
                                <span>New Shift</span>
                            </button>
                        </div>

                        {loadingSchedules ? (
                            <div className="py-10 text-center text-slate-400"><i className="fa-solid fa-spinner fa-spin text-xl text-[#2878C7]"></i></div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {schedules.map((sch) => (
                                    <div key={sch.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <h4 className="font-bold text-slate-900 text-sm">{sch.name}</h4>
                                                    {Boolean(sch.is_default) && (
                                                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-[#0056cf] text-[10px] font-bold">Default</span>
                                                    )}
                                                </div>
                                                <span className="text-[11px] text-slate-400">
                                                    {sch.assigned_user_count || 0} active assignee(s)
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setShiftForm({
                                                            ...sch,
                                                            start_time: String(sch.start_time || "09:00").slice(0, 5),
                                                            end_time: String(sch.end_time || "18:00").slice(0, 5),
                                                            work_days: Array.isArray(sch.work_days) ? sch.work_days : [1, 2, 3, 4, 5],
                                                            is_default: Boolean(sch.is_default)
                                                        });
                                                        setShiftModalOpen(true);
                                                    }}
                                                    className="p-1.5 rounded-lg text-slate-500 hover:text-[#0056cf] hover:bg-blue-50 cursor-pointer"
                                                    title="Edit shift"
                                                >
                                                    <i className="fa-solid fa-pen-to-square text-xs"></i>
                                                </button>
                                                {!sch.is_default && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteShift(sch.id)}
                                                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                                        title="Archive shift"
                                                    >
                                                        <i className="fa-solid fa-trash-can text-xs"></i>
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                            <div className="text-slate-500">Hours: <strong className="text-slate-800">{String(sch.start_time).slice(0, 5)} - {String(sch.end_time).slice(0, 5)}</strong></div>
                                            <div className="text-slate-500">Type: <strong className="text-slate-800">{sch.schedule_type}</strong></div>
                                            <div className="text-slate-500">Grace: <strong className="text-slate-800">{sch.grace_period_minutes} mins</strong></div>
                                            <div className="text-slate-500">Break: <strong className="text-slate-800">{sch.break_duration_minutes} mins</strong></div>
                                        </div>

                                        <div className="flex items-center gap-1 flex-wrap">
                                            {WEEKDAY_OPTIONS.map((wd) => {
                                                const active = Array.isArray(sch.work_days) && sch.work_days.map(Number).includes(wd.id);
                                                return (
                                                    <span key={wd.id} className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                        active ? "bg-[#17365D] text-white" : "bg-slate-200 text-slate-400"
                                                    }`}>
                                                        {wd.short}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Assign Shift to Employee or Department */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
                        <h3 className="font-bold text-sm text-slate-900">Assign Shift to Employee or Department</h3>

                        <form onSubmit={handleAssignShift} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end text-xs">
                            <div>
                                <label className="block font-bold text-slate-600 mb-1">Target Type</label>
                                <select
                                    value={assignForm.mode}
                                    onChange={(e) => setAssignForm((p) => ({ ...p, mode: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                                >
                                    <option value="user">Specific Employee</option>
                                    <option value="department">Entire Department</option>
                                </select>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 mb-1">
                                    {assignForm.mode === "user" ? "Employee *" : "Department *"}
                                </label>
                                {assignForm.mode === "user" ? (
                                    <select
                                        required
                                        value={assignForm.user_id}
                                        onChange={(e) => setAssignForm((p) => ({ ...p, user_id: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                    >
                                        <option value="">Select Employee...</option>
                                        {teamBoard.map((u) => (
                                            <option key={u.user_id} value={u.user_id}>{u.name}</option>
                                        ))}
                                    </select>
                                ) : (
                                    <select
                                        required
                                        value={assignForm.department_id}
                                        onChange={(e) => setAssignForm((p) => ({ ...p, department_id: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                    >
                                        <option value="">Select Department...</option>
                                        {departments.map((d) => (
                                            <option key={d.id} value={d.id}>{d.department_name}</option>
                                        ))}
                                    </select>
                                )}
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 mb-1">Shift *</label>
                                <select
                                    required
                                    value={assignForm.schedule_id}
                                    onChange={(e) => setAssignForm((p) => ({ ...p, schedule_id: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                >
                                    {schedules.map((s) => (
                                        <option key={s.id} value={s.id}>{s.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 mb-1">Effective From *</label>
                                <input
                                    type="date"
                                    required
                                    value={assignForm.effective_from}
                                    onChange={(e) => setAssignForm((p) => ({ ...p, effective_from: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={savingAssign}
                                className="px-4 py-2 rounded-xl bg-[#0056cf] hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
                            >
                                {savingAssign ? "Assigning..." : "Assign Shift"}
                            </button>
                        </form>

                        {assignments.length > 0 && (
                            <div className="overflow-x-auto pt-2">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                        <tr>
                                            <th className="px-4 py-2">Employee</th>
                                            <th className="px-4 py-2">Department</th>
                                            <th className="px-4 py-2">Assigned Shift</th>
                                            <th className="px-4 py-2">Effective Window</th>
                                            <th className="px-4 py-2 text-right">Remove</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {assignments.map((a) => (
                                            <tr key={a.id} className="hover:bg-slate-50/70">
                                                <td className="px-4 py-2.5 font-bold text-slate-900">{a.user_name}</td>
                                                <td className="px-4 py-2.5 text-slate-500">{a.department_name || "General"}</td>
                                                <td className="px-4 py-2.5 font-semibold text-[#17365D]">{a.schedule_name}</td>
                                                <td className="px-4 py-2.5 text-slate-600">
                                                    {new Date(a.effective_from).toLocaleDateString()} &rarr; {a.effective_to ? new Date(a.effective_to).toLocaleDateString() : "Ongoing"}
                                                </td>
                                                <td className="px-4 py-2.5 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            await removeScheduleAssignment(a.id);
                                                            toast.success("Assignment removed");
                                                            loadSchedulesAndAssigns();
                                                        }}
                                                        className="text-rose-600 hover:underline font-bold cursor-pointer"
                                                    >
                                                        Remove
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── SUBTAB 4: HOLIDAYS & DISCLOSED POLICY RULES ───────────────────── */}
            {subTab === "policy" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Holidays Card */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
                        <h3 className="font-bold text-sm text-slate-900">Company Holiday Calendar</h3>
                        <form onSubmit={handleSaveHoliday} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                            <input
                                type="date"
                                required
                                value={holidayForm.holiday_date}
                                onChange={(e) => setHolidayForm((p) => ({ ...p, holiday_date: e.target.value }))}
                                className="px-3 py-2 rounded-xl border border-slate-300"
                            />
                            <input
                                type="text"
                                required
                                placeholder="Holiday name..."
                                value={holidayForm.name}
                                onChange={(e) => setHolidayForm((p) => ({ ...p, name: e.target.value }))}
                                className="px-3 py-2 rounded-xl border border-slate-300"
                            />
                            <button type="submit" className="px-3 py-2 rounded-xl bg-[#0056cf] text-white font-bold cursor-pointer">
                                Add Holiday
                            </button>
                        </form>

                        {holidays.length === 0 ? (
                            <p className="text-xs text-slate-400 italic py-6 text-center">No holidays configured yet.</p>
                        ) : (
                            <div className="divide-y divide-slate-100 text-xs max-h-80 overflow-y-auto">
                                {holidays.map((h) => (
                                    <div key={h.id} className="py-2.5 flex items-center justify-between gap-2">
                                        <div>
                                            <span className="font-bold text-slate-900">{h.name}</span>
                                            <span className="block text-[11px] text-slate-400">{new Date(h.holiday_date).toLocaleDateString()} &bull; {h.holiday_type}</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                await deleteHoliday(h.id);
                                                toast.success("Holiday removed");
                                                loadPolicyAndHolidays();
                                            }}
                                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                                        >
                                            <i className="fa-solid fa-trash-can"></i>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Transparent Location & Policy Rules Card */}
                    {policyForm && (
                        <form onSubmit={handleSavePolicy} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4 text-xs">
                            <h3 className="font-bold text-sm text-slate-900">Attendance &amp; Disclosed Location Policy</h3>

                            <div>
                                <span className="block font-bold text-slate-700 mb-1.5">Permitted Work Location Modes</span>
                                <div className="flex items-center gap-3 flex-wrap">
                                    {LOCATION_OPTIONS.map((loc) => {
                                        const checked = (policyForm.allowed_locations || []).includes(loc.id);
                                        return (
                                            <label key={loc.id} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={(e) => {
                                                        const next = e.target.checked
                                                            ? [...(policyForm.allowed_locations || []), loc.id]
                                                            : (policyForm.allowed_locations || []).filter((x) => x !== loc.id);
                                                        setPolicyForm((p) => ({ ...p, allowed_locations: next }));
                                                    }}
                                                />
                                                <span className="font-semibold text-slate-800">{loc.label}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                                <div>
                                    <span className="font-bold text-slate-800 block">Enforce Separation of Duties</span>
                                    <span className="text-[11px] text-slate-500">Block managers from approving their own corrections or leave requests</span>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={Boolean(policyForm.prevent_self_approval)}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, prevent_self_approval: e.target.checked }))}
                                />
                            </label>

                            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                                <div>
                                    <span className="font-bold text-slate-800 block">Enable Disclosed Office Geofencing</span>
                                    <span className="text-[11px] text-slate-500">Check punch coordinates at clock-in with explicit employee consent</span>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={Boolean(policyForm.geofence_enabled)}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, geofence_enabled: e.target.checked }))}
                                />
                            </label>

                            {policyForm.geofence_enabled && (
                                <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 space-y-3">
                                    <div className="grid grid-cols-3 gap-2">
                                        <div>
                                            <label className="block font-bold text-slate-700 mb-1">Office Lat</label>
                                            <input
                                                type="number"
                                                step="any"
                                                value={policyForm.office_latitude ?? ""}
                                                onChange={(e) => setPolicyForm((p) => ({ ...p, office_latitude: e.target.value }))}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block font-bold text-slate-700 mb-1">Office Lng</label>
                                            <input
                                                type="number"
                                                step="any"
                                                value={policyForm.office_longitude ?? ""}
                                                onChange={(e) => setPolicyForm((p) => ({ ...p, office_longitude: e.target.value }))}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block font-bold text-slate-700 mb-1">Radius (m)</label>
                                            <input
                                                type="number"
                                                min="50"
                                                max="10000"
                                                value={policyForm.geofence_radius_meters || 250}
                                                onChange={(e) => setPolicyForm((p) => ({ ...p, geofence_radius_meters: parseInt(e.target.value, 10) || 250 }))}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                                            />
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(policyForm.enforce_geofence_for_office)}
                                                onChange={(e) => setPolicyForm((p) => ({ ...p, enforce_geofence_for_office: e.target.checked }))}
                                            />
                                            <span>Strictly block Office clock-in outside radius</span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                navigator.geolocation?.getCurrentPosition(
                                                    (pos) => {
                                                        setPolicyForm((p) => ({
                                                            ...p,
                                                            office_latitude: Number(pos.coords.latitude.toFixed(6)),
                                                            office_longitude: Number(pos.coords.longitude.toFixed(6))
                                                        }));
                                                        toast.success("Populated current coordinates");
                                                    },
                                                    () => toast.error("Location access denied")
                                                );
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[#0056cf] font-bold cursor-pointer"
                                        >
                                            Use Current GPS
                                        </button>
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Employee Transparency Notice</label>
                                <textarea
                                    rows={3}
                                    value={policyForm.privacy_notice || ""}
                                    onChange={(e) => setPolicyForm((p) => ({ ...p, privacy_notice: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={savingPolicy}
                                className="w-full py-2.5 rounded-xl bg-[#0056cf] hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
                            >
                                {savingPolicy ? "Saving Policy..." : "Save Attendance Policy"}
                            </button>
                        </form>
                    )}
                </div>
            )}

            {/* ── SUBTAB 5: ANOMALY & OVERTIME REPORTS ─────────────────────────── */}
            {subTab === "anomalies" && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                            <div>
                                <label className="block font-bold text-slate-600 mb-1">From Date</label>
                                <input
                                    type="date"
                                    value={anomalyRange.start_date}
                                    onChange={(e) => setAnomalyRange((p) => ({ ...p, start_date: e.target.value }))}
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 mb-1">To Date</label>
                                <input
                                    type="date"
                                    value={anomalyRange.end_date}
                                    onChange={(e) => setAnomalyRange((p) => ({ ...p, end_date: e.target.value }))}
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-slate-600 mb-1">Department</label>
                                <select
                                    value={anomalyRange.department_id}
                                    onChange={(e) => setAnomalyRange((p) => ({ ...p, department_id: e.target.value }))}
                                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white"
                                >
                                    <option value="">All Departments</option>
                                    {departments.map((d) => (
                                        <option key={d.id} value={d.id}>{d.department_name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleDownloadAnomaliesCsv}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                            <i className="fa-solid fa-file-csv"></i>
                            <span>Export CSV</span>
                        </button>
                    </div>

                    {loadingAnomalies ? (
                        <div className="py-12 text-center text-slate-400"><i className="fa-solid fa-spinner fa-spin text-xl text-[#2878C7]"></i></div>
                    ) : anomalyData && (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-center text-xs">
                                {[
                                    { label: "Missed Outs", val: anomalyData.summary.missedClockOuts, color: "text-rose-600" },
                                    { label: "Late Arrivals", val: anomalyData.summary.lateArrivals, color: "text-amber-600" },
                                    { label: "Early Exits", val: anomalyData.summary.earlyExits, color: "text-orange-600" },
                                    { label: "Half Days", val: anomalyData.summary.halfDays, color: "text-blue-600" },
                                    { label: "Overtime Days", val: anomalyData.summary.overtimeDays, color: "text-emerald-600" },
                                    { label: "Outside Geofence", val: anomalyData.summary.outsideGeofenceCount, color: "text-purple-600" }
                                ].map((kpi) => (
                                    <div key={kpi.label} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                                        <span className="text-[10px] font-bold uppercase text-slate-400 block">{kpi.label}</span>
                                        <span className={`text-lg font-black ${kpi.color}`}>{kpi.val}</span>
                                    </div>
                                ))}
                            </div>

                            {anomalyData.anomalies.length === 0 ? (
                                <div className="py-10 text-center text-slate-400 text-xs">No attendance exceptions or overtime events found in this period.</div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                            <tr>
                                                <th className="px-4 py-2.5">Date</th>
                                                <th className="px-4 py-2.5">Employee</th>
                                                <th className="px-4 py-2.5">Work Hrs</th>
                                                <th className="px-4 py-2.5">Late / Early / OT</th>
                                                <th className="px-4 py-2.5">Exception Flags</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {anomalyData.anomalies.map((row) => (
                                                <tr key={row.id} className="hover:bg-slate-50/70">
                                                    <td className="px-4 py-3 font-bold whitespace-nowrap">{new Date(row.work_date).toLocaleDateString()}</td>
                                                    <td className="px-4 py-3">
                                                        <strong className="text-slate-900">{row.user_name}</strong>
                                                        <span className="block text-[10px] text-slate-400">{row.department_name || "General"}</span>
                                                    </td>
                                                    <td className="px-4 py-3 font-mono font-bold">{(Number(row.total_work_minutes || 0) / 60).toFixed(1)}h</td>
                                                    <td className="px-4 py-3 text-[11px] space-x-2">
                                                        {row.late_minutes > 0 && <span className="text-amber-700 font-bold">+{row.late_minutes}m late</span>}
                                                        {row.early_exit_minutes > 0 && <span className="text-orange-700 font-bold">-{row.early_exit_minutes}m early</span>}
                                                        {row.overtime_minutes > 0 && <span className="text-emerald-700 font-bold">+{row.overtime_minutes}m OT</span>}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <div className="flex items-center gap-1 flex-wrap">
                                                            {row.flags.map((f) => (
                                                                <span key={f} className="px-2 py-0.5 rounded-full text-[9px] font-black bg-slate-100 text-slate-700 border border-slate-200">
                                                                    {f.replace(/_/g, " ")}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            {/* ── MODAL: REVIEW ADJUSTMENT OR LEAVE REQUEST ────────────────────── */}
            {reviewTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 p-6 space-y-4 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="font-bold text-sm text-slate-900">
                                Review {reviewTarget.type === "adjustment" ? "Attendance Correction" : "Leave Request"}
                            </h3>
                            <button type="button" onClick={() => setReviewTarget(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark text-lg"></i>
                            </button>
                        </div>

                        <div className="p-3 bg-slate-50 rounded-xl space-y-2">
                            <div className="flex justify-between">
                                <span className="text-slate-500">Employee:</span>
                                <strong className="text-slate-800">{reviewTarget.item.user_name}</strong>
                            </div>
                            {reviewTarget.type === "adjustment" ? (
                                <>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Date:</span>
                                        <strong className="text-slate-800">{new Date(reviewTarget.item.work_date).toLocaleDateString()}</strong>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Requested Timing:</span>
                                        <strong className="text-slate-800">
                                            {reviewTarget.item.requested_clock_in?.slice(0, 5)} to {reviewTarget.item.requested_clock_out?.slice(0, 5)}
                                        </strong>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Leave Type:</span>
                                        <strong className="text-slate-800">{reviewTarget.item.leave_type} ({reviewTarget.item.total_days}d)</strong>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-slate-500">Period:</span>
                                        <strong className="text-slate-800">
                                            {new Date(reviewTarget.item.start_date).toLocaleDateString()} &rarr; {new Date(reviewTarget.item.end_date).toLocaleDateString()}
                                        </strong>
                                    </div>
                                </>
                            )}
                            <div>
                                <span className="text-slate-500 block mb-0.5">Reason:</span>
                                <p className="italic text-slate-700 bg-white p-2 rounded-lg border border-slate-200">{reviewTarget.item.reason}</p>
                            </div>
                        </div>

                        <div>
                            <label className="block font-bold text-slate-700 mb-1">Reviewer Comment (Optional)</label>
                            <input
                                type="text"
                                value={reviewerComment}
                                onChange={(e) => setReviewerComment(e.target.value)}
                                placeholder="e.g. Verified with team schedule"
                                className="w-full px-3 py-2 rounded-xl border border-slate-200"
                            />
                        </div>

                        <div className="pt-2 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                disabled={submittingReview}
                                onClick={() => handleSubmitReview("REJECTED")}
                                className="px-4 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold cursor-pointer disabled:opacity-50"
                            >
                                Reject
                            </button>
                            <button
                                type="button"
                                disabled={submittingReview}
                                onClick={() => handleSubmitReview("APPROVED")}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                            >
                                Approve
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── MODAL: CREATE / EDIT SHIFT ───────────────────────────────────── */}
            {shiftModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full border border-slate-200 p-6 space-y-4 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="font-bold text-sm text-slate-900">{shiftForm.id ? "Edit Work Shift" : "Create Work Shift"}</h3>
                            <button type="button" onClick={() => setShiftModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark text-lg"></i>
                            </button>
                        </div>

                        <form onSubmit={handleSaveShift} className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Shift Name *</label>
                                    <input
                                        type="text"
                                        required
                                        value={shiftForm.name}
                                        onChange={(e) => setShiftForm((p) => ({ ...p, name: e.target.value }))}
                                        placeholder="e.g. EMEA Shift (12:00 - 21:00)"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Shift Type</label>
                                    <select
                                        value={shiftForm.schedule_type}
                                        onChange={(e) => setShiftForm((p) => ({ ...p, schedule_type: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                                    >
                                        <option value="FIXED">Fixed Hours</option>
                                        <option value="FLEXIBLE">Flexible Hours</option>
                                        <option value="ROTATIONAL">Rotational</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Start *</label>
                                    <input type="time" required value={shiftForm.start_time} onChange={(e) => setShiftForm((p) => ({ ...p, start_time: e.target.value }))} className="w-full px-2.5 py-2 rounded-xl border border-slate-300" />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">End *</label>
                                    <input type="time" required value={shiftForm.end_time} onChange={(e) => setShiftForm((p) => ({ ...p, end_time: e.target.value }))} className="w-full px-2.5 py-2 rounded-xl border border-slate-300" />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Grace (m)</label>
                                    <input type="number" min="0" max="120" value={shiftForm.grace_period_minutes} onChange={(e) => setShiftForm((p) => ({ ...p, grace_period_minutes: parseInt(e.target.value, 10) || 0 }))} className="w-full px-2.5 py-2 rounded-xl border border-slate-300" />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Break (m)</label>
                                    <input type="number" min="0" max="180" value={shiftForm.break_duration_minutes} onChange={(e) => setShiftForm((p) => ({ ...p, break_duration_minutes: parseInt(e.target.value, 10) || 0 }))} className="w-full px-2.5 py-2 rounded-xl border border-slate-300" />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Half-Day Threshold (mins)</label>
                                    <input type="number" min="60" max="480" value={shiftForm.half_day_threshold_minutes} onChange={(e) => setShiftForm((p) => ({ ...p, half_day_threshold_minutes: parseInt(e.target.value, 10) || 240 }))} className="w-full px-2.5 py-2 rounded-xl border border-slate-300" />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Full-Day Target (mins)</label>
                                    <input type="number" min="120" max="720" value={shiftForm.full_day_threshold_minutes} onChange={(e) => setShiftForm((p) => ({ ...p, full_day_threshold_minutes: parseInt(e.target.value, 10) || 480 }))} className="w-full px-2.5 py-2 rounded-xl border border-slate-300" />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1.5">Working Days</label>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    {WEEKDAY_OPTIONS.map((wd) => {
                                        const active = shiftForm.work_days.includes(wd.id);
                                        return (
                                            <button
                                                key={wd.id}
                                                type="button"
                                                onClick={() => {
                                                    const next = active
                                                        ? shiftForm.work_days.filter((x) => x !== wd.id)
                                                        : [...shiftForm.work_days, wd.id].sort((a, b) => a - b);
                                                    setShiftForm((p) => ({ ...p, work_days: next }));
                                                }}
                                                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                                                    active ? "bg-[#0056cf] text-white" : "bg-slate-100 text-slate-500"
                                                }`}
                                            >
                                                {wd.short}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer pt-1">
                                <input
                                    type="checkbox"
                                    checked={Boolean(shiftForm.is_default)}
                                    onChange={(e) => setShiftForm((p) => ({ ...p, is_default: e.target.checked }))}
                                />
                                <span>Set as Default Company Shift</span>
                            </label>

                            <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                                <button type="button" onClick={() => setShiftModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer">Cancel</button>
                                <button type="submit" disabled={savingShift} className="px-4 py-2 rounded-xl bg-[#0056cf] text-white font-bold cursor-pointer disabled:opacity-50">
                                    {savingShift ? "Saving..." : "Save Shift"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
