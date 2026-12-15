import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
    getAttendanceCapabilities,
    recordClockEvent,
    getTodayAttendance,
    getAttendanceHistory,
    requestAttendanceAdjustment,
    createLeaveRequest,
    getLeaveRequests
} from "../../api/attendanceApi";
import { getDepartments } from "../../api/departmentApi";
import AttendanceAdminPanel from "./AttendanceAdminPanel";

const DAY_HEADERS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const STATUS_BADGE_MAP = {
    PRESENT: "bg-emerald-50 text-emerald-700 border-emerald-200",
    LATE: "bg-amber-50 text-amber-700 border-amber-200",
    HALF_DAY: "bg-blue-50 text-blue-700 border-blue-200",
    ABSENT: "bg-rose-50 text-rose-700 border-rose-200",
    ON_LEAVE: "bg-purple-50 text-purple-700 border-purple-200",
    HOLIDAY: "bg-indigo-50 text-indigo-700 border-indigo-200",
    WEEKEND: "bg-slate-100 text-slate-400 border-slate-200",
    UPCOMING: "bg-white text-slate-400 border-dashed border-slate-200"
};

export default function AttendancePage() {
    const [searchParams] = useSearchParams();
    const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
    const isAdminRole = ["admin", "super admin", "super_admin", "developer"].includes(String(user.role || "").toLowerCase());

    const [canManageAttendance, setCanManageAttendance] = useState(isAdminRole);
    const [preventSelfApproval, setPreventSelfApproval] = useState(true);

    // Primary Tab: "today" | "calendar" | "admin"
    const [activeTab, setActiveTab] = useState(() => {
        const t = searchParams.get("tab");
        return ["today", "calendar", "admin"].includes(t) ? t : "today";
    });

    useEffect(() => {
        const t = searchParams.get("tab");
        if (t && ["today", "calendar", "admin"].includes(t)) {
            if (t === "admin" && !canManageAttendance) return;
            setActiveTab(t);
        }
    }, [searchParams, canManageAttendance]);

    // Today's State
    const [todayData, setTodayData] = useState(null);
    const [loadingToday, setLoadingToday] = useState(true);
    const [clocking, setClocking] = useState(false);
    const [locationType, setLocationType] = useState("OFFICE");
    const [locationConsent, setLocationConsent] = useState(false);
    const [clockNotes, setClockNotes] = useState("");
    const [elapsedSeconds, setElapsedSeconds] = useState(0);

    // Monthly History & Leave State
    const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
    const [historyData, setHistoryData] = useState(null);
    const [myLeaves, setMyLeaves] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [historySubTab, setHistorySubTab] = useState("calendar"); // calendar | corrections | leaves

    // Departments shared for Admin panel
    const [departments, setDepartments] = useState([]);

    // Regularization Modal
    const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
    const [adjustmentForm, setAdjustmentForm] = useState({
        work_date: new Date().toISOString().slice(0, 10),
        requested_clock_in: "09:00",
        requested_clock_out: "18:00",
        reason: ""
    });
    const [submittingAdjustment, setSubmittingAdjustment] = useState(false);

    // Leave Request Modal
    const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
    const [leaveForm, setLeaveForm] = useState({
        leave_type: "CASUAL",
        start_date: new Date().toISOString().slice(0, 10),
        end_date: new Date().toISOString().slice(0, 10),
        reason: ""
    });
    const [submittingLeave, setSubmittingLeave] = useState(false);

    const fetchToday = useCallback(async () => {
        try {
            setLoadingToday(true);
            const res = await getTodayAttendance();
            if (res.data?.success) {
                const data = res.data.data;
                setTodayData(data);
                const allowed = data?.policy?.allowed_locations;
                if (Array.isArray(allowed) && allowed.length > 0 && !allowed.includes(locationType)) {
                    setLocationType(allowed[0]);
                }
            }
        } catch (err) {
            console.error("Error loading today's attendance:", err);
            toast.error("Failed to load today's attendance status.");
        } finally {
            setLoadingToday(false);
        }
    }, [locationType]);

    const fetchHistory = useCallback(async (month) => {
        try {
            setLoadingHistory(true);
            const [histRes, lvRes] = await Promise.all([
                getAttendanceHistory({ month }),
                getLeaveRequests()
            ]);
            if (histRes.data?.success) setHistoryData(histRes.data.data);
            if (lvRes.data?.success) setMyLeaves(lvRes.data.leaves || []);
        } catch (err) {
            console.error("Error loading attendance history:", err);
            toast.error("Failed to load monthly attendance history.");
        } finally {
            setLoadingHistory(false);
        }
    }, []);

    useEffect(() => {
        fetchToday();
        getAttendanceCapabilities()
            .then((r) => {
                if (r.data?.success && r.data.capabilities) {
                    setCanManageAttendance(Boolean(r.data.capabilities.canManageAttendance));
                    setPreventSelfApproval(Boolean(r.data.capabilities.preventSelfApproval));
                }
            })
            .catch(() => {});
        getDepartments(false)
            .then((r) => {
                if (r.data?.success) setDepartments(r.data.departments || []);
            })
            .catch(() => {});
    }, [fetchToday]);

    useEffect(() => {
        if (activeTab === "calendar") {
            fetchHistory(selectedMonth);
        }
    }, [activeTab, selectedMonth, fetchHistory]);

    // Fixed Live Ticking Work Timer (resets cleanly on break / clock-out)
    useEffect(() => {
        if (!todayData) {
            setElapsedSeconds(0);
            return;
        }
        const baseSec = Number(todayData.accumulatedWorkSeconds ?? ((todayData.summary?.total_work_minutes || 0) * 60));

        if (todayData.activeState !== "CLOCKED_IN" || !todayData.lastClockInTimestamp) {
            setElapsedSeconds(baseSec);
            return;
        }

        const lastInMs = new Date(todayData.lastClockInTimestamp).getTime();
        const updateTick = () => {
            const currentSessionSec = Math.max(0, Math.floor((Date.now() - lastInMs) / 1000));
            setElapsedSeconds(baseSec + currentSessionSec);
        };
        updateTick();
        const timer = setInterval(updateTick, 1000);
        return () => clearInterval(timer);
    }, [todayData]);

    const formatDuration = (totalSec) => {
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    };

    // Real-time punch with optional consented location capture (zero covert tracking)
    const handleClockEvent = async (eventType) => {
        const policy = todayData?.policy;
        const needsGeo =
            eventType === "CLOCK_IN" &&
            locationType === "OFFICE" &&
            policy?.geofence_enabled;

        if (needsGeo && policy?.require_location_consent && !locationConsent) {
            toast.error("Please tick the location consent checkbox before Office clock-in.");
            return;
        }

        setClocking(true);
        try {
            let lat = null;
            let lng = null;
            if (locationConsent && navigator.geolocation) {
                try {
                    const pos = await new Promise((resolve, reject) => {
                        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 6000, maximumAge: 60000 });
                    });
                    lat = pos.coords.latitude;
                    lng = pos.coords.longitude;
                } catch (_) {
                    if (needsGeo && policy?.enforce_geofence_for_office) {
                        toast.error("Unable to read browser location for required Office geofence check.");
                        setClocking(false);
                        return;
                    }
                }
            }

            const res = await recordClockEvent({
                event_type: eventType,
                location_type: locationType,
                location_consent: locationConsent,
                latitude: lat,
                longitude: lng,
                notes: clockNotes.trim() || null
            });

            if (res.data?.success) {
                toast.success(res.data.message || `Recorded ${eventType}`);
                setClockNotes("");
                if (res.data.data) setTodayData(res.data.data);
                else fetchToday();
            }
        } catch (err) {
            toast.error(err.response?.data?.message || `Failed to record ${eventType}`);
        } finally {
            setClocking(false);
        }
    };

    const handleSubmitAdjustment = async (e) => {
        e.preventDefault();
        if (!adjustmentForm.reason.trim()) {
            toast.error("Please provide a reason for the adjustment.");
            return;
        }
        setSubmittingAdjustment(true);
        try {
            const res = await requestAttendanceAdjustment(adjustmentForm);
            if (res.data?.success) {
                toast.success("Attendance correction request submitted!");
                setIsAdjustmentModalOpen(false);
                setAdjustmentForm({
                    work_date: new Date().toISOString().slice(0, 10),
                    requested_clock_in: "09:00",
                    requested_clock_out: "18:00",
                    reason: ""
                });
                if (activeTab === "calendar") fetchHistory(selectedMonth);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit request.");
        } finally {
            setSubmittingAdjustment(false);
        }
    };

    const handleSubmitLeave = async (e) => {
        e.preventDefault();
        if (!leaveForm.reason.trim()) {
            toast.error("Please provide a reason for leave.");
            return;
        }
        setSubmittingLeave(true);
        try {
            const res = await createLeaveRequest(leaveForm);
            if (res.data?.success) {
                toast.success("Leave request submitted!");
                setIsLeaveModalOpen(false);
                setLeaveForm({
                    leave_type: "CASUAL",
                    start_date: new Date().toISOString().slice(0, 10),
                    end_date: new Date().toISOString().slice(0, 10),
                    reason: ""
                });
                if (activeTab === "calendar") fetchHistory(selectedMonth);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to submit leave request.");
        } finally {
            setSubmittingLeave(false);
        }
    };

    // Calendar padding leading empty cells (Monday=1st col)
    const leadingEmptyCells = useMemo(() => {
        const firstDay = historyData?.calendarDays?.[0];
        if (!firstDay) return 0;
        return Math.max(0, firstDay.isoDay - 1);
    }, [historyData]);

    const allowedLocations = todayData?.policy?.allowed_locations || ["OFFICE", "REMOTE", "CLIENT_SITE"];

    return (
        <div className="flex flex-col flex-1 bg-[#F6F8FB] min-h-full">
            {/* Page Toolbar */}
            <div className="px-4 sm:px-6 lg:px-8 pt-6 pb-2 max-w-7xl w-full mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2878C7] flex items-center justify-center font-bold text-base border border-blue-100 shadow-2xs shrink-0">
                        <i className="fa-solid fa-user-clock"></i>
                    </div>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#17212F] tracking-tight flex items-center gap-2">
                            <span>Attendance &amp; Shifts</span>
                            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-100 text-[#0056cf]">
                                Live
                            </span>
                        </h1>
                        <p className="text-xs text-[#5B6573] mt-0.5">
                            Track daily clock-ins, work locations, leave requests, and shift schedules.
                        </p>
                    </div>
                </div>

                {/* Primary Tabs */}
                <div className="flex items-center gap-1.5 bg-white border border-slate-200/80 p-1 rounded-xl self-start sm:self-auto text-xs font-bold shadow-2xs">
                    <button
                        type="button"
                        onClick={() => setActiveTab("today")}
                        className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
                            activeTab === "today" ? "bg-[#17365D] text-white shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-200"
                        }`}
                    >
                        <i className="fa-solid fa-clock text-[11px]"></i>
                        <span>Today&apos;s Clock</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab("calendar")}
                        className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
                            activeTab === "calendar" ? "bg-[#17365D] text-white shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-200"
                        }`}
                    >
                        <i className="fa-solid fa-calendar-days text-[11px]"></i>
                        <span>My Attendance &amp; Leave</span>
                    </button>
                    {canManageAttendance && (
                        <button
                            type="button"
                            onClick={() => setActiveTab("admin")}
                            className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
                                activeTab === "admin" ? "bg-[#17365D] text-white shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-slate-200"
                            }`}
                        >
                            <i className="fa-solid fa-shield-halved text-[11px]"></i>
                            <span>Admin &amp; Shifts</span>
                        </button>
                    )}
                </div>
            </div>

            {/* ── Main Content ───────────────────────────────────────────────── */}
            <div className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">

                {/* ════════════ TAB 1: ATT-01 TODAY'S CLOCK ══════════════════════ */}
                {activeTab === "today" && (
                    loadingToday ? (
                        <div className="bg-white rounded-2xl p-12 text-center text-slate-400 border border-slate-200">
                            <i className="fa-solid fa-spinner fa-spin text-2xl text-[#2878C7]"></i>
                            <p className="text-xs font-semibold mt-2">Loading today&apos;s clock &amp; shift status...</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            {/* Left 2 Cols: Punch Clock Card */}
                            <div className="lg:col-span-2 space-y-6">
                                {todayData?.todayHoliday && (
                                    <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold flex items-center gap-2.5">
                                        <i className="fa-solid fa-calendar-check text-indigo-600"></i>
                                        <span>Today is a configured company holiday: {todayData.todayHoliday.name} ({todayData.todayHoliday.holiday_type})</span>
                                    </div>
                                )}

                                <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200 shadow-sm relative overflow-hidden">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
                                        <div>
                                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Current Status</span>
                                            <div className="flex items-center gap-3 mt-1">
                                                <span className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-black shadow-xs ${
                                                    todayData?.activeState === "CLOCKED_IN"
                                                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                        : todayData?.activeState === "ON_BREAK"
                                                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                                                        : "bg-slate-100 text-slate-700 border border-slate-200"
                                                }`}>
                                                    <span className={`w-2 h-2 rounded-full ${
                                                        todayData?.activeState === "CLOCKED_IN" ? "bg-emerald-500 animate-pulse" :
                                                        todayData?.activeState === "ON_BREAK" ? "bg-amber-500" : "bg-slate-400"
                                                    }`}></span>
                                                    {todayData?.activeState === "CLOCKED_IN" ? "Clocked In & Active" :
                                                     todayData?.activeState === "ON_BREAK" ? "On Break" : "Clocked Out"}
                                                </span>
                                                {todayData?.summary?.status && (
                                                    <span className="text-xs font-semibold text-slate-500">
                                                        Day Status: <strong className="text-slate-800">{todayData.summary.status}</strong>
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="text-left sm:text-right">
                                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Today&apos;s Work Timer</span>
                                            <div className="text-3xl sm:text-4xl font-mono font-black text-slate-900 tracking-tight mt-0.5">
                                                {formatDuration(elapsedSeconds)}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Punch Action Controls */}
                                    <div className="py-6 flex flex-col sm:flex-row items-center gap-4">
                                        {todayData?.activeState === "CLOCKED_OUT" ? (
                                            <button
                                                type="button"
                                                disabled={clocking}
                                                onClick={() => handleClockEvent("CLOCK_IN")}
                                                className="w-full sm:flex-1 py-4 px-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-base shadow-lg shadow-emerald-600/25 transition-all cursor-pointer flex items-center justify-center gap-3 disabled:opacity-50"
                                            >
                                                <i className="fa-solid fa-play text-lg"></i>
                                                <span>{clocking ? "Recording..." : "Clock In for Today"}</span>
                                            </button>
                                        ) : todayData?.activeState === "ON_BREAK" ? (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={clocking}
                                                    onClick={() => handleClockEvent("BREAK_END")}
                                                    className="w-full sm:flex-1 py-4 px-6 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-base shadow-lg cursor-pointer flex items-center justify-center gap-3 disabled:opacity-50"
                                                >
                                                    <i className="fa-solid fa-play text-lg"></i>
                                                    <span>{clocking ? "Recording..." : "End Break & Resume Work"}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={clocking}
                                                    onClick={() => handleClockEvent("CLOCK_OUT")}
                                                    className="w-full sm:w-auto py-4 px-6 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm cursor-pointer flex items-center justify-center gap-2"
                                                >
                                                    <i className="fa-solid fa-power-off text-rose-500"></i>
                                                    <span>Clock Out</span>
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={clocking}
                                                    onClick={() => handleClockEvent("BREAK_START")}
                                                    className="w-full sm:flex-1 py-4 px-6 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-base shadow-lg cursor-pointer flex items-center justify-center gap-3 disabled:opacity-50"
                                                >
                                                    <i className="fa-solid fa-mug-saucer text-lg"></i>
                                                    <span>{clocking ? "Recording..." : "Start Break"}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={clocking}
                                                    onClick={() => handleClockEvent("CLOCK_OUT")}
                                                    className="w-full sm:flex-1 py-4 px-6 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white font-extrabold text-base shadow-lg cursor-pointer flex items-center justify-center gap-3 disabled:opacity-50"
                                                >
                                                    <i className="fa-solid fa-stop text-lg"></i>
                                                    <span>{clocking ? "Recording..." : "Clock Out"}</span>
                                                </button>
                                            </>
                                        )}
                                    </div>

                                    {/* Location & Note Options */}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100 text-xs">
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Work Location</label>
                                            <select
                                                value={locationType}
                                                onChange={(e) => setLocationType(e.target.value)}
                                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 font-semibold text-slate-800"
                                            >
                                                {allowedLocations.includes("OFFICE") && <option value="OFFICE">Primary Office</option>}
                                                {allowedLocations.includes("REMOTE") && <option value="REMOTE">Remote / WFH</option>}
                                                {allowedLocations.includes("CLIENT_SITE") && <option value="CLIENT_SITE">Client Site</option>}
                                            </select>
                                        </div>
                                        <div className="sm:col-span-2">
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Punch Note (Optional)</label>
                                            <input
                                                type="text"
                                                value={clockNotes}
                                                onChange={(e) => setClockNotes(e.target.value)}
                                                placeholder="e.g. Starting morning sprint review"
                                                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-800"
                                            />
                                        </div>
                                    </div>

                                    {/* Transparent Privacy & Disclosed Geofence Notice */}
                                    <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 space-y-2">
                                        <div className="flex items-start gap-2">
                                            <i className="fa-solid fa-shield-halved text-[#0056cf] mt-0.5"></i>
                                            <p className="leading-relaxed">
                                                {todayData?.policy?.privacy_notice || "Timestamps and selected work mode are recorded only on manual punch events. No covert background tracking is active."}
                                            </p>
                                        </div>
                                        {(todayData?.policy?.geofence_enabled || locationType === "OFFICE") && (
                                            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer pt-1">
                                                <input
                                                    type="checkbox"
                                                    checked={locationConsent}
                                                    onChange={(e) => setLocationConsent(e.target.checked)}
                                                />
                                                <span>
                                                    I consent to a one-time browser location check at punch time
                                                    {todayData?.policy?.geofence_enabled && todayData?.policy?.enforce_geofence_for_office && locationType === "OFFICE"
                                                        ? " (Required for Office clock-in)"
                                                        : " (Optional)"}
                                                </span>
                                            </label>
                                        )}
                                    </div>
                                </div>

                                {/* Today's Punch Activity Log */}
                                <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
                                    <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2">
                                        <i className="fa-solid fa-timeline text-[#2878C7]"></i>
                                        Today&apos;s Activity Log
                                    </h3>

                                    {!todayData?.events || todayData.events.length === 0 ? (
                                        <div className="py-8 text-center text-slate-400 text-xs">
                                            No clock events recorded for today yet. Use the punch button above to begin your shift.
                                        </div>
                                    ) : (
                                        <div className="space-y-3 relative before:absolute before:inset-0 before:left-3 before:w-0.5 before:bg-slate-200">
                                            {todayData.events.map((ev, i) => (
                                                <div key={ev.id || i} className="relative flex items-center gap-3.5 pl-8 text-xs">
                                                    <span className={`absolute left-1.5 w-3.5 h-3.5 rounded-full border-2 border-white shadow-xs ${
                                                        ev.event_type === "CLOCK_IN" ? "bg-emerald-500" :
                                                        ev.event_type === "CLOCK_OUT" ? "bg-rose-500" : "bg-amber-500"
                                                    }`}></span>
                                                    <div className="flex-1 flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 gap-2">
                                                        <div>
                                                            <span className="font-bold text-slate-900 mr-2">{ev.event_type.replace("_", " ")}</span>
                                                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 font-semibold">{ev.location_type}</span>
                                                            {ev.geofence_status && ev.geofence_status !== "NOT_CHECKED" && (
                                                                <span className="ml-1.5 text-[10px] px-2 py-0.5 rounded-md bg-blue-50 text-[#0056cf] font-semibold">
                                                                    {ev.geofence_status.replace("_", " ")}
                                                                </span>
                                                            )}
                                                            {ev.notes && <p className="text-[11px] text-slate-500 mt-0.5 italic">&ldquo;{ev.notes}&rdquo;</p>}
                                                        </div>
                                                        <span className="font-mono text-xs font-bold text-slate-600 shrink-0">
                                                            {new Date(ev.event_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                                                        </span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Right Col: Shift & Metrics Card */}
                            <div className="space-y-6">
                                <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
                                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                                        <i className="fa-solid fa-business-time text-[#2878C7]"></i>
                                        Assigned Shift Details
                                    </h3>

                                    <div className="space-y-2.5 text-xs">
                                        <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100">
                                            <span className="text-[10px] font-bold text-[#0056cf] uppercase block">Shift Name</span>
                                            <span className="font-bold text-slate-900 text-sm">
                                                {todayData?.schedule?.name || "Standard General Shift"}
                                            </span>
                                            <span className="block text-[11px] text-slate-500 mt-0.5">
                                                Mode: {todayData?.schedule?.schedule_type || "FIXED"}
                                            </span>
                                        </div>
                                        <div className="flex justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                            <span className="text-slate-500">Working Hours:</span>
                                            <span className="font-bold text-slate-800">
                                                {todayData?.schedule?.start_time?.slice(0, 5) || "09:00"} — {todayData?.schedule?.end_time?.slice(0, 5) || "18:00"}
                                            </span>
                                        </div>
                                        <div className="flex justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                            <span className="text-slate-500">Arrival Grace Period:</span>
                                            <span className="font-bold text-emerald-700">{todayData?.schedule?.grace_period_minutes ?? 15} mins</span>
                                        </div>
                                        <div className="flex justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                                            <span className="text-slate-500">Allocated Break:</span>
                                            <span className="font-bold text-slate-800">{todayData?.schedule?.break_duration_minutes ?? 60} mins</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => setIsAdjustmentModalOpen(true)}
                                            className="py-2.5 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            <i className="fa-solid fa-file-pen text-[#2878C7]"></i>
                                            <span>Correction</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setIsLeaveModalOpen(true)}
                                            className="py-2.5 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0056cf] font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            <i className="fa-solid fa-calendar-plus"></i>
                                            <span>Apply Leave</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Today Summary Metrics */}
                                <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-3">
                                    <h3 className="text-sm font-bold text-slate-800 mb-2">Today&apos;s Summary</h3>
                                    <div className="grid grid-cols-2 gap-3 text-xs">
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
                                            <span className="text-[10px] text-slate-400 block font-bold uppercase">First Clock In</span>
                                            <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                                                {todayData?.summary?.first_clock_in
                                                    ? new Date(todayData.summary.first_clock_in).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                                                    : "—"}
                                            </span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
                                            <span className="text-[10px] text-slate-400 block font-bold uppercase">Last Clock Out</span>
                                            <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                                                {todayData?.summary?.last_clock_out
                                                    ? new Date(todayData.summary.last_clock_out).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                                                    : "—"}
                                            </span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
                                            <span className="text-[10px] text-slate-400 block font-bold uppercase">Total Break</span>
                                            <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                                                {todayData?.summary?.total_break_minutes || 0} mins
                                            </span>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
                                            <span className="text-[10px] text-slate-400 block font-bold uppercase">Late / Overtime</span>
                                            <span className={`font-bold text-xs mt-1 block ${
                                                (todayData?.summary?.late_minutes || 0) > 0 ? "text-amber-600" :
                                                (todayData?.summary?.overtime_minutes || 0) > 0 ? "text-emerald-600" : "text-slate-600"
                                            }`}>
                                                {todayData?.summary?.late_minutes ? `${todayData.summary.late_minutes}m late` :
                                                 todayData?.summary?.overtime_minutes ? `+${todayData.summary.overtime_minutes}m OT` : "On Track"}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )
                )}

                {/* ════════════ TAB 2: ATT-02 MY ATTENDANCE CALENDAR & LEAVE ══════ */}
                {activeTab === "calendar" && (
                    <div className="space-y-6">
                        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="flex items-center gap-3 flex-wrap">
                                <label className="text-xs font-bold text-slate-500 uppercase">Month:</label>
                                <input
                                    type="month"
                                    value={selectedMonth}
                                    onChange={(e) => setSelectedMonth(e.target.value)}
                                    className="px-3 py-1.5 rounded-xl border border-slate-300 font-bold text-sm text-slate-800 bg-slate-50"
                                />
                                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                                    {[
                                        { id: "calendar", label: "Calendar & Log" },
                                        { id: "corrections", label: `My Corrections (${historyData?.myAdjustments?.length || 0})` },
                                        { id: "leaves", label: `My Leaves (${myLeaves.length})` }
                                    ].map((t) => (
                                        <button
                                            key={t.id}
                                            type="button"
                                            onClick={() => setHistorySubTab(t.id)}
                                            className={`px-3 py-1 rounded-lg cursor-pointer ${
                                                historySubTab === t.id ? "bg-[#17365D] text-white" : "text-slate-600"
                                            }`}
                                        >
                                            {t.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap text-xs">
                                <button
                                    type="button"
                                    onClick={() => setIsAdjustmentModalOpen(true)}
                                    className="px-3.5 py-2 rounded-xl bg-[#2878C7] hover:bg-[#1e63a8] text-white font-bold cursor-pointer flex items-center gap-1.5"
                                >
                                    <i className="fa-solid fa-file-pen"></i>
                                    <span>Request Correction</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsLeaveModalOpen(true)}
                                    className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold cursor-pointer flex items-center gap-1.5"
                                >
                                    <i className="fa-solid fa-calendar-plus"></i>
                                    <span>Apply Leave</span>
                                </button>
                            </div>
                        </div>

                        {/* Monthly KPI Strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-center text-xs">
                            {[
                                { label: "Present", val: historyData?.stats?.presentCount || 0, cls: "text-emerald-700" },
                                { label: "Late", val: historyData?.stats?.lateCount || 0, cls: "text-amber-600" },
                                { label: "Half-Day", val: historyData?.stats?.halfDayCount || 0, cls: "text-blue-600" },
                                { label: "Absent", val: historyData?.stats?.absentCount || 0, cls: "text-rose-600" },
                                { label: "On Leave", val: historyData?.stats?.leaveCount || 0, cls: "text-purple-700" },
                                { label: "Overtime", val: `${historyData?.stats?.overtimeHours || "0.0"}h`, cls: "text-teal-700" },
                                { label: "Total Work", val: `${historyData?.stats?.totalWorkHours || "0.0"}h`, cls: "text-slate-900" }
                            ].map((s) => (
                                <div key={s.label} className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs">
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">{s.label}</span>
                                    <span className={`text-base font-black ${s.cls}`}>{s.val}</span>
                                </div>
                            ))}
                        </div>

                        {loadingHistory ? (
                            <div className="bg-white rounded-2xl p-12 text-center text-slate-400 border border-slate-200">
                                <i className="fa-solid fa-spinner fa-spin text-xl text-[#2878C7]"></i>
                                <p className="text-xs mt-2 font-semibold">Loading calendar &amp; attendance history...</p>
                            </div>
                        ) : historySubTab === "calendar" ? (
                            <>
                                {/* ATT-02 Color-Coded Monthly Calendar Grid */}
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="font-bold text-sm text-slate-900">Attendance Calendar ({selectedMonth})</h3>
                                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                                            {[
                                                { k: "PRESENT", label: "Present" },
                                                { k: "LATE", label: "Late" },
                                                { k: "HALF_DAY", label: "Half-Day" },
                                                { k: "ABSENT", label: "Absent" },
                                                { k: "ON_LEAVE", label: "Leave" },
                                                { k: "HOLIDAY", label: "Holiday" },
                                                { k: "WEEKEND", label: "Weekend" }
                                            ].map((lg) => (
                                                <span key={lg.k} className={`px-2 py-0.5 rounded-full border ${STATUS_BADGE_MAP[lg.k]}`}>
                                                    {lg.label}
                                                </span>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-7 gap-2 text-center">
                                        {DAY_HEADERS.map((dh) => (
                                            <div key={dh} className="text-[10px] font-extrabold uppercase text-slate-400 py-1">{dh}</div>
                                        ))}

                                        {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
                                            <div key={`pad-${idx}`} className="h-20 rounded-xl bg-slate-50/40"></div>
                                        ))}

                                        {(historyData?.calendarDays || []).map((cell) => (
                                            <button
                                                key={cell.date}
                                                type="button"
                                                onClick={() => {
                                                    if (["ABSENT", "LATE", "HALF_DAY"].includes(cell.status)) {
                                                        setAdjustmentForm((p) => ({ ...p, work_date: cell.date }));
                                                        setIsAdjustmentModalOpen(true);
                                                    }
                                                }}
                                                title={cell.holidayName || cell.leaveType || cell.status}
                                                className={`h-20 p-2 rounded-xl border text-left flex flex-col justify-between transition-all ${
                                                    STATUS_BADGE_MAP[cell.status] || "bg-white border-slate-200"
                                                } ${["ABSENT", "LATE", "HALF_DAY"].includes(cell.status) ? "cursor-pointer hover:ring-2 hover:ring-[#2878C7]" : "cursor-default"}`}
                                            >
                                                <span className="text-xs font-black">{cell.day}</span>
                                                <div className="text-[9px] font-bold leading-tight truncate">
                                                    {cell.holidayName ? cell.holidayName :
                                                     cell.summary?.total_work_minutes ? `${(cell.summary.total_work_minutes / 60).toFixed(1)}h (${cell.status})` :
                                                     cell.status.replace("_", " ")}
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Daily Breakdown Table */}
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                    <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                                        <h3 className="font-bold text-sm text-slate-900">Daily Breakdown ({selectedMonth})</h3>
                                        <span className="text-xs text-slate-400">{historyData?.records?.length || 0} logged days</span>
                                    </div>

                                    {!historyData?.records || historyData.records.length === 0 ? (
                                        <div className="p-10 text-center text-slate-400 text-xs">No attendance punch logs recorded for {selectedMonth}.</div>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-left text-xs border-collapse">
                                                <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                                    <tr>
                                                        <th className="px-5 py-3">Date</th>
                                                        <th className="px-4 py-3">Status</th>
                                                        <th className="px-4 py-3">In</th>
                                                        <th className="px-4 py-3">Out</th>
                                                        <th className="px-4 py-3">Work Hrs</th>
                                                        <th className="px-4 py-3">Break</th>
                                                        <th className="px-4 py-3">Late / Early / OT</th>
                                                        <th className="px-4 py-3 text-right">Regularized</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {historyData.records.map((r, i) => (
                                                        <tr key={r.id || i} className="hover:bg-blue-50/40">
                                                            <td className="px-5 py-3 font-bold text-slate-900 whitespace-nowrap">
                                                                {new Date(r.work_date).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
                                                            </td>
                                                            <td className="px-4 py-3">
                                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${STATUS_BADGE_MAP[r.status] || "bg-slate-100"}`}>
                                                                    {r.status}
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-3 font-mono">{r.first_clock_in ? new Date(r.first_clock_in).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</td>
                                                            <td className="px-4 py-3 font-mono">{r.last_clock_out ? new Date(r.last_clock_out).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</td>
                                                            <td className="px-4 py-3 font-bold">{(Number(r.total_work_minutes || 0) / 60).toFixed(1)}h</td>
                                                            <td className="px-4 py-3 text-slate-500">{r.total_break_minutes || 0}m</td>
                                                            <td className="px-4 py-3 text-[11px] space-x-2">
                                                                {r.late_minutes > 0 && <span className="text-amber-600 font-semibold">+{r.late_minutes}m late</span>}
                                                                {r.early_exit_minutes > 0 && <span className="text-orange-600 font-semibold">-{r.early_exit_minutes}m early</span>}
                                                                {r.overtime_minutes > 0 && <span className="text-emerald-600 font-semibold">+{r.overtime_minutes}m OT</span>}
                                                                {!r.late_minutes && !r.early_exit_minutes && !r.overtime_minutes && <span className="text-slate-400">None</span>}
                                                            </td>
                                                            <td className="px-4 py-3 text-right">
                                                                {r.is_regularized ? <span className="text-emerald-700 font-bold text-[10px] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">Regularized</span> : "—"}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            </>
                        ) : historySubTab === "corrections" ? (
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                <div className="px-6 py-4 border-b border-slate-100">
                                    <h3 className="font-bold text-sm text-slate-900">My Attendance Correction Requests</h3>
                                </div>
                                {!historyData?.myAdjustments || historyData.myAdjustments.length === 0 ? (
                                    <div className="p-10 text-center text-slate-400 text-xs">You have not submitted any correction requests yet.</div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs border-collapse">
                                            <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                                <tr>
                                                    <th className="px-4 py-3">Work Date</th>
                                                    <th className="px-4 py-3">Requested Time</th>
                                                    <th className="px-4 py-3">Reason</th>
                                                    <th className="px-4 py-3">Status</th>
                                                    <th className="px-4 py-3">Reviewer Note</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {historyData.myAdjustments.map((adj) => (
                                                    <tr key={adj.id} className="hover:bg-slate-50">
                                                        <td className="px-4 py-3 font-bold">{new Date(adj.work_date).toLocaleDateString()}</td>
                                                        <td className="px-4 py-3 font-mono">{adj.requested_clock_in?.slice(0, 5)} — {adj.requested_clock_out?.slice(0, 5)}</td>
                                                        <td className="px-4 py-3 text-slate-600">{adj.reason}</td>
                                                        <td className="px-4 py-3">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                adj.status === "PENDING" ? "bg-amber-100 text-amber-800" :
                                                                adj.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                                            }`}>
                                                                {adj.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-slate-500">
                                                            {adj.reviewer_comment || (adj.reviewer_name ? `Reviewed by ${adj.reviewer_name}` : "—")}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                <div className="px-6 py-4 border-b border-slate-100">
                                    <h3 className="font-bold text-sm text-slate-900">My Leave &amp; Time-Off Requests</h3>
                                </div>
                                {myLeaves.length === 0 ? (
                                    <div className="p-10 text-center text-slate-400 text-xs">No leave requests submitted yet.</div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left text-xs border-collapse">
                                            <thead className="org-themed-thead bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                                                <tr>
                                                    <th className="px-4 py-3">Type</th>
                                                    <th className="px-4 py-3">Period</th>
                                                    <th className="px-4 py-3">Days</th>
                                                    <th className="px-4 py-3">Reason</th>
                                                    <th className="px-4 py-3">Status</th>
                                                    <th className="px-4 py-3">Reviewer Note</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {myLeaves.map((lv) => (
                                                    <tr key={lv.id} className="hover:bg-slate-50">
                                                        <td className="px-4 py-3 font-bold text-[#17365D]">{lv.leave_type}</td>
                                                        <td className="px-4 py-3 whitespace-nowrap">{new Date(lv.start_date).toLocaleDateString()} &rarr; {new Date(lv.end_date).toLocaleDateString()}</td>
                                                        <td className="px-4 py-3 font-bold">{lv.total_days}</td>
                                                        <td className="px-4 py-3 text-slate-600">{lv.reason}</td>
                                                        <td className="px-4 py-3">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                lv.status === "PENDING" ? "bg-amber-100 text-amber-800" :
                                                                lv.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                                            }`}>
                                                                {lv.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-slate-500">{lv.reviewer_comment || (lv.reviewer_name ? `Reviewed by ${lv.reviewer_name}` : "—")}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* ════════════ TAB 3: ATT-03 ATTENDANCE ADMIN & SHIFTS ══════════ */}
                {activeTab === "admin" && canManageAttendance && (
                    <AttendanceAdminPanel
                        currentUser={user}
                        departments={departments}
                        preventSelfApproval={preventSelfApproval}
                    />
                )}
            </div>

            {/* ── MODAL: REQUEST ATTENDANCE REGULARIZATION ─────────────────────── */}
            {isAdjustmentModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 p-6 space-y-4 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                                <i className="fa-solid fa-file-pen text-[#2878C7]"></i>
                                Request Attendance Regularization
                            </h3>
                            <button type="button" onClick={() => setIsAdjustmentModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark text-lg"></i>
                            </button>
                        </div>

                        <form onSubmit={handleSubmitAdjustment} className="space-y-3.5">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Work Date *</label>
                                <input
                                    type="date"
                                    required
                                    value={adjustmentForm.work_date}
                                    onChange={(e) => setAdjustmentForm((p) => ({ ...p, work_date: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Requested In *</label>
                                    <input
                                        type="time"
                                        required
                                        value={adjustmentForm.requested_clock_in}
                                        onChange={(e) => setAdjustmentForm((p) => ({ ...p, requested_clock_in: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Requested Out *</label>
                                    <input
                                        type="time"
                                        required
                                        value={adjustmentForm.requested_clock_out}
                                        onChange={(e) => setAdjustmentForm((p) => ({ ...p, requested_clock_out: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Reason / Justification *</label>
                                <textarea
                                    required
                                    rows={3}
                                    value={adjustmentForm.reason}
                                    onChange={(e) => setAdjustmentForm((p) => ({ ...p, reason: e.target.value }))}
                                    placeholder="e.g. Missed punch during client visit..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                />
                            </div>
                            <div className="pt-2 flex justify-end gap-2">
                                <button type="button" onClick={() => setIsAdjustmentModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer">Cancel</button>
                                <button type="submit" disabled={submittingAdjustment} className="px-4 py-2 rounded-xl bg-[#2878C7] text-white font-bold cursor-pointer disabled:opacity-50">
                                    {submittingAdjustment ? "Submitting..." : "Submit Correction Request"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── MODAL: APPLY FOR LEAVE / TIME-OFF ────────────────────────────── */}
            {isLeaveModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full border border-slate-200 p-6 space-y-4 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                                <i className="fa-solid fa-calendar-plus text-purple-600"></i>
                                Apply for Leave / Time Off
                            </h3>
                            <button type="button" onClick={() => setIsLeaveModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                                <i className="fa-solid fa-xmark text-lg"></i>
                            </button>
                        </div>

                        <form onSubmit={handleSubmitLeave} className="space-y-3.5">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Leave Type *</label>
                                <select
                                    value={leaveForm.leave_type}
                                    onChange={(e) => setLeaveForm((p) => ({ ...p, leave_type: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                                >
                                    <option value="CASUAL">Casual Leave</option>
                                    <option value="SICK">Sick / Medical Leave</option>
                                    <option value="ANNUAL">Annual / Privilege Leave</option>
                                    <option value="COMP_OFF">Compensatory Off</option>
                                    <option value="UNPAID">Unpaid Leave</option>
                                </select>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Start Date *</label>
                                    <input
                                        type="date"
                                        required
                                        value={leaveForm.start_date}
                                        onChange={(e) => setLeaveForm((p) => ({ ...p, start_date: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">End Date *</label>
                                    <input
                                        type="date"
                                        required
                                        value={leaveForm.end_date}
                                        onChange={(e) => setLeaveForm((p) => ({ ...p, end_date: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Reason *</label>
                                <textarea
                                    required
                                    rows={3}
                                    value={leaveForm.reason}
                                    onChange={(e) => setLeaveForm((p) => ({ ...p, reason: e.target.value }))}
                                    placeholder="Briefly describe your leave reason..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                                />
                            </div>
                            <div className="pt-2 flex justify-end gap-2">
                                <button type="button" onClick={() => setIsLeaveModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer">Cancel</button>
                                <button type="submit" disabled={submittingLeave} className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold cursor-pointer disabled:opacity-50">
                                    {submittingLeave ? "Submitting..." : "Submit Leave Request"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
