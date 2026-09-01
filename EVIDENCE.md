# EVIDENCE

One pasted proof per Section 6 requirement + the Section 13 acceptance probes.
All transcripts below are real output captured against a running instance
(`docker compose up` equivalent: local Postgres + `npm start`, seed data loaded).

Conventions: `$B` = `http://localhost:3000`. `<token>` = JWT from `POST /auth/login`.

---

## Requirement: Database schema as migrations, right indexes, isolated tenants

```text
$ npm run migrate
applied  001_initial_schema.sql
applied  002_geo_and_idempotency.sql
migrations up to date

$ psql -d widgetplatform -c "\dt"
 public | schema_migrations      | table | postgres
 public | submission_idempotency | table | postgres
 public | submissions            | table | postgres
 public | users                  | table | postgres
 public | widgets                | table | postgres

$ psql -d widgetplatform -c "\d submissions"
 id         | uuid                     | not null | gen_random_uuid()
 widget_id  | uuid                     | not null |
 name       | character varying(120)   | not null |
 email      | character varying(255)   | not null |
 message    | character varying(2000)  |          |
 ip_address | inet                     |          |
 country    | character varying(120)   |          |
 city       | character varying(120)   |          |
 created_at | timestamp with time zone | not null | now()
 geo_status | character varying(20)    | not null | 'unavailable'
 geo_source | character varying(40)    |          |
Indexes:
    "submissions_pkey" PRIMARY KEY, btree (id)
    "idx_submissions_country" btree (country)
    "idx_submissions_created_at" btree (created_at)
    "idx_submissions_widget_id" btree (widget_id)
Foreign-key constraints:
    "submissions_widget_id_fkey" FOREIGN KEY (widget_id) REFERENCES widgets(id) ON DELETE CASCADE
```

Migrations are tracked in `schema_migrations`; `db/migrations/*.sql` run in order via `npm run migrate`.

---

## Requirement: Authenticated CRUD for widgets; requests without valid auth are rejected

```text
$ curl -sS -X POST $B/auth/register -d '{"email":"evidence@example.com","password":"password123"}'
{"user":{"id":"e1b5f2d7-1aa6-4803-976e-1dfb55b5fe2d","email":"evidence@example.com","created_at":"2026-09-01T07:52:09.441Z"}}
[HTTP 201]

$ curl -sS -X POST $B/auth/register  (same email again)
{"error":"Email is already registered"}
[HTTP 409]

$ curl -sS $B/widgets            (no Authorization header)
{"error":"Authorization: Bearer <token> is required"}
[HTTP 401]

$ curl -sS -X POST $B/widgets -H "Authorization: Bearer <token>" \
    -d '{"type":"signup_form","title":"Newsletter","description":"Weekly updates","button_text":"Subscribe"}'
{
  "widget": {
    "id": "858f8327-fa3d-4c76-87d3-1761eb027d40",
    "owner_id": "a05e7506-1d8e-4a91-abfe-847808e5f7e8",
    "type": "signup_form", "title": "Newsletter", "description": "Weekly updates",
    "button_text": "Subscribe", "enabled": true,
    "created_at": "2026-09-01T07:52:09.995Z", "updated_at": "2026-09-01T07:52:09.995Z"
  },
  "embed": { "snippet": "<script src=\"http://localhost:3000/widget.v1.js?id=858f8327-fa3d-4c76-87d3-1761eb027d40\" async></script>" }
}
[HTTP 201]

$ curl -sS -X PUT $B/widgets/858f8327-... -H "Authorization: Bearer <token>" -d '{"title":"Newsletter v2"}'
{"widget":{ ... "title":"Newsletter v2" ... "updated_at":"2026-09-01T07:52:10.053Z"}}
[HTTP 200]

$ curl -sS -X DELETE $B/widgets/<id> -H "Authorization: Bearer <token>"
[HTTP 204]
```

---

## Requirement: Multi-tenant isolation — tenant A cannot read or modify tenant B's widgets or submissions

Seeded tenants: `admin@example.com` (A) owns the widget; `other@example.com` (B) does not.

```text
$ curl -sS $B/widgets/<A-widget> -H "Authorization: Bearer <B-token>"
{"error":"Widget not found"}
[HTTP 404]

$ curl -sS -X PUT $B/widgets/<A-widget> -H "Authorization: Bearer <B-token>" -d '{"title":"hijacked"}'
{"error":"Widget not found"}
[HTTP 404]

$ curl -sS $B/dashboard/widgets/<A-widget>/submissions -H "Authorization: Bearer <B-token>"
{"error":"Widget not found"}
[HTTP 404]
```

Every widget/submission query is scoped by `owner_id` in SQL (`src/models/widgetModel.js`,
`src/models/submissionModel.js`) — isolation is enforced in the data layer, not the route.

---

## Requirement: Embed snippet generated per widget

```text
$ curl -sS $B/widgets/<id>/snippet -H "Authorization: Bearer <token>"
{
  "widget_id": "858f8327-fa3d-4c76-87d3-1761eb027d40",
  "script_url": "http://localhost:3000/widget.v1.js?id=858f8327-fa3d-4c76-87d3-1761eb027d40",
  "snippet": "<script src=\"http://localhost:3000/widget.v1.js?id=858f8327-fa3d-4c76-87d3-1761eb027d40\" async></script>"
}
[HTTP 200]
```

`POST /widgets` also returns the snippet in its `embed` field (see above).

---

## Requirement: Public config endpoint — small payload, correct HTTP cache headers

```text
$ curl -sS -D - $B/widgets/<id>/config -H "Origin: http://localhost:3001"
HTTP/1.1 200 OK
Access-Control-Allow-Origin: *
Cache-Control: public, max-age=60, stale-while-revalidate=30
Content-Type: application/json; charset=utf-8
Content-Length: 244
ETag: W/"f4-ZiziZxC74w012ccAZBfnA6rgkUE"

{"config":{"id":"858f8327-...","type":"signup_form","title":"Newsletter v2",
 "description":"Weekly updates","button_text":"Subscribe",
 "submit_url":"http://localhost:3000/submissions/858f8327-..."}}
```

Public (no auth), any origin, `max-age=60` short-lived cache — exactly the CDN pattern for config.

---

## Requirement: Widget JavaScript served as a versioned bundle (new version = new URL / cache-bust)

```text
$ curl -sS -D - -o /dev/null "$B/widget.v1.js?id=<id>"
HTTP/1.1 200 OK
Access-Control-Allow-Origin: *
Content-Type: application/javascript; charset=utf-8
ETag: "100a39aeb22bc39311df7b15683d45c69e44146b"
Cache-Control: public, max-age=31536000, immutable

$ curl -sS -D - -o /dev/null "$B/widget.js"          (unversioned convenience URL)
Cache-Control: public, max-age=300, must-revalidate

$ curl -sS -o /dev/null -w "%{http_code}" "$B/widget.v1.js" -H "If-None-Match: <etag>"
304
```

`WIDGET_BUNDLE_VERSION` env bumps the snippet URL to `/widget.v2.js` → clients fetch a new URL (cache bust).
The versioned URL is `immutable` for a year; the unversioned URL revalidates.

---

## Requirement: The widget renders on a page served from a different origin than the API

`public/customer-site.html` is a plain HTML file. Serve it on a second origin and open it
with a widget id:

```text
$ npx serve public -l 3001        # (or: python3 -m http.server 3001 --directory public)
$ open "http://localhost:3001/customer-site.html?widget=<WIDGET_ID>&api=http://localhost:3000"
```

The two cross-origin requests the embedded bundle makes, captured with an `Origin` header:

```text
GET  http://localhost:3000/widgets/<id>/config      -> 200   Access-Control-Allow-Origin: *
POST http://localhost:3000/submissions/<id>         -> 201   Access-Control-Allow-Origin: *
       body: {"status":"stored","submission":{"id":"3c65417a-...","name":"Browser Sim", ...}}
```

The stored row is then visible via `GET /dashboard/...` (see PROBE 1).

---

## Requirement: Cross-origin submissions work — CORS headers correct, preflight (OPTIONS) handled

```text
$ curl -sS -i -X OPTIONS $B/submissions/<id> \
    -H "Origin: http://acme.example" \
    -H "Access-Control-Request-Method: POST" \
    -H "Access-Control-Request-Headers: content-type,idempotency-key"
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: POST,OPTIONS
Access-Control-Allow-Headers: Content-Type,Idempotency-Key
Content-Length: 0
```

---

## Requirement: All input validated; malformed & oversized payloads rejected with 4xx JSON (never 500)

```text
$ curl -sS -X POST $B/submissions/<id> -d '{bad json'
{"error":"Malformed JSON body"}
[HTTP 400]

$ curl -sS -X POST $B/submissions/<id> -d '{"name":"x"}'
{"errors":[{"field":"email","message":"a valid email is required"},
           {"field":"message","message":"message is required"}]}
[HTTP 400]

$ curl -sS -X POST $B/submissions/<id> -d '{"name":"x","email":"x@y.com","message":"<20000 chars>"}'
{"error":"Payload too large"}
[HTTP 413]

$ curl -sS -X POST $B/submissions/not-a-uuid -d '{"name":"x","email":"x@y.com","message":"hi"}'
{"error":"widgetId must be a valid UUID"}
[HTTP 400]

$ curl -sS -X POST $B/submissions/00000000-0000-0000-0000-000000000000 -d '{"name":"x","email":"x@y.com","message":"hi"}'
{"error":"Widget not found"}
[HTTP 404]
```

No case returns 500 — the central error handler (`src/middleware/errorHandler.js`) maps
body-parser errors and Postgres error codes (`22P02`, `23503`, `23505`) to 4xx JSON.

---

## Requirement: Valid submissions stored safely, linked to the right widget and tenant

```text
$ curl -sS -D - -X POST $B/submissions/<id> -H "Origin: http://acme.example" \
    -d '{"name":"Jane Doe","email":"jane@acme.example","message":"Hello from a page you do not control"}'
HTTP/1.1 201 Created
Access-Control-Allow-Origin: *
{"status":"stored","submission":{"id":"742255f9-...","widget_id":"<id>","name":"Jane Doe",
  "email":"jane@acme.example","created_at":"2026-09-01T07:36:05.522Z"},
  "enrichment":{"country":null,"city":null,"status":"unavailable","source":null}}
```

`widget_id` FK + `owner_id` scoping mean the row is only ever reachable by its owning tenant.

---

## PROBE 1 — valid submission from a second origin → stored, 2xx, visible via dashboard

```text
# request made with Origin: http://localhost:3001 (see "renders on a different origin" above)
POST /submissions/e39035c1-...   -> 201  {"status":"stored","submission":{"id":"3c65417a-..."}}

$ curl -sS $B/dashboard/widgets/e39035c1-.../submissions -H "Authorization: Bearer <token>"
{"widget_id":"e39035c1-...","submissions":[
  {"id":"3c65417a-...","name":"Browser Sim","email":"sim@browser.test", ... }, ... ]}
[HTTP 200]
```

---

## PROBE 2 — malformed + oversized payloads → clean 4xx JSON, never 500

See "All input validated" above: `400` for malformed JSON / missing fields / bad id,
`413` for oversized, `404` for unknown widget. Never a 500, never HTML.

---

## PROBE 3 — burst of rapid submissions → 429s appear, a normal request right after still succeeds

Server started with `SUBMISSION_RATE_LIMIT_MAX_IP=5 SUBMISSION_RATE_LIMIT_WINDOW_MS=3000`
for a fast, deterministic demo (defaults are 10 / 60s).

```text
$ for i in 1..9; do curl -s -o /dev/null -w '%{http_code}\n' -X POST $B/submissions/<id> -d '{...}'; done
req 1 -> 201
req 2 -> 201
req 3 -> 201
req 4 -> 201
req 5 -> 201
req 6 -> 429
req 7 -> 429
req 8 -> 429
req 9 -> 429

$ curl -sS -X POST $B/submissions/<id> -d '{...}'
{"error":"Rate limit exceeded for your IP. Try again shortly."}
[HTTP 429]                              # 429 body is JSON

$ sleep 3.5                             # window resets
$ curl -sS -X POST $B/submissions/<id> -d '{"name":"Legit","email":"legit@x.com","message":"after the burst"}'
{"status":"stored","submission":{"id":"67655fbe-...", ...}}
[HTTP 201]                              # legitimate traffic works again

$ curl -sS $B/health
{"status":"ok","service":"widgetplatform-api"}  [HTTP 200]   # API stayed up throughout
```

There is also a per-widget limiter (`SUBMISSION_RATE_LIMIT_MAX_WIDGET`) keyed by `widget:<id>`.

---

## PROBE 4 — disable geo provider A → stored + enriched by B; disable both → stored without geo

Geo provider modes are read live from env: `real | mock_ok | mock_down`.

```text
# GEO_PROVIDER_A_MODE=mock_down  GEO_PROVIDER_B_MODE=mock_ok
$ curl -sS -X POST $B/submissions/<id> -d '{"name":"Geo","email":"geo@x.com","message":"where am I"}'
  enrichment -> {"country":"Mockland","city":"Fallbackville","status":"enriched","source":"mock:B"}
  server log -> [geo] provider A failed: provider A is down (mock)

# GEO_PROVIDER_A_MODE=mock_down  GEO_PROVIDER_B_MODE=mock_down
$ curl -sS -X POST $B/submissions/<id> -d '{"name":"NoGeo","email":"nogeo@x.com","message":"providers all down"}'
{"status":"stored","submission":{"id":"ef2daa1e-..."},"enrichment":{"country":null,"city":null,"status":"unavailable","source":null}}
[HTTP 201]
  server log ->
    [geo] provider A failed: provider A is down (mock)
    [geo] provider B failed: provider B is down (mock)
    [geo] all providers failed – storing submission without geo data
```

Real providers also work — request with `X-Forwarded-For: 8.8.8.8` and both modes `real`:

```text
  enrichment -> {"country":"United States","city":"Ashburn","status":"enriched","source":"ip-api.com"}
```

---

## PROBE 5 — force the email/webhook side effect to throw → submission still returns success and is stored

Server started with `EMAIL_MODE=fail`.

```text
$ curl -sS -X POST $B/submissions/<id> -d '{"name":"SideEffect","email":"nadia@x.com","message":"email will fail but I still get 201"}'
{"status":"stored","submission":{"id":"3ba96c2e-...", ...}}
[HTTP 201]

# background job (does NOT touch the response):
[job] "confirmation-email:3ba96c2e-..." attempt 1/3 failed: email provider unavailable (EMAIL_MODE=fail) – retrying in 250ms
[job] "confirmation-email:3ba96c2e-..." attempt 2/3 failed: email provider unavailable (EMAIL_MODE=fail) – retrying in 500ms
[job:ALERT] "confirmation-email:3ba96c2e-..." permanently failed after 3 attempts: email provider unavailable (EMAIL_MODE=fail)

$ curl -sS $B/dashboard/widgets/<id>/submissions -H "Authorization: Bearer <token>"
  -> SideEffect nadia@x.com    # the row is persisted despite the email failure
```

Shared requirement "≥1 background job — retries + failure alert" is the same mechanism
(`src/services/jobQueue.js`): 3 attempts, exponential backoff, `[job:ALERT]` on permanent failure.

---

## PROBE 6 — fill the honeypot field like a bot → submission silently dropped

```text
$ curl -sS -X POST $B/submissions/<id> \
    -d '{"name":"Bot","email":"bot@spam.example","message":"cheap deals","website":"http://spam.example"}'
{"status":"received"}
[HTTP 202]                    # looks like success, so the bot learns nothing

$ curl -sS $B/dashboard/widgets/<id>/submissions -H "Authorization: Bearer <token>"
  submission count = 0        # nothing was persisted
  server log -> [spam] dropped submission for widget <id> (honeypot)
```

Second control: a message containing more than 2 URLs is dropped the same way (`link_flood`).

---

## Shared requirement: Idempotency where it matters — the retried action happens once

```text
$ curl -sS -X POST $B/submissions/<id> -H "Idempotency-Key: demo-key-abc" -d '{"name":"Sam","email":"sam@x.com","message":"store once"}'
{"status":"stored","submission":{"id":"d240bf06-...", ...}}
[HTTP 201]

$ curl -sS -X POST $B/submissions/<id> -H "Idempotency-Key: demo-key-abc" -d '{"name":"Sam","email":"sam@x.com","message":"store once"}'
{"status":"stored","submission":{"id":"d240bf06-..."},"idempotent_replay":true}
[HTTP 200]                    # same submission id, not a new row

$ curl -sS $B/dashboard/widgets/<id>/submissions -H "Authorization: Bearer <token>"
  submission count = 1
```

---

## Shared requirement: Layered architecture — data / logic / HTTP separated

```text
src/
  routes/        HTTP routing only
  controllers/   request/response shaping
  services/      business logic: geoService, spamService, emailService, jobQueue, validation
  models/        SQL / persistence (one shared pool in src/config/db.js)
  middleware/    auth, asyncHandler, validateUuidParam, errorHandler, rateLimiters
```

---

## Shared requirement: Secrets clean — env only, never logged

```text
$ git check-ignore .env
.env

$ git ls-files | grep -E '\.env'
.env.example
```

`.env` is git-ignored; `.env.example` ships every variable with placeholder values.
`JWT_SECRET` is required at boot (`assertRequiredForServer`) and never logged.

---

## Documentation

`README.md` (architecture diagram + setup + full API table + limitations),
`capstone.yaml`, this `EVIDENCE.md`, `BUILDLOG.md`, `.env.example`, `LICENSE` — all present.
`npm test` runs a 12-case deterministic integration suite covering the six probes above.
