const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const widgetModel = require("../models/widgetModel");
const { env } = require("../config/env");

// Read the bundle once at boot. ETag = content hash, so a new build => new ETag
// (and the versioned URL changes too, see widgetController.buildSnippet).
const BUNDLE_PATH = path.join(__dirname, "..", "assets", "widget-bundle.js");
const BUNDLE_SOURCE = fs.readFileSync(BUNDLE_PATH, "utf8");
const BUNDLE_ETAG = `"${crypto.createHash("sha1").update(BUNDLE_SOURCE).digest("hex")}"`;

// GET /widget.js  and  GET /widget.v<N>.js
function serveBundle(req, res) {
  const requestedVersion = req.params.version ? Number(req.params.version) : null;
  const isVersioned = requestedVersion !== null;

  if (isVersioned && requestedVersion !== env.widgetBundleVersion) {
    return res.status(404).json({ error: `Unknown bundle version v${requestedVersion}` });
  }

  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("ETag", BUNDLE_ETAG);
  if (isVersioned) {
    // Content-addressed by URL: safe to cache forever.
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  } else {
    // Unversioned convenience URL: let clients use it but revalidate often.
    res.setHeader("Cache-Control", "public, max-age=300, must-revalidate");
  }

  if (req.headers["if-none-match"] === BUNDLE_ETAG) {
    return res.status(304).end();
  }
  res.status(200).send(BUNDLE_SOURCE);
}

// GET /widgets/:id/config  – public, CORS *, short-lived cache.
async function config(req, res) {
  const widget = await widgetModel.getPublic(req.params.id);
  if (!widget || !widget.enabled) {
    // 404 for missing OR disabled – the public shouldn't tell them apart.
    return res.status(404).json({ error: "Widget not found" });
  }

  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=30");
  res.status(200).json({
    config: {
      id: widget.id,
      type: widget.type,
      title: widget.title,
      description: widget.description,
      button_text: widget.button_text,
      submit_url: `${env.publicBaseUrl}/submissions/${widget.id}`
    }
  });
}

module.exports = { serveBundle, config };
