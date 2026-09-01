const express = require("express");
const cors = require("cors");
const asyncHandler = require("../middleware/asyncHandler");
const validateUuidParam = require("../middleware/validateUuidParam");
const {
  submissionIpLimiter,
  submissionWidgetLimiter
} = require("../middleware/rateLimiters");
const submissionController = require("../controllers/submissionController");

// Public submission endpoint. This is "the entire internet" – any origin,
// CORS + preflight, rate limited per IP AND per widget, validated hard.
const router = express.Router();

router.use(cors({ origin: "*", methods: ["POST", "OPTIONS"], allowedHeaders: ["Content-Type", "Idempotency-Key"] }));

router.post(
  "/:widgetId",
  validateUuidParam("widgetId"),
  submissionIpLimiter,
  submissionWidgetLimiter,
  asyncHandler(submissionController.submit)
);

module.exports = router;
