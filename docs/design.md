# Design Document — Embeddable Widget & Lead-Capture Platform

## Problem
Website owners need to collect visitor leads without building a form + backend for
every site. They should configure a widget once and embed it with a single
`<script>` tag. The submission endpoint then receives traffic from browsers the
owner does not control, so it must not trust the input, the volume, or the origin.

## Solution
A multi-tenant platform. Authenticated owners CRUD widgets; each widget has a
public, cached config endpoint and a versioned JS bundle. Visitors submit from any
origin; every submission is validated, spam-checked, rate-limited, geo-enriched via
a provider fallback chain, stored, and surfaced to the owner through a dashboard.
A confirmation-email side effect runs as a background job and may fail harmlessly.

## Users
- **Widget owner** — authenticated; creates/manages widgets, views submissions + stats.
- **Website visitor** — anonymous; loads the widget cross-origin and submits a form.

## Data model (see `db/migrations/`)
- **users**: `id (uuid pk)`, `email (unique)`, `password_hash`, `created_at`.
- **widgets**: `id (uuid pk)`, `owner_id → users`, `type` (`signup_form|contact_form|cta|popover`),
  `title`, `description`, `button_text`, `enabled`, `created_at`, `updated_at`.
  Index: `owner_id`.
- **submissions**: `id (uuid pk)`, `widget_id → widgets`, `name`, `email`, `message`,
  `ip_address (inet)`, `country`, `city`, `geo_status` (`enriched|unavailable`),
  `geo_source`, `created_at`. Indexes: `widget_id`, `created_at`, `country`.
- **submission_idempotency**: `(idempotency_key, widget_id) pk`, `submission_id → submissions`,
  `response (jsonb)`, `created_at`.

Tenancy: every widget/submission query is filtered by `owner_id` in SQL. A cross-tenant
read/write returns 404, not the row.

## API surface
Authenticated (Bearer JWT):
- `POST /auth/register`, `POST /auth/login`
- `GET|POST /widgets`, `GET|PUT|DELETE /widgets/:id`, `GET /widgets/:id/snippet`
- `GET /dashboard/stats`, `GET /dashboard/submissions`, `GET /dashboard/widgets/:widgetId/submissions`

Public (CORS `*`):
- `GET /widget.js`, `GET /widget.v<N>.js` — JS bundle, versioned + immutable
- `GET /widgets/:id/config` — small JSON, `Cache-Control: max-age=60`
- `POST /submissions/:widgetId` — preflight + CORS, `Idempotency-Key` supported

## The embed flow
`POST /widgets` → returns `<script src="{PUBLIC_BASE_URL}/widget.v1.js?id=<id>" async>`.
Browser loads the bundle → bundle reads its own `?id=` + origin → `GET /widgets/:id/config`
→ renders `<form>` (with hidden honeypot) → on submit, `POST /submissions/:id` with an
`Idempotency-Key`.

## Request pipeline for `POST /submissions/:widgetId`
1. UUID param guard → 400 on malformed id.
2. Body parse (16 kb cap) → 413 on oversized, 400 on malformed JSON.
3. Field validation → 400 with `errors[]`.
4. Spam controls (honeypot, link-flood) → 202, not stored.
5. Widget exists + enabled → 404 otherwise.
6. Idempotency lookup → replay stored response if key seen.
7. Rate limit per IP + per widget → 429 (JSON), API stays up.
8. Geo enrichment: provider A → provider B → store without geo. `enrich()` never throws.
9. `INSERT` submission.
10. Persist idempotency record.
11. Enqueue confirmation-email background job (retries + alert; never blocks the response).
12. `201` with submission + enrichment summary.

## Architecture
Layers: `routes` → `controllers` → `services` (geo, spam, email, jobQueue, validation)
→ `models` (one shared `pg` pool) → Postgres. `src/app.js` builds the app; `src/server.js`
only listens, so the suite in `test/` runs it in-process.

## Non-goal
No production CDN, custom domain, hosting, visual form-builder, payment system, durable
job queue, or marketing site. The "customer site" is a static HTML file on a second port.
