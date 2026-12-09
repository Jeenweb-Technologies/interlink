import apiClient from "./authApi";

// ── Attendance Capabilities & Real-Time Clocking ───────────────────────────

export const getAttendanceCapabilities = async () => {
    return apiClient.get("/attendance/capabilities");
};

export const recordClockEvent = async (eventData) => {
    return apiClient.post("/attendance/clock", eventData);
};

export const getTodayAttendance = async () => {
    return apiClient.get("/attendance/today");
};

export const getAttendanceHistory = async (params = {}) => {
    return apiClient.get("/attendance/history", { params });
};

// ── Regularization & Adjustments ───────────────────────────────────────────

export const requestAttendanceAdjustment = async (data) => {
    return apiClient.post("/attendance/adjustments", data);
};

export const getAttendanceAdjustments = async (params = {}) => {
    return apiClient.get("/attendance/adjustments", { params });
};

export const reviewAttendanceAdjustment = async (id, data) => {
    return apiClient.patch(`/attendance/adjustments/${id}`, data);
};

// ── Leave / Time-Off Requests ──────────────────────────────────────────────

export const createLeaveRequest = async (data) => {
    return apiClient.post("/attendance/leaves", data);
};

export const getLeaveRequests = async (params = {}) => {
    return apiClient.get("/attendance/leaves", { params });
};

export const reviewLeaveRequest = async (id, data) => {
    return apiClient.patch(`/attendance/leaves/${id}`, data);
};

// ── Holidays & Disclosed Attendance Policy ─────────────────────────────────

export const getHolidays = async (params = {}) => {
    return apiClient.get("/attendance/holidays", { params });
};

export const createHoliday = async (data) => {
    return apiClient.post("/attendance/holidays", data);
};

export const deleteHoliday = async (id) => {
    return apiClient.delete(`/attendance/holidays/${id}`);
};

export const getAttendancePolicy = async () => {
    return apiClient.get("/attendance/policy");
};

export const updateAttendancePolicy = async (data) => {
    return apiClient.put("/attendance/policy", data);
};

// ── Manager Team Board, Work Schedules & Assignments ───────────────────────

export const getTeamAttendanceBoard = async (params = {}) => {
    return apiClient.get("/attendance/team-board", { params });
};

export const getWorkSchedules = async () => {
    return apiClient.get("/attendance/schedules");
};

export const createWorkSchedule = async (data) => {
    return apiClient.post("/attendance/schedules", data);
};

export const updateWorkSchedule = async (id, data) => {
    return apiClient.put(`/attendance/schedules/${id}`, data);
};

export const deleteWorkSchedule = async (id) => {
    return apiClient.delete(`/attendance/schedules/${id}`);
};

export const getScheduleAssignments = async (params = {}) => {
    return apiClient.get("/attendance/schedule-assignments", { params });
};

export const assignUserSchedule = async (data) => {
    return apiClient.post("/attendance/schedule-assignments", data);
};

export const removeScheduleAssignment = async (id) => {
    return apiClient.delete(`/attendance/schedule-assignments/${id}`);
};

// ── Anomaly & Overtime Reports ─────────────────────────────────────────────

export const getAnomalyReport = async (params = {}) => {
    return apiClient.get("/attendance/anomalies", { params });
};

export const exportAnomalyReportCsv = async (params = {}) => {
    return apiClient.get("/attendance/anomalies/export", { params, responseType: "blob" });
};
