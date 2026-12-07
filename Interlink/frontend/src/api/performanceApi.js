import { apiClient } from "./authApi";

// Metadata & Dashboard
export const getPerformanceMeta = () => apiClient.get("/performance/meta");
export const getPerformanceDashboard = () => apiClient.get("/performance/dashboard");

// 1:1 Check-ins
export const listOneOnOneCheckins = (params = {}) => apiClient.get("/performance/checkins", { params });
export const createOneOnOneCheckin = (data) => apiClient.post("/performance/checkins", data);
export const updateOneOnOneCheckin = (id, data) => apiClient.put(`/performance/checkins/${id}`, data);

// KPI Library & Operational Sync
export const listKpis = (params = {}) => apiClient.get("/performance/kpis", { params });
export const createKpi = (data) => apiClient.post("/performance/kpis", data);
export const updateKpi = (id, data) => apiClient.put(`/performance/kpis/${id}`, data);
export const deleteKpi = (id) => apiClient.delete(`/performance/kpis/${id}`);
export const syncOperationalKpis = () => apiClient.post("/performance/kpis/sync");

// Goals & OKRs
export const listGoals = (params = {}) => apiClient.get("/performance/goals", { params });
export const createGoal = (data) => apiClient.post("/performance/goals", data);
export const updateGoal = (id, data) => apiClient.put(`/performance/goals/${id}`, data);
export const deleteGoal = (id) => apiClient.delete(`/performance/goals/${id}`);
export const getGoalCheckins = (id) => apiClient.get(`/performance/goals/${id}/checkins`);
export const addGoalCheckin = (id, data) => apiClient.post(`/performance/goals/${id}/checkins`, data);

// Policies, Templates & Review Cycles
export const getPerformancePolicy = () => apiClient.get("/performance/policies");
export const updatePerformancePolicy = (data) => apiClient.put("/performance/policies", data);
export const runRetentionSweep = () => apiClient.post("/performance/policies/retention-sweep");

export const listReviewTemplates = () => apiClient.get("/performance/templates");
export const createReviewTemplate = (data) => apiClient.post("/performance/templates", data);
export const updateReviewTemplate = (id, data) => apiClient.put(`/performance/templates/${id}`, data);

export const listReviewCycles = () => apiClient.get("/performance/cycles");
export const createReviewCycle = (data) => apiClient.post("/performance/cycles", data);
export const updateReviewCycle = (id, data) => apiClient.put(`/performance/cycles/${id}`, data);
export const launchReviewCycle = (id) => apiClient.post(`/performance/cycles/${id}/launch`);
export const releaseReviewCycle = (id) => apiClient.post(`/performance/cycles/${id}/release`);

// Reviews: Self-Assessment, Manager Review, Calibration & Acknowledgement
export const listMyReviews = () => apiClient.get("/performance/reviews/my");
export const listTeamReviews = (params = {}) => apiClient.get("/performance/reviews/team", { params });
export const getReviewDetail = (id) => apiClient.get(`/performance/reviews/${id}`);
export const saveSelfAssessment = (id, data) => apiClient.put(`/performance/reviews/${id}/self`, data);
export const saveManagerReview = (id, data) => apiClient.put(`/performance/reviews/${id}/manager`, data);
export const calibrateReview = (id, data) => apiClient.put(`/performance/reviews/${id}/calibrate`, data);
export const acknowledgeReview = (id, comment = "") => apiClient.post(`/performance/reviews/${id}/acknowledge`, { comment });

// Peer & Continuous Feedback
export const listFeedbackRequests = () => apiClient.get("/performance/feedback/requests");
export const createFeedbackRequest = (data) => apiClient.post("/performance/feedback/requests", data);
export const submitFeedbackRequest = (id, data) => apiClient.post(`/performance/feedback/requests/${id}/submit`, data);
export const declineFeedbackRequest = (id) => apiClient.post(`/performance/feedback/requests/${id}/decline`);
export const createContinuousFeedback = (data) => apiClient.post("/performance/feedback/continuous", data);
export const getFeedbackHistory = (params = {}) => apiClient.get("/performance/feedback/history", { params });

// Competencies, Skills Profile & Development Plans
export const listCompetencies = () => apiClient.get("/performance/competencies");
export const createCompetency = (data) => apiClient.post("/performance/competencies", data);
export const getUserSkills = (userId = null) => apiClient.get(userId ? `/performance/skills/${userId}` : "/performance/skills");
export const upsertUserSkills = (userId, skills) =>
    apiClient.put(userId ? `/performance/skills/${userId}` : "/performance/skills", { skills });

export const listDevelopmentPlans = (userId = null) =>
    apiClient.get(userId ? `/performance/development-plans/${userId}` : "/performance/development-plans");
export const createDevelopmentPlan = (data) => apiClient.post("/performance/development-plans", data);
export const updateDevelopmentPlan = (id, data) => apiClient.put(`/performance/development-plans/${id}`, data);
export const addLearningGoal = (planId, data) => apiClient.post(`/performance/development-plans/${planId}/learning-goals`, data);
export const updateLearningGoal = (goalId, data) => apiClient.put(`/performance/learning-goals/${goalId}`, data);
export const deleteLearningGoal = (goalId) => apiClient.delete(`/performance/learning-goals/${goalId}`);

// Reports & Exports
export const getPerformanceReportsSummary = (params = {}) => apiClient.get("/performance/reports/summary", { params });
export const exportPerformanceReport = (params = {}) =>
    apiClient.get("/performance/reports/export", { params, responseType: "blob" });
