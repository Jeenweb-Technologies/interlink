const express = require("express");
const router = express.Router();
const calendarController = require("../controllers/calendarController.js");
const { verifyToken, verifyPermission } = require("../middleware/authMiddleware.js");

// Apply verifyToken to all calendar routes
router.use(verifyToken);

// Feed & Availability
router.get("/feed", verifyPermission("calendar", "read"), calendarController.getCalendarFeed);
router.post("/availability", verifyPermission("calendar", "read"), calendarController.checkAvailability);

// Calendars management
router.get("/calendars", verifyPermission("calendar", "read"), calendarController.getCalendars);
router.post("/calendars", verifyPermission("calendar", "write"), calendarController.createCalendar);
router.put("/calendars/:id", verifyPermission("calendar", "update"), calendarController.updateCalendar);
router.delete("/calendars/:id", verifyPermission("calendar", "delete"), calendarController.deleteCalendar);

// Calendar sharing
router.get("/calendars/:id/shares", verifyPermission("calendar", "read"), calendarController.getShares);
router.post("/calendars/:id/shares", verifyPermission("calendar", "write"), calendarController.addShare);
router.delete("/calendars/:id/shares/:shareId", verifyPermission("calendar", "delete"), calendarController.removeShare);

// Events management
router.post("/events", verifyPermission("calendar", "write"), calendarController.createEvent);
router.get("/events/:id", verifyPermission("calendar", "read"), calendarController.getEventById);
router.put("/events/:id", verifyPermission("calendar", "update"), calendarController.updateEvent);
router.delete("/events/:id", verifyPermission("calendar", "delete"), calendarController.deleteEvent);
router.post("/events/:id/rsvp", verifyPermission("calendar", "read"), calendarController.respondRSVP);

module.exports = router;
