const express = require("express");
const cors = require("cors");

const { env } = require("./config/env");
const { apiLimiter } = require("./middleware/rateLimiters");
const { notFound, errorHandler } = require("./middleware/errorHandler");

const authRoutes = require("./routes/authRoutes");
const widgetRoutes = require("./routes/widgetRoutes");
const deliveryRoutes = require("./routes/deliveryRoutes");
const submissionRoutes = require("./routes/submissionRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");

function createApp() {
  const app = express();

  // Needed so express-rate-limit / req.ip see the real client behind Docker.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  // Small body cap: anything bigger is rejected as 413 by the error handler.
  app.use(express.json({ limit: env.maxJsonBytes }));

  app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok", service: "widgetplatform-api" });
  });

  // --- Public surface (each router owns its any-origin CORS) ---
  app.use("/", deliveryRoutes); // GET /widget.js, /widget.v<N>.js
  app.use("/submissions", submissionRoutes); // POST /submissions/:widgetId
  app.use("/widgets", widgetRoutes); // GET /widgets/:id/config is public; the rest is authed

  // --- Authenticated surface ---
  app.use("/auth", cors({ origin: env.corsAllowedOrigins }), authRoutes);
  app.use("/dashboard", cors({ origin: env.corsAllowedOrigins }), apiLimiter, dashboardRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
