const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { env } = require("../config/env");

const json429 = (message) => (req, res) => res.status(429).json({ error: message });

// Admin / auth API – generous, just a safety net against runaway clients.
const apiLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  max: env.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429("Too many requests, slow down.")
});

// Public submission endpoint – per IP. This is the endpoint under attack.
const submissionIpLimiter = rateLimit({
  windowMs: env.submissionRateWindowMs,
  max: env.submissionRateMaxPerIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: json429("Rate limit exceeded for your IP. Try again shortly.")
});

// Public submission endpoint – per widget (across all IPs), so one targeted
// widget can't be flooded even from a botnet without tripping this.
const submissionWidgetLimiter = rateLimit({
  windowMs: env.submissionRateWindowMs,
  max: env.submissionRateMaxPerWidget,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `widget:${req.params.widgetId || "unknown"}`,
  handler: json429("This widget is receiving too many submissions right now.")
});

// Keep a reference to ipKeyGenerator so a future custom keyGenerator that
// includes the IP stays IPv6-safe (express-rate-limit v8 requirement).
void ipKeyGenerator;

module.exports = { apiLimiter, submissionIpLimiter, submissionWidgetLimiter };
