"use strict";

// Deterministic integration suite. Boots the Express app in-process against the
// database in DATABASE_URL, exercises the graded probes, and cleans up after
// itself. Run with: npm test   (needs Postgres reachable + migrations applied)

// --- Test-only configuration MUST be set before the app modules load ---
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-value";
process.env.SUBMISSION_RATE_LIMIT_MAX_IP = "3";
process.env.SUBMISSION_RATE_LIMIT_MAX_WIDGET = "50";
process.env.SUBMISSION_RATE_LIMIT_WINDOW_MS = "1000";
process.env.MAX_JSON_BYTES = "2kb";
process.env.GEO_PROVIDER_A_MODE = "mock_ok";
process.env.GEO_PROVIDER_B_MODE = "mock_ok";
process.env.EMAIL_MODE = "log";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");

const { createApp } = require("../src/app");
const pool = require("../src/config/db");

let baseUrl;
let server;
const created = { userIds: [] };

async function api(method, path, { token, body, headers = {}, origin } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (origin) h.Origin = origin;
  if (body !== undefined) h["Content-Type"] = "application/json";
  const res = await fetch(baseUrl + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function registerAndLogin(email) {
  await api("POST", "/auth/register", { body: { email, password: "password1234" } });
  const login = await api("POST", "/auth/login", { body: { email, password: "password1234" } });
  assert.equal(login.status, 200, `login ${email}`);
  const me = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  created.userIds.push(me.rows[0].id);
  return login.body.token;
}

test.before(async () => {
  await pool.query("SELECT 1"); // fail fast if DB is unreachable
  const app = createApp();
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  for (const id of created.userIds) {
    await pool.query("DELETE FROM users WHERE id = $1", [id]); // cascades
  }
  await new Promise((r) => server.close(r));
  await pool.end();
});

test("health check", async () => {
  const res = await api("GET", "/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});

test("auth: register + login issue a token; bad creds rejected", async () => {
  const token = await registerAndLogin(`t_auth_${Date.now()}@example.com`);
  assert.ok(token);
  const bad = await api("POST", "/auth/login", {
    body: { email: "nobody@example.com", password: "wrongpass1" }
  });
  assert.equal(bad.status, 401);
});

test("widgets: CRUD + tenant isolation", async () => {
  const a = await registerAndLogin(`t_a_${Date.now()}@example.com`);
  const b = await registerAndLogin(`t_b_${Date.now()}@example.com`);

  const noAuth = await api("GET", "/widgets");
  assert.equal(noAuth.status, 401, "unauthenticated list rejected");

  const create = await api("POST", "/widgets", {
    token: a,
    body: { type: "contact_form", title: "A's widget", description: "hi" }
  });
  assert.equal(create.status, 201);
  assert.match(create.body.embed.snippet, /<script src=".*\/widget\.v1\.js\?id=.*" async><\/script>/);
  const widgetId = create.body.widget.id;

  const readOwn = await api("GET", `/widgets/${widgetId}`, { token: a });
  assert.equal(readOwn.status, 200);

  const readOther = await api("GET", `/widgets/${widgetId}`, { token: b });
  assert.equal(readOther.status, 404, "tenant B cannot read tenant A's widget");

  const updOther = await api("PUT", `/widgets/${widgetId}`, {
    token: b,
    body: { title: "hijacked" }
  });
  assert.equal(updOther.status, 404, "tenant B cannot update tenant A's widget");

  const badId = await api("GET", "/widgets/not-a-uuid", { token: a });
  assert.equal(badId.status, 400, "bad UUID -> 400, not 500");
});

test("delivery: versioned bundle + public config cache headers", async () => {
  const token = await registerAndLogin(`t_del_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "signup_form", title: "Delivery widget" }
  });
  const widgetId = body.widget.id;

  const bundle = await api("GET", "/widget.v1.js");
  assert.equal(bundle.status, 200);
  assert.match(bundle.headers.get("content-type"), /javascript/);
  assert.match(bundle.headers.get("cache-control"), /immutable/);

  const unknown = await api("GET", "/widget.v9.js");
  assert.equal(unknown.status, 404, "unknown bundle version -> 404");

  const cfg = await api("GET", `/widgets/${widgetId}/config`);
  assert.equal(cfg.status, 200);
  assert.match(cfg.headers.get("cache-control"), /max-age=\d+/);
  assert.equal(cfg.headers.get("access-control-allow-origin"), "*");
  assert.equal(cfg.body.config.id, widgetId);
  assert.match(cfg.body.config.submit_url, /\/submissions\//);

  const missing = await api("GET", `/widgets/${"0".repeat(8)}-0000-0000-0000-000000000000/config`);
  assert.equal(missing.status, 404);
});

test("submissions: CORS preflight is answered", async () => {
  const res = await fetch(baseUrl + "/submissions/00000000-0000-0000-0000-000000000000", {
    method: "OPTIONS",
    headers: {
      Origin: "http://example.com",
      "Access-Control-Request-Method": "POST"
    }
  });
  assert.ok(res.status === 204 || res.status === 200, `preflight status ${res.status}`);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

test("submissions: valid stored + enriched, malformed/oversized -> clean 4xx", async () => {
  const token = await registerAndLogin(`t_sub_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "Submit widget" }
  });
  const widgetId = body.widget.id;

  const ok = await api("POST", `/submissions/${widgetId}`, {
    origin: "http://example.com",
    body: { name: "Jane", email: "jane@example.com", message: "Hello there" }
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.headers.get("access-control-allow-origin"), "*");
  assert.equal(ok.body.status, "stored");
  assert.equal(ok.body.enrichment.status, "enriched"); // GEO_PROVIDER_A_MODE=mock_ok

  const malformed = await api("POST", `/submissions/${widgetId}`, {
    headers: { "Content-Type": "application/json" },
    body: "{ not json "
  });
  assert.equal(malformed.status, 400);

  const missingFields = await api("POST", `/submissions/${widgetId}`, { body: { name: "x" } });
  assert.equal(missingFields.status, 400);
  assert.ok(Array.isArray(missingFields.body.errors));

  const oversized = await api("POST", `/submissions/${widgetId}`, {
    body: { name: "x", email: "x@y.com", message: "A".repeat(5000) }
  });
  assert.ok(oversized.status === 413 || oversized.status === 400, `oversized -> ${oversized.status}`);
  assert.notEqual(oversized.status, 500);

  const badWidget = await api("POST", "/submissions/not-a-uuid", {
    body: { name: "x", email: "x@y.com", message: "hi" }
  });
  assert.equal(badWidget.status, 400, "bad widget id -> 400, not 500");
});

test("submissions: honeypot is silently dropped, not stored", async () => {
  const token = await registerAndLogin(`t_hp_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "Honeypot widget" }
  });
  const widgetId = body.widget.id;

  const spam = await api("POST", `/submissions/${widgetId}`, {
    body: {
      name: "Bot",
      email: "bot@spam.com",
      message: "buy now",
      website: "http://spam.example"
    }
  });
  assert.equal(spam.status, 202);
  assert.equal(spam.body.status, "received");

  const list = await api("GET", `/dashboard/widgets/${widgetId}/submissions`, { token });
  assert.equal(list.status, 200);
  assert.equal(list.body.submissions.length, 0, "spam was not persisted");
});

test("submissions: idempotency key stores once", async () => {
  const token = await registerAndLogin(`t_idem_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "Idem widget" }
  });
  const widgetId = body.widget.id;
  const key = `test-key-${Date.now()}`;

  const first = await api("POST", `/submissions/${widgetId}`, {
    headers: { "Idempotency-Key": key },
    body: { name: "Sam", email: "sam@example.com", message: "once please" }
  });
  const second = await api("POST", `/submissions/${widgetId}`, {
    headers: { "Idempotency-Key": key },
    body: { name: "Sam", email: "sam@example.com", message: "once please" }
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.idempotent_replay, true);
  assert.equal(first.body.submission.id, second.body.submission.id);

  const list = await api("GET", `/dashboard/widgets/${widgetId}/submissions`, { token });
  assert.equal(list.body.submissions.length, 1);
});

test("submissions: rate limit returns 429, then recovers after the window", async () => {
  const token = await registerAndLogin(`t_rl_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "RL widget" }
  });
  const widgetId = body.widget.id;
  const payload = { name: "Burst", email: "burst@example.com", message: "flood" };

  let sawTooMany = false;
  for (let i = 0; i < 8; i++) {
    const r = await api("POST", `/submissions/${widgetId}`, { body: payload });
    if (r.status === 429) {
      sawTooMany = true;
      assert.equal(r.body.error !== undefined, true, "429 body is JSON");
    }
  }
  assert.ok(sawTooMany, "a burst produced at least one 429");

  await sleep(1200); // SUBMISSION_RATE_LIMIT_WINDOW_MS = 1000
  const after = await api("POST", `/submissions/${widgetId}`, { body: payload });
  assert.equal(after.status, 201, "legitimate traffic works again after the window");
});

test("submissions: geo fallback chain is deterministic", async () => {
  const token = await registerAndLogin(`t_geo_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "Geo widget" }
  });
  const widgetId = body.widget.id;
  const payload = { name: "Geo", email: "geo@example.com", message: "where am i" };

  // Provider A down -> B answers.
  process.env.GEO_PROVIDER_A_MODE = "mock_down";
  process.env.GEO_PROVIDER_B_MODE = "mock_ok";
  const viaB = await api("POST", `/submissions/${widgetId}`, { body: payload });
  assert.equal(viaB.status, 201);
  assert.equal(viaB.body.enrichment.status, "enriched");
  assert.equal(viaB.body.enrichment.source, "mock:B");

  // Both down -> stored without geo.
  process.env.GEO_PROVIDER_B_MODE = "mock_down";
  const noGeo = await api("POST", `/submissions/${widgetId}`, { body: payload });
  assert.equal(noGeo.status, 201);
  assert.equal(noGeo.body.enrichment.status, "unavailable");
  assert.equal(noGeo.body.enrichment.country, null);

  process.env.GEO_PROVIDER_A_MODE = "mock_ok";
  process.env.GEO_PROVIDER_B_MODE = "mock_ok";
});

test("submissions: failing side effect does not block the submission", async () => {
  const token = await registerAndLogin(`t_side_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "Side effect widget" }
  });
  const widgetId = body.widget.id;

  process.env.EMAIL_MODE = "fail";
  const res = await api("POST", `/submissions/${widgetId}`, {
    body: { name: "Nadia", email: "nadia@example.com", message: "still works" }
  });
  process.env.EMAIL_MODE = "log";

  assert.equal(res.status, 201, "email failure must not fail the submission");
  assert.equal(res.body.status, "stored");
});

test("dashboard: stats aggregate the tenant's submissions only", async () => {
  const token = await registerAndLogin(`t_dash_${Date.now()}@example.com`);
  const { body } = await api("POST", "/widgets", {
    token,
    body: { type: "contact_form", title: "Dash widget" }
  });
  const widgetId = body.widget.id;
  await api("POST", `/submissions/${widgetId}`, {
    body: { name: "D", email: "d@example.com", message: "count me" }
  });

  const stats = await api("GET", "/dashboard/stats", { token });
  assert.equal(stats.status, 200);
  assert.equal(stats.body.stats.total_submissions, 1);
  assert.equal(stats.body.stats.per_widget[0].submissions, 1);
  assert.ok(Array.isArray(stats.body.stats.geo_breakdown));
  assert.ok(Array.isArray(stats.body.stats.submissions_by_day));

  const noAuth = await api("GET", "/dashboard/stats");
  assert.equal(noAuth.status, 401);
});
