const { env } = require("../config/env");

// The "confirmation email" side effect. Modes:
//   log     - print the email to the console (the $0 default; Mailpit-style)
//   webhook - POST the payload to EMAIL_WEBHOOK_URL
//   fail    - always throw (used to prove failure doesn't break submission)
//
// This function is expected to be run *inside a background job*. It is allowed
// to throw – the job runner retries and then alerts; the submission is safe.

async function sendConfirmation({ to, name, widgetTitle }) {
  const payload = {
    to,
    subject: `We received your message${widgetTitle ? ` about "${widgetTitle}"` : ""}`,
    text: `Hi ${name || "there"}, thanks for reaching out — we'll be in touch soon.`
  };

  // Read live so a probe can flip EMAIL_MODE=fail without a rebuild.
  const mode = process.env.EMAIL_MODE || "log";

  if (mode === "fail") {
    throw new Error("email provider unavailable (EMAIL_MODE=fail)");
  }

  if (mode === "webhook") {
    if (!env.emailWebhookUrl) throw new Error("EMAIL_WEBHOOK_URL is not configured");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(env.emailWebhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`webhook responded ${res.status}`);
    } finally {
      clearTimeout(timer);
    }
    return;
  }

  // env.emailMode === "log"
  console.log(`[email] -> ${payload.to} | ${payload.subject}`);
}

module.exports = { sendConfirmation };
