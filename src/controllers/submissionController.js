const widgetModel = require("../models/widgetModel");
const submissionModel = require("../models/submissionModel");
const idempotencyModel = require("../models/idempotencyModel");
const geoService = require("../services/geoService");
const spamService = require("../services/spamService");
const emailService = require("../services/emailService");
const jobQueue = require("../services/jobQueue");
const { validateSubmission } = require("../services/validation");

function clientIp(req) {
  // `trust proxy` is set on the app, so req.ip already unwraps X-Forwarded-For.
  return (req.ip || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
}

// POST /submissions/:widgetId   (public, CORS, rate-limited)
async function submit(req, res) {
  const widgetId = req.params.widgetId;
  const body = req.body || {};

  // 1. Boundary validation -> clean 4xx, never a 500.
  const { valid, errors, value } = validateSubmission(body);
  if (!valid) return res.status(400).json({ errors });

  // 2. Spam controls -> silently accepted, never stored. The bot learns nothing.
  const spam = spamService.check(body);
  if (spam.spam) {
    console.warn(`[spam] dropped submission for widget ${widgetId} (${spam.reason})`);
    return res.status(202).json({ status: "received" });
  }

  // 3. Widget must exist and be enabled (FK-safe -> 404, not 500).
  const widget = await widgetModel.getPublic(widgetId);
  if (!widget || !widget.enabled) {
    return res.status(404).json({ error: "Widget not found" });
  }

  // 4. Idempotency: a retried POST with the same key returns the first result.
  const idemKey = (req.get("Idempotency-Key") || "").trim();
  if (idemKey) {
    const existing = await idempotencyModel.find(idemKey, widgetId);
    if (existing) {
      return res.status(200).json({ ...existing.response, idempotent_replay: true });
    }
  }

  // 5. Enrichment via A -> B fallback chain. enrich() never throws:
  //    all providers down => { status: "unavailable" } and we store anyway.
  const ip = clientIp(req);
  const geo = await geoService.enrich(ip);

  // 6. Persist.
  const submission = await submissionModel.create({
    widgetId,
    name: value.name,
    email: value.email,
    message: value.message,
    ipAddress: ip || null,
    geo
  });

  const responseBody = {
    status: "stored",
    submission: {
      id: submission.id,
      widget_id: submission.widget_id,
      name: submission.name,
      email: submission.email,
      created_at: submission.created_at
    },
    enrichment: {
      country: submission.country,
      city: submission.city,
      status: submission.geo_status,
      source: submission.geo_source
    }
  };

  if (idemKey) {
    await idempotencyModel.save(idemKey, widgetId, submission.id, responseBody);
  }

  // 7. Safe side effect: confirmation email runs in a background job with
  //    retries + failure alert. Its failure NEVER touches this response.
  jobQueue.enqueue(`confirmation-email:${submission.id}`, () =>
    emailService.sendConfirmation({
      to: submission.email,
      name: submission.name,
      widgetTitle: widget.title
    })
  );

  res.status(201).json(responseBody);
}

module.exports = { submit };
