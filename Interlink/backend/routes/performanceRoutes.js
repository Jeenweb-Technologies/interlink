const express = require("express");
const router = express.Router();
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");
const ctrl = require("../controllers/performanceController.js");

router.use(verifyToken);

// Metadata & Dashboard
router.get("/meta", verifyPermission("performance", "read"), ctrl.getMeta);
router.get("/dashboard", verifyPermission("performance", "read"), ctrl.getDashboard);

// 1:1 Check-ins
router.get("/checkins", verifyPermission("performance", "read"), ctrl.listCheckins);
router.post("/checkins", verifyPermission("performance", "write"), ctrl.createCheckin);
router.put("/checkins/:id", verifyPermission("performance", "update"), ctrl.updateCheckin);

// KPI Library & Operational Sync
router.get("/kpis", verifyPermission("performance", "read"), ctrl.listKpis);
router.post("/kpis", verifyPermission("performance_admin", "write"), ctrl.createKpi);
router.put("/kpis/:id", verifyPermission("performance_admin", "update"), ctrl.updateKpi);
router.delete("/kpis/:id", verifyPermission("performance_admin", "delete"), ctrl.deleteKpi);
router.post("/kpis/sync", verifyPermission("performance", "update"), ctrl.syncKpiGoals);

// Goals & OKRs
router.get("/goals", verifyPermission("performance", "read"), ctrl.listGoals);
router.post("/goals", verifyPermission("performance", "write"), ctrl.createGoal);
router.put("/goals/:id", verifyPermission("performance", "update"), ctrl.updateGoal);
router.delete("/goals/:id", verifyPermission("performance", "update"), ctrl.deleteGoal);
router.get("/goals/:id/checkins", verifyPermission("performance", "read"), ctrl.getGoalCheckins);
router.post("/goals/:id/checkins", verifyPermission("performance", "write"), ctrl.addGoalCheckin);

// Policies, Templates & Review Cycles (Governance & Setup)
router.get("/policies", verifyPermission("performance", "read"), ctrl.getPolicy);
router.put("/policies", verifyPermission("performance_admin", "update"), ctrl.updatePolicy);
router.post("/policies/retention-sweep", verifyPermission("performance_admin", "update"), ctrl.runRetentionNow);

router.get("/templates", verifyPermission("performance", "read"), ctrl.listTemplates);
router.post("/templates", verifyPermission("performance_admin", "write"), ctrl.createTemplate);
router.put("/templates/:id", verifyPermission("performance_admin", "update"), ctrl.updateTemplate);

router.get("/cycles", verifyPermission("performance", "read"), ctrl.listCycles);
router.post("/cycles", verifyPermission("performance_admin", "write"), ctrl.createCycle);
router.put("/cycles/:id", verifyPermission("performance_admin", "update"), ctrl.updateCycle);
router.post("/cycles/:id/launch", verifyPermission("performance_admin", "update"), ctrl.launchCycle);
router.post("/cycles/:id/release", verifyPermission("performance_admin", "update"), ctrl.releaseCycle);

// Reviews: Self-Assessment, Manager Review, Calibration & Acknowledgement
router.get("/reviews/my", verifyPermission("performance", "read"), ctrl.listMyReviews);
router.get("/reviews/team", verifyPermission("performance_reviews", "read"), ctrl.listTeamReviews);
router.get("/reviews/:id", verifyPermission("performance", "read"), ctrl.getReviewDetail);
router.put("/reviews/:id/self", verifyPermission("performance", "update"), ctrl.saveSelfAssessment);
router.put("/reviews/:id/manager", verifyPermission("performance_reviews", "update"), ctrl.saveManagerReview);
router.put("/reviews/:id/calibrate", verifyPermission("performance_admin", "update"), ctrl.calibrateReview);
router.post("/reviews/:id/acknowledge", verifyPermission("performance", "update"), ctrl.acknowledgeReview);

// Peer & Continuous Feedback
router.get("/feedback/requests", verifyPermission("performance", "read"), ctrl.listFeedbackRequests);
router.post("/feedback/requests", verifyPermission("performance", "write"), ctrl.createFeedbackRequest);
router.post("/feedback/requests/:id/submit", verifyPermission("performance", "write"), ctrl.submitFeedbackRequest);
router.post("/feedback/requests/:id/decline", verifyPermission("performance", "update"), ctrl.declineFeedbackRequest);
router.post("/feedback/continuous", verifyPermission("performance", "write"), ctrl.createContinuousFeedback);
router.get("/feedback/history", verifyPermission("performance", "read"), ctrl.getFeedbackHistory);

// Competencies, Skills Profile & Development Plans
router.get("/competencies", verifyPermission("performance", "read"), ctrl.listCompetencies);
router.post("/competencies", verifyPermission("performance_admin", "write"), ctrl.createCompetency);
router.get("/skills", verifyPermission("performance", "read"), ctrl.getUserSkills);
router.get("/skills/:userId", verifyPermission("performance", "read"), ctrl.getUserSkills);
router.put("/skills", verifyPermission("performance", "update"), ctrl.upsertUserSkills);
router.put("/skills/:userId", verifyPermission("performance", "update"), ctrl.upsertUserSkills);

router.get("/development-plans", verifyPermission("performance", "read"), ctrl.listDevelopmentPlans);
router.get("/development-plans/:userId", verifyPermission("performance", "read"), ctrl.listDevelopmentPlans);
router.post("/development-plans", verifyPermission("performance", "write"), ctrl.createDevelopmentPlan);
router.put("/development-plans/:id", verifyPermission("performance", "update"), ctrl.updateDevelopmentPlan);
router.post("/development-plans/:id/learning-goals", verifyPermission("performance", "write"), ctrl.addLearningGoal);
router.put("/learning-goals/:goalId", verifyPermission("performance", "update"), ctrl.updateLearningGoal);
router.delete("/learning-goals/:goalId", verifyPermission("performance", "update"), ctrl.deleteLearningGoal);

// Reports & Exports
router.get("/reports/summary", verifyPermission("performance_reports", "read"), ctrl.getReportsSummary);
router.get("/reports/export", verifyPermission("performance_reports", "read"), ctrl.exportReport);

module.exports = router;
