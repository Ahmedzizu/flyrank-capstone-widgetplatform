# Build Log

Honest record of how this was built, including where AI assistance helped and
where it was wrong and had to be corrected.

## 2026-09-01 — Initial assembly

Stood up the layered Express + Postgres skeleton, the widget CRUD + auth, the
public submission path, geo enrichment, dashboard, Docker, and the first pass at
docs.

## 2026-09-01 — Hardening pass (review + fixes)

Reviewed the whole project against the Section 6 requirements and Section 13
probes and found the core path was not actually wired end-to-end. Fixed:

### Routing was broken in three different ways (found by review, fixed by hand)
- The public submission route was mounted so its real path was
  `/submissions/widgets/:id/submissions`, while the embed script POSTed to
  `/submissions/widget/:id` and the docs said `/submissions/widget/:widgetId` —
  three different strings, none matching. Collapsed to **`POST /submissions/:widgetId`**.
- `POST /widgets/:widgetId/submissions` sat *behind* `requireAuth`, so the
  "public" endpoint required a JWT. Removed.
- `GET /widgets/:id/config` was mounted as `/widgets/widgets/:id/config`, used
  `req.user` before the auth middleware ran, and imported a controller function
  (`getWidgetById`) that was never exported → 500. Rebuilt as a genuinely public,
  CORS-`*`, cached route declared before the auth barrier.

### AI-generated code that looked right but wasn't
- **Geo enrichment result was never persisted.** The AI wrote a `geoLookup`
  callback chain, then called `createSubmission` without passing `country`/`city`,
  and the `INSERT` didn't have the columns. Every row stored `NULL` geo and the
  dashboard's `geoBreakdown` was always empty. Rewrote `geoService` as an
  `async` A→B chain that returns `{country, city, status, source}` and threaded
  it into the model + a new `geo_status`/`geo_source` migration.
- **`ipapi.co` was called over plain HTTP on port 80** via the `http` module —
  it needs HTTPS, so provider B never actually worked. Switched to `fetch` with
  `https://` + an `AbortController` timeout.
- **No way to prove the fallback deterministically.** The brief explicitly asks
  for a mockable provider. Added `GEO_PROVIDER_A_MODE` / `_B_MODE`
  (`real|mock_ok|mock_down`), read live from env so a probe can flip a provider
  "down" without a rebuild.
- **The "background job" was a fire-and-forget `.then().catch()`** with no
  retries and no alert — doesn't satisfy the shared requirement. Replaced with
  `src/services/jobQueue.js`: bounded retries, exponential backoff, `[job:ALERT]`
  on permanent failure. The confirmation email runs through it.
- **`widget.js` returned a full HTML document**, not JavaScript, so a real
  `<script src>` include did nothing. The inline submit handler also referenced
  an out-of-scope `res` and interpolated a UUID without quotes (syntax error).
  Rewrote as a real IIFE bundle (`src/assets/widget-bundle.js`) that reads its
  own `?id=` + origin from `document.currentScript`, fetches config, renders a
  form (with a hidden honeypot), and POSTs with an `Idempotency-Key`.
- **`express.json({ limit })` had no error handler**, so an oversized body threw
  an unhandled `PayloadTooLargeError` (HTML / 500). Added
  `src/middleware/errorHandler.js` mapping body-parser errors and Postgres codes
  (`22P02`, `23503`, `23505`) to clean 4xx JSON. Added a UUID-param guard so a
  bad `:widgetId` is a 400, not a DB 500.
- **Every `widgetController` handler was `async` with no `try/catch`.** Wrapped
  all routes in an `asyncHandler` and routed errors through the central handler.
- **Two overlapping CORS layers** in `server.js` (the `cors` package *and* a
  hand-rolled middleware that hardcoded a single origin). Removed the manual one;
  public routes now use `cors({ origin: "*" })`, the authenticated API uses a
  restricted origin list.

### Added to meet the shared requirements
- Idempotency: `Idempotency-Key` header → `submission_idempotency` table, retried
  POST returns the first result (`idempotent_replay: true`), one row.
- Migration runner (`npm run migrate`) with a `schema_migrations` ledger, so the
  schema is real migrations rather than a docker-only init mount.
- `src/app.js` / `src/server.js` split so the app is testable in-process.
- `test/api.test.js`: 12 `node:test` cases covering all six probes deterministically.
- `LICENSE` (MIT), `test` script, `.env.example` filled with every variable,
  `capstone.yaml` `run:` fixed to `docker compose up --build`.

### Verification
`npm test` → 12/12 pass. All six acceptance probes reproduced by hand with curl
(transcripts in `EVIDENCE.md`), plus a real `ip-api.com` enrichment via
`X-Forwarded-For: 8.8.8.8` → `{"country":"United States","city":"Ashburn"}`.
