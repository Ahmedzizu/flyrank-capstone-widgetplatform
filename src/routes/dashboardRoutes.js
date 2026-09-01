const express = require("express");
const asyncHandler = require("../middleware/asyncHandler");
const validateUuidParam = require("../middleware/validateUuidParam");
const { requireAuth } = require("../middleware/auth");
const dashboardController = require("../controllers/dashboardController");

const router = express.Router();

router.use(requireAuth);

router.get("/stats", asyncHandler(dashboardController.stats));
router.get("/submissions", asyncHandler(dashboardController.allSubmissions));
router.get(
  "/widgets/:widgetId/submissions",
  validateUuidParam("widgetId"),
  asyncHandler(dashboardController.widgetSubmissions)
);

module.exports = router;
