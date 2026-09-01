const express = require("express");
const asyncHandler = require("../middleware/asyncHandler");
const { apiLimiter } = require("../middleware/rateLimiters");
const authController = require("../controllers/authController");

const router = express.Router();

router.post("/register", apiLimiter, asyncHandler(authController.register));
router.post("/login", apiLimiter, asyncHandler(authController.login));

module.exports = router;
