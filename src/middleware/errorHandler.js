// Central error handler. Guarantees every error leaves as JSON with a sane
// 4xx/5xx status – the public API must never emit an HTML stack trace or a
// bare 500 for a client mistake.

function notFound(req, res) {
  res.status(404).json({ error: "Route not found" });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // --- Body parser errors (express.json) ---
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Payload too large" });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON body" });
  }

  // --- Postgres error codes ---
  if (err.code === "22P02") {
    return res.status(400).json({ error: "Invalid identifier format" });
  }
  if (err.code === "23503") {
    return res.status(404).json({ error: "Referenced resource does not exist" });
  }
  if (err.code === "23505") {
    return res.status(409).json({ error: "Resource already exists" });
  }

  // --- Any error that already carries a safe 4xx status ---
  const status = err.status || err.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return res.status(status).json({ error: err.expose ? err.message : "Bad request" });
  }

  console.error("[error]", err);
  res.status(500).json({ error: "Internal server error" });
}

module.exports = { notFound, errorHandler };
