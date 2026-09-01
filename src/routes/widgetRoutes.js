const express = require("express");
const cors = require("cors");
const asyncHandler = require("../middleware/asyncHandler");
const validateUuidParam = require("../middleware/validateUuidParam");
const { requireAuth } = require("../middleware/auth");
const { apiLimiter } = require("../middleware/rateLimiters");
const { env } = require("../config/env");
const widgetController = require("../controllers/widgetController");
const deliveryController = require("../controllers/deliveryController");

const router = express.Router();

// --- Public: widget config for the embed loader. Any origin, cached. ---
// Declared before the auth barrier so it stays unauthenticated, with its own
// wide-open CORS (this must not be shadowed by the admin CORS policy).
const publicCors = cors({ origin: "*", methods: ["GET", "OPTIONS"] });
router.options("/:id/config", publicCors);
router.get(
  "/:id/config",
  publicCors,
  validateUuidParam("id"),
  asyncHandler(deliveryController.config)
);

// --- Everything below is authenticated, rate-limited and tenant-scoped ---
router.use(cors({ origin: env.corsAllowedOrigins }));
router.use(apiLimiter);
router.use(requireAuth);

router.get("/", asyncHandler(widgetController.list));
router.post("/", asyncHandler(widgetController.create));
router.get("/:id", validateUuidParam("id"), asyncHandler(widgetController.getOne));
router.put("/:id", validateUuidParam("id"), asyncHandler(widgetController.update));
router.delete("/:id", validateUuidParam("id"), asyncHandler(widgetController.remove));
router.get("/:id/snippet", validateUuidParam("id"), asyncHandler(widgetController.snippet));

module.exports = router;
