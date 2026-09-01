# FlyRank — Embeddable Widget & Lead-Capture Platform

A backend platform where a customer defines a widget (signup / contact / CTA / popover),
gets **one line of `<script>`**, embeds it on any website, and receives every visitor
submission back — validated, spam-filtered, rate-limited, geo-enriched, stored, and
shown in a dashboard.

The public internet is the input: untrusted payloads, uncontrolled traffic, unknown origins.

---

## Architecture

```
 WIDGET OWNER (authenticated)                    WEBSITE VISITOR (any origin)
 ─────────────────────────────                   ────────────────────────────
   POST /auth/register|login                       <script src=".../widget.v1.js?id=…">
   CRUD /widgets                                          │
   GET  /widgets/:id/snippet  ── returns ──▶  <script>    │  loads bundle
   GET  /dashboard/stats                                  ▼
        │                                        GET /widgets/:id/config   (public · CORS * · cached 60s)
        │                                                 │  renders <form>
        │                                                 ▼
        │                                        POST /submissions/:widgetId   (public · CORS * · preflight)
        │                                          │
        │                                          ├─ validate payload ........ bad → 400/413 JSON (never 500)
        │                                          ├─ spam check (honeypot) .... hit → 202, not stored
        │                                          ├─ rate limit per-IP + per-widget ... flood → 429, API stays up
        │                                          ├─ geo enrich: provider A ─fail→ B ─fail→ store anyway
        │                                          ├─ INSERT submission (widget_id FK, tenant-scoped)
        │                                          └─ enqueue confirmation-email job  (retries + ALERT; never blocks)
        ▼
 GET /dashboard/stats  ◀── aggregation SQL (totals · per-widget · geo · by-day)


 Layers:  routes ─▶ controllers ─▶ services (geo · spam · email · jobQueue · validation) ─▶ models ─▶ Postgres
```

---

## Setup

A stranger on a clean machine runs one command.

```bash
# 1. Clone, then:
cp .env.example .env          # defaults work as-is for docker compose

# 2. Start Postgres + run migrations + start the API
docker compose up --build     # API on http://localhost:3000

# 3. (optional) demo data — two tenants, widgets, submissions
docker compose exec api npm run seed
```

### Running without Docker

```bash
npm install
cp .env.example .env                       # point DATABASE_URL at your Postgres
createdb widgetplatform                    # or: psql -c 'CREATE DATABASE widgetplatform'
npm run migrate
npm run seed                               # optional
npm start                                  # or: npm run dev
```

### See the widget on a second origin

```bash
npx serve public -l 3001        # or: python3 -m http.server 3001 --directory public
# open:  http://localhost:3001/customer-site.html?widget=<WIDGET_ID>&api=http://localhost:3000
```

Get `<WIDGET_ID>` from `npm run seed` output + `GET /dashboard/stats`, or create one via
`POST /widgets` and copy the `embed.snippet`.

### Tests

```bash
npm test        # 12-case deterministic integration suite (needs Postgres + migrations)
```

---

## API

Auth: send `Authorization: Bearer <token>` from `POST /auth/login`.

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/health` | – | Liveness probe |
| POST | `/auth/register` | – | Create a user (`email`, `password` ≥ 8) |
| POST | `/auth/login` | – | Returns `{ token }` |
| GET | `/widgets` | ✔ | List the tenant's widgets |
| POST | `/widgets` | ✔ | Create widget; returns widget + `embed.snippet` |
| GET | `/widgets/:id` | ✔ | Get one widget (tenant-scoped, 404 otherwise) |
| PUT | `/widgets/:id` | ✔ | Partial update |
| DELETE | `/widgets/:id` | ✔ | Delete (204) |
| GET | `/widgets/:id/snippet` | ✔ | `{ snippet, script_url, widget_id }` |
| GET | `/widget.v1.js` | – (CORS *) | Versioned widget bundle, `immutable` 1-year cache |
| GET | `/widget.js` | – (CORS *) | Unversioned bundle, `max-age=300, must-revalidate` |
| GET | `/widgets/:id/config` | – (CORS *) | Public widget config JSON, `max-age=60` |
| POST | `/submissions/:widgetId` | – (CORS *) | Public submission; supports `Idempotency-Key` header |
| GET | `/dashboard/stats` | ✔ | `{ total_submissions, per_widget[], geo_breakdown[], submissions_by_day[] }` |
| GET | `/dashboard/submissions` | ✔ | All submissions for the tenant (`?limit`) |
| GET | `/dashboard/widgets/:widgetId/submissions` | ✔ | Submissions for one widget (tenant-scoped) |

### Submission payload

```json
{ "name": "Jane", "email": "jane@example.com", "message": "Hello", "website": "" }
```

`website` is the **honeypot** — humans leave it empty; a non-empty value is silently dropped
(HTTP 202, nothing stored). Responses: `201` stored, `202` dropped as spam, `400` invalid,
`413` too large, `404` unknown/disabled widget, `429` rate-limited.

---

## Configuration (`.env`)

| Var | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | — | Postgres connection string (required) |
| `JWT_SECRET` | — | Token signing secret (required) |
| `PUBLIC_BASE_URL` | `http://localhost:3000` | Origin used in generated snippets |
| `WIDGET_BUNDLE_VERSION` | `1` | Bump → `/widget.v2.js` (cache bust) |
| `CORS_ALLOWED_ORIGINS` | `localhost:3001,…` | Origins allowed on the **authenticated** API |
| `SUBMISSION_RATE_LIMIT_MAX_IP` | `10` | Submissions per IP per window |
| `SUBMISSION_RATE_LIMIT_MAX_WIDGET` | `60` | Submissions per widget per window |
| `SUBMISSION_RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window |
| `GEO_PROVIDER_A_MODE` / `_B_MODE` | `real` | `real` \| `mock_ok` \| `mock_down` — makes the fallback deterministic to prove |
| `EMAIL_MODE` | `log` | `log` \| `webhook` \| `fail` — `fail` proves the side effect can't break a submission |

---

## Limitations (honest notes)

- **Geo**: real providers are `ip-api.com` (A) and `ipapi.co` (B). Loopback/LAN IPs can't be
  geolocated, so local submissions store `geo_status: "unavailable"` unless a provider is mocked.
- **Email side effect** is a console log by default (or a webhook). What's tested is that its
  failure never blocks a submission — not real deliverability.
- **Background jobs** run in-process (`src/services/jobQueue.js`): retries + backoff + alert,
  but no durable queue. Swap for pg-boss/BullMQ in production; the call site wouldn't change.
- **Rate limiting** state is in-memory per process (fine for a single node; use a shared store
  behind a load balancer).
- **Widget UI** is intentionally minimal — a `<form>` with inline styles. The grade is the backend.
- The "customer site" is a static file on a second port; no real CDN, domain, or hosting.

## Required files

`README.md` · `capstone.yaml` · `EVIDENCE.md` · `BUILDLOG.md` · `.env.example` · `LICENSE`
