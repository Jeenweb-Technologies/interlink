const express = require("express");
const router = express.Router();
const { verifyToken } = require("../middleware/authMiddleware.js");
const {
    getKbHome,
    searchKbArticles,
    suggestKbArticles,
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    getCollections,
    createCollection,
    updateCollection,
    deleteCollection,
    getTemplates,
    createTemplate,
    getArticles,
    getArticleById,
    getArticleCard,
    createArticle,
    updateArticle,
    archiveArticle,
    restoreArticle,
    deleteArticle,
    getArticleVersionDetail,
    restoreArticleVersion,
    submitArticleForReview,
    getReviewQueue,
    getReviewDiffAndComments,
    approveReviewRequest,
    requestReviewChanges,
    addReviewComment,
    resolveReviewComment,
    submitArticleFeedback,
    resolveFeedbackItem,
    getStaleAlerts,
    snoozeStaleAlert,
    resolveStaleAlert,
    triggerStaleScan,
    shareArticleLink,
    shareArticleEmail
} = require("../controllers/knowledgeBaseController.js");

router.use(verifyToken);

// Home, Search & Contextual Suggestions
router.get("/home", getKbHome);
router.get("/search", searchKbArticles);
router.get("/suggestions", suggestKbArticles);

// Categories
router.get("/categories", getCategories);
router.post("/categories", createCategory);
router.put("/categories/:id", updateCategory);
router.delete("/categories/:id", deleteCategory);

// Collections
router.get("/collections", getCollections);
router.post("/collections", createCollection);
router.put("/collections/:id", updateCollection);
router.delete("/collections/:id", deleteCollection);

// Templates
router.get("/templates", getTemplates);
router.post("/templates", createTemplate);

// Review Queue & Comments
router.get("/reviews", getReviewQueue);
router.get("/reviews/:reviewId", getReviewDiffAndComments);
router.post("/reviews/:reviewId/approve", approveReviewRequest);
router.post("/reviews/:reviewId/request-changes", requestReviewChanges);
router.post("/reviews/:reviewId/comments", addReviewComment);
router.patch("/reviews/comments/:commentId/resolve", resolveReviewComment);

// Stale Content Alerts & Feedback Resolution
router.get("/stale-alerts", getStaleAlerts);
router.post("/stale-alerts/scan", triggerStaleScan);
router.post("/stale-alerts/:id/snooze", snoozeStaleAlert);
router.post("/stale-alerts/:id/resolve", resolveStaleAlert);
router.patch("/feedback/:feedbackId/resolve", resolveFeedbackItem);

// Articles, Versions, Feedback & Sharing
router.get("/articles", getArticles);
router.post("/articles", createArticle);
router.get("/articles/:id", getArticleById);
router.get("/articles/:id/card", getArticleCard);
router.put("/articles/:id", updateArticle);
router.delete("/articles/:id", deleteArticle);
router.post("/articles/:id/archive", archiveArticle);
router.post("/articles/:id/restore", restoreArticle);
router.post("/articles/:id/submit-review", submitArticleForReview);
router.get("/articles/:id/versions/:versionNumber", getArticleVersionDetail);
router.post("/articles/:id/versions/:versionNumber/restore", restoreArticleVersion);
router.post("/articles/:id/feedback", submitArticleFeedback);
router.post("/articles/:id/share-link", shareArticleLink);
router.post("/articles/:id/email-share", shareArticleEmail);

module.exports = router;
