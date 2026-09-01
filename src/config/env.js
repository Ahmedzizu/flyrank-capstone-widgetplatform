// Central place to read + normalise environment configuration.
// Keeps `process.env.*` string parsing out of the rest of the codebase.

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function list(value, fallback) {
  if (!value) return fallback;
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: num(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "24h",

  publicBaseUrl: (process.env.PUBLIC_BASE_URL || "http://localhost:3000").replace(/\/+$/, ""),
  corsAllowedOrigins: list(process.env.CORS_ALLOWED_ORIGINS, [
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://localhost:5500"
  ]),

  widgetBundleVersion: num(process.env.WIDGET_BUNDLE_VERSION, 1),

  // Admin / auth API limiter
  rateLimitWindowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMax: num(process.env.RATE_LIMIT_MAX, 300),

  // Public submission limiter (tighter – this is the abused endpoint)
  submissionRateWindowMs: num(process.env.SUBMISSION_RATE_LIMIT_WINDOW_MS, 60 * 1000),
  submissionRateMaxPerIp: num(process.env.SUBMISSION_RATE_LIMIT_MAX_IP, 10),
  submissionRateMaxPerWidget: num(process.env.SUBMISSION_RATE_LIMIT_MAX_WIDGET, 60),

  // Geo enrichment. mode: real | mock_ok | mock_down
  geoProviderAMode: process.env.GEO_PROVIDER_A_MODE || "real",
  geoProviderBMode: process.env.GEO_PROVIDER_B_MODE || "real",
  geoTimeoutMs: num(process.env.GEO_TIMEOUT_MS, 2500),

  // Side effect. mode: log | webhook | fail
  emailMode: process.env.EMAIL_MODE || "log",
  emailWebhookUrl: process.env.EMAIL_WEBHOOK_URL || "",

  maxJsonBytes: process.env.MAX_JSON_BYTES || "16kb"
};

function assertRequiredForServer() {
  const missing = [];
  if (!env.databaseUrl) missing.push("DATABASE_URL");
  if (!env.jwtSecret) missing.push("JWT_SECRET");
  if (missing.length) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. ` +
        "Copy .env.example to .env and fill them in."
    );
  }
}

module.exports = { env, assertRequiredForServer };
