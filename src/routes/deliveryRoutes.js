const express = require("express");
const cors = require("cors");
const asyncHandler = require("../middleware/asyncHandler");
const deliveryController = require("../controllers/deliveryController");

// Public JS bundle delivery. Any origin, cacheable.
//   GET /widget.js         - unversioned convenience URL (short cache)
//   GET /widget.v<N>.js    - versioned bundle (immutable, cache forever)
const router = express.Router();

const publicCors = cors({ origin: "*", methods: ["GET", "OPTIONS"] });

router.get("/widget.js", publicCors, asyncHandler(deliveryController.serveBundle));
router.get("/widget.v:version.js", publicCors, asyncHandler(deliveryController.serveBundle));

module.exports = router;
