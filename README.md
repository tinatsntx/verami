# Verami Monorepo

AI-first dating app with an **AI concierge** front door and escrow-backed date stakes. This repo runs as an npm workspace: backend API (Express + TypeScript), web intake wizard (Vite + React), Expo mobile client, and shared packages.

> Defaults: **Beta region: Texas statewide**, **Stake: $5**, **Plan: $19/mo trial**, **Trial length: `TRIAL_DAYS = 7` (from `@duet/shared`)**. Override via environment variables validated by `@duet/config`.

## Canonical backend

The canonical production member backend is `apps/backend`.

- Add new member product routes there.
- Treat `packages/api` as legacy-only unless a route family is explicitly documented otherwise.
- See [docs/production/canonical-backend.md](docs/production/canonical-backend.md) and [docs/production/route-ownership.md](docs/production/route-ownership.md).

## Quick Start

### Prerequisites
- Node.js 20+
- npm 10+
- Docker (for Postgres + pgvector)
- OpenAI + PayPal sandbox credentials

### 1. Install dependencies
```bash
npm install
```
This resolves all workspace packages (`apps/*`, `packages/*`).

### 2. Bring up infrastructure
```bash
cd infra
docker compose up -d
psql postgresql://duet:duet@localhost:5432/duet -f migrations/001_init.sql
```
- Postgres: `localhost:5432` (duet/duet)
- Adminer: http://localhost:8080 (server: db)

### 3. Configure environment
Backend expects `.env` (see `apps/backend/.env` for current values). Minimum keys:
```
OPENAI_API_KEY=...
DATABASE_URL=postgresql://duet:duet@localhost:5432/duet
JWT_SECRET=your-long-secret
PAYMENTS_PROVIDER=paypal
PAYPAL_CLIENT_ID=...
PAYPAL_CLIENT_SECRET=...
PAYPAL_WEBHOOK_ID=...
```
Optional dev helper: set `ALLOW_DEV_IMPERSONATION=true` (non-production only) to keep header-based user spoofing for local/manual testing. Production always requires Bearer JWT.
Admin endpoints require a JWT with `roles` including `admin`; optionally set `ALLOW_DEV_ADMIN_BASIC=true` in non-production to keep legacy Basic auth for local tooling.
Production startup now fails closed if either of those bypass flags is enabled.
Abuse guardrails (optional rollout):
- `ABUSE_GUARDRAILS_ENABLED=1`
- `JOB_SOLICITATION_COOLDOWN_THRESHOLD=3`
- `JOB_SOLICITATION_COOLDOWN_SECONDS=86400`

Trust/assessment rollout flags:
- `FEATURE_RCFA_ENABLED`
- `FEATURE_RCFA_MATCH_RANKING_ENABLED`
- `FEATURE_RCFA_EXPLANATIONS_ENABLED`
- `ID_AGE_CHECK_ENABLED`
- `SELFIE_AGE_GATE_ENABLED`
- `FACE_CHECK_ENABLED`
- `CHEMISTRY_ENABLED`

Explicit production trust modes:
- `TRUST_MODE_PHONE_VERIFICATION`
- `TRUST_MODE_SELFIE_REVIEW`
- `TRUST_MODE_SELFIE_AGE_GATE`
- `TRUST_MODE_ID_AGE_CHECK`
- `TRUST_MODE_FACE_CHECK`
- `TRUST_MODE_CHEMISTRY`
- `TRUST_MODE_CREDENTIAL_CLAIMS`
- `TRUST_MODE_LAUNCH_GATE`

Pilot launch controls:
- `PILOT_WAITLIST_ONLY`
- `PILOT_REGION_DISABLED`
- `PILOT_ADMITS_PAUSED`
- `PILOT_INVITES_PAUSED`
- `PILOT_NEW_MEMBER_DAILY_CAP`
- `PILOT_ACTIVE_MEMBER_CAP`
- `PILOT_FALLBACK_MESSAGE`

Ops thresholds:
- `REPORT_SLA_WARNING_MINUTES`
- `REPORT_SLA_CRITICAL_MINUTES`
- `CONCIERGE_BACKLOG_WARNING_COUNT`
- `PURGE_BACKLOG_WARNING_COUNT`
- `VERIFICATION_FAILURE_SPIKE_THRESHOLD`

Stub-backed ID-age and selfie-age features, the `/v1/verify` mock flow and mock document verification are blocked in production by default. Override only intentionally with `ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION=true`.

### CORS (fail closed)
- Configure `ALLOWED_ORIGINS` as a comma-separated list (no spaces) of allowed browser origins.
- Production will block all cross-origin requests if `ALLOWED_ORIGINS` is empty.
- Dev defaults allow localhost ports 5173/4173/3000 when `NODE_ENV` is not production.
- OTP: set `OTP_TEST_MODE=true` only for automated tests to return debug codes. In production this must remain `false`; OTP endpoints are rate limited and lock out after repeated failures.
Web intake expects `VITE_API_BASE_URL` (see `apps/web/.env.example`). Mobile `.env` mirrors `API_URL` pointing to the backend.

### Launch gating (Texas statewide beta)
The public beta is open across Texas. The backend evaluates GPS first, then a Texas ZIP/state signal, then IP as a fallback. People outside Texas may still use the nationwide waitlist when access is not yet available in their state. VPNs are not blocked automatically; IP and GPS mismatches are flagged for risk-based step-up review.

Backend env config (apps/backend):
```
ALLOWED_COUNTRY_CODES=US
PILOT_REGION_KEY=texas
PILOT_REGION_NAME=Texas
PILOT_CENTER_LAT=31.0000
PILOT_CENTER_LNG=-99.9000
PILOT_RADIUS_MILES=450
GEO_MISMATCH_THRESHOLD_MILES=100
GEO_MAX_ACCURACY_METERS=5000
PILOT_STATE_CODES=TX
PILOT_ZIP_PREFIXES=733,750,751,752,753,754,755,756,757,758,759,760,761,762,763,764,765,766,767,768,769,770,771,772,773,774,775,776,777,778,779,780,781,782,783,784,785,786,787,788,789,790,791,792,793,794,795,796,797,798,799,885
```

Key endpoints:
- `POST /v1/launch/geo-check` to evaluate the current location.
- `POST /v1/launch/waitlist` to register users outside Texas when access is not yet available in their state.

Frontend routes:
- `/launch-gate` prompts for location or ZIP before onboarding.
- `/waitlist` captures email/phone for users outside Texas.

### 4. Run services
```bash
# Terminal 1 - backend API
npm run dev:backend

# Terminal 2 - backend worker (domain event publisher)
npm run dev:backend:worker

# Terminal 3 - backend cron runner (scheduled business jobs)
npm run dev:backend:cron

# Terminal 4 - web intake wizard
npm run dev --workspace apps/web

# Terminal 5 (optional) - mobile client (Expo)
npm run dev:mobile
```
Backend listens on `http://127.0.0.1:4000` by default; the web wizard proxies to this origin. Expo opens the project dashboard for simulators or Expo Go.

### Helpful scripts
| Command | Description |
| --- | --- |
| `npm run build` | Build all workspaces that define a `build` script |
| `npm run typecheck` | Run TypeScript checks across workspaces |
| `npm run lint` | Execute ESLint (placeholder until rules land) |
| `npm run fmt:check` | Verify Prettier formatting |
| `npm run fmt` | Format with Prettier |
| `npm run test` | Aggregate unit test targets (backend wired, more TBD) |
| `npm run bootstrap` | Install deps and generate Prisma clients |
| `npm run dev:backend` / `dev:web` / `dev:api` | Run individual apps |

## Release checklist

- `npm run release:signoff`
- Review `/admin` -> `Trust`, `Moderation`, and `Pilot`
- Review `/admin/ops`
- Confirm worker + cron health, moderation queue health, and privacy backlog health
- Record the result in [docs/release-grade-signoff.md](docs/release-grade-signoff.md)

## Sprint 0 (Verami Platform) Quickstart

The new Verami services live alongside the legacy Duet stack. Use the provided Make targets for consistent workflows:

```bash
make install          # install workspaces
make dev-api          # run packages/api locally
make lint             # repo-wide lint
make typecheck        # TypeScript
make test             # aggregated tests
```

Seed feature flags after Postgres is available:

```bash
npm run db:seed --workspace packages/api
```
| `npm run db:migrate` | Reserved for Prisma migrations (currently TODO) |
| `npm run db:seed` | Reserved for deterministic seed data (currently TODO) |

### Tests
Install Playwright browsers once (required for the E2E suite):
```bash
npx playwright install --with-deps
```
Run the backend API suite:
```bash
npm run test:api
```
Backend test runs (`npm run test --workspace apps/backend`) require a reachable `DATABASE_URL`. If the database is missing locally, DB-backed suites are skipped unless `REQUIRE_DB=1` is set.
Run the Playwright E2E suite:
```bash
npm run test:e2e
```

### Request tracing & health checks
- Both APIs emit one structured log per request that includes `requestId`, method, path, status, and duration. `apps/backend` logs JSON to stdout; `packages/api` uses Pino (stdout).
- Every response includes `X-Request-Id`; reuse it when correlating logs.
- Health endpoints:
  - Legacy API (apps/backend): `GET http://127.0.0.1:4000/health` → `{ ok, service: "duet-backend", gitSha?, timestamp }`
  - Verami API (packages/api): `GET http://127.0.0.1:4000/health` when running that service → `{ ok, service: "verami-api", gitSha?, timestamp }`
- To view logs locally, start the service (`npm run dev:backend` or `npm run dev:api`) and exercise endpoints; structured lines will appear in the terminal.

### Render blueprint
Sprint 0 ships a Render blueprint under `infra/render/render.yaml`. The canonical HTTP service remains `duet-api`, with separate worker and cron services for background processing. Apply it with `render blueprint apply infra/render/render.yaml` and verify `/health` plus the background services after sync.

### Membership checkout (PayPal)
- Payments provider flag: set `PAYMENTS_PROVIDER=paypal` (default). Stripe is legacy and not mounted unless explicitly enabled.
- Backend exposes `GET /api/paypal/plans` to return launch pricing (`Free Core`, `Founding Verified`, `Verified`) and current Founding seat availability.
- Backend exposes `POST /api/paypal/subscriptions` (body `{ tier?: "FOUNDING_VERIFIED" | "VERIFIED" }`) and returns `{ approveUrl, subscriptionId, tier }`; redirect the user to `approveUrl`.
- After PayPal approval, the app calls `GET /api/paypal/subscriptions/:id` (or `/subscribe/success` in web) to confirm, upsert `paypal_subscriptions`, and set `plan_status` (`active_trial` or `active_paid` based on PayPal billing info).
- PayPal webhooks land on `POST /api/paypal/webhook` (raw body). Signature is verified with `PAYPAL_WEBHOOK_ID`; events are logged to `paypal_webhook_events` with hashes for idempotency. Key event handling: `BILLING.SUBSCRIPTION.ACTIVATED` (active_trial/active_paid), `BILLING.SUBSCRIPTION.CANCELLED` (canceled), `BILLING.SUBSCRIPTION.SUSPENDED` / `PAYMENT.SALE.DENIED` (past_due).
- Protected API routes can opt into `requireMembership()`; concierge + date-stakes routes stay paid-lane only, while `/v1/matches/*` remains available as Free Core.

### Date stakes
- PayPal-only: `POST /api/stakes/hold` creates an `intent=AUTHORIZE` PayPal order for $5, inserts a `stake_intents` row (`provider='paypal'`, `status='pending_approval'`), and returns `{ approveUrl, orderId, stakeIntentId }`.
- Redirect the member to `approveUrl` (sandbox checkout). PayPal returns with `token=<orderId>`.
- `POST /api/stakes/confirm` `{ orderId }` authorizes the order, stores `paypal_authorization_id`, and marks the row `authorized` (`auth_expires_at = now + 29d`).
- `POST /api/stakes/capture` `{ stakeIntentId }` captures; `POST /api/stakes/void` (or `/void/:id` for admins) voids. `GET /api/stakes/active` lists pending/authorized holds.
- Test with sandbox buyers on `https://www.sandbox.paypal.com`; verify `stake_intents` transition `pending_approval → authorized → captured/voided`.

### Identity verification (Sprint 4)
- **Env vars**: set Twilio + selfie storage secrets (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`, `SELFIE_BUCKET_URL`, `SELFIE_BUCKET_REGION`, `SELFIE_BUCKET_ACCESS_KEY`, `SELFIE_BUCKET_SECRET_KEY`, `SELFIE_CAPTURE_BASE_URL`). The selfie helper currently writes to `uploads/selfies` and returns local URLs, so you can swap in S3/GCS later without touching the API surface.
- **Phone verification** (`twilioVerify.ts`):
  - `POST /api/identity/phone/start` `{ userId, phoneNumber }` normalizes to E.164, saves `phone_number`, and triggers Twilio Verify SMS.
  - `POST /api/identity/phone/check` `{ userId, phoneNumber, code }` confirms the OTP, sets `phone_verified=true` + `phone_verified_at`.
- **Selfie sessions**:
  - `POST /api/identity/selfie/session` `{ userId }` returns `{ token, captureUrl }`. Render `captureUrl` as a QR; the mobile landing uses the token.
  - `GET /api/identity/selfie/session/:token` validates the QR session (status/expires).
  - `POST /api/identity/selfie/upload` multipart (`token`, `file`) stores the selfie, marks the session `completed`, and sets the user’s `selfie_status='pending'`.
  - `GET /api/identity/status?userId=` returns `{ phoneVerified, selfieStatus, selfieReviewReason }` for polling UI.
- **Auto-review** (recommended): set `AUTO_VERIFY_SELFIES=1` to review selfies asynchronously after upload (non-blocking). It uses `sharp` quality heuristics + a lightweight blur check (no face recognition) and updates `selfie_status` to `approved`, `rejected`, or `needs_manual_review` with `selfie_review_reason` + `selfie_last_checked_at`.
- **Scheduled fallback**: `npm run selfie:verify --workspace apps/backend` loads `selfie_status='pending'` users and applies the same checks. On Render, run this via a Cron Job if you prefer an out-of-process worker.
- **Admin helpers**: `GET /api/identity/admin/selfies/pending`, `POST /api/identity/admin/selfies/:userId/approve`, and `POST /api/identity/admin/selfies/:userId/reject` offer manual overrides.
- **Stakes gating**: `requireBasicIdentity()` now guards `POST /api/stakes/hold`; members must have `phone_verified=true` and `selfie_status='approved'` before creating a PayPal hold. Handle `403` responses on the frontend by routing users back to the phone/selfie steps.
- **Frontend hints**:
  - Web wizard: add a phone step (start/check endpoints) and a QR selfie step that polls `/api/identity/status`.
  - Mobile/expo: open via QR token, call the session + upload endpoints, and show a confirmation screen.
## Repository Layout
- `apps/backend`: Express API (OTP, consent, verification, deterministic match engine)
- `apps/web`: Vite/React intake wizard with shared Zod validation + Tailwind UI
- `apps/mobile`: Expo React Native client (legacy concierge chat flow)
- `packages/config`: Zod-powered environment loader shared across services
- `packages/shared`: Shared types and Zod schemas (intake, OTP, verification, etc.)
- `infra`: Docker compose + SQL bootstrap
- `docs`: Audit, refactor plan, architecture, security, privacy notes

## Launch Readiness Docs
- [Privacy Center](docs/PRIVACY_CENTER.md)
- [Incident Response](docs/runbooks/incident-response.md)
- [Feature Rollback](docs/runbooks/feature-rollback.md)
- [Threshold Tuning](docs/runbooks/threshold-tuning.md)
- [Security Review Checklist](docs/SECURITY_REVIEW_CHECKLIST.md)
- [Rollout Plan](docs/LAUNCH_PLAN.md)
- [Face Check + Chemistry](docs/FACECHECK_CHEMISTRY.md)
- [Canonical Backend](docs/production/canonical-backend.md)
- [Route Ownership](docs/production/route-ownership.md)
- [Trust Modes](docs/production/trust-modes.md)
- [Retention Matrix](docs/production/retention-matrix.md)
- [Ship Log](docs/production/ship-log.md)
- [Release Sign-Off](docs/release-grade-signoff.md)

## Current Status
- ? Repo-level tooling scaffolding (`eslint`, `prettier`, workspace scripts)
- ? Typed env loader consumed by backend & shared packages
- ? Multi-step intake wizard (web) wired to shared schemas + draft persistence endpoint
- ? Deterministic match engine (no LLM) + explainability reasons/conflicts
- ? OTP + consent + mock verification endpoints with shared validation
- ? Persist intake drafts beyond process memory (move to Prisma)
- ? Wire automated tests (Vitest, Supertest, Playwright) and CI workflow

## Troubleshooting
- `npm install` fails with `workspace:` errors ? ensure you are at repo root with npm 10+. Packages now use `file:` specs for local deps.
- Web wizard cannot reach API ? confirm backend runs on `127.0.0.1:4000` and adjust `VITE_API_BASE_URL` for simulators/emulators if needed.
- PayPal/OpenAI missing ? set env vars or the backend will throw at startup (env loader enforces presence).

---
Starter scaffold originally generated 2025-08-08. This iteration adds typed env management, validation middleware, deterministic matching, OTP/verification endpoints, and the new web intake wizard.
## Verification (mock)

```bash
curl -X POST http://127.0.0.1:4000/v1/verification/document/start \\
  -H "Content-Type: application/json" \\
  -d '{"email":"test@example.com","documentType":"drivers_license"}'

curl "http://127.0.0.1:4000/v1/verification/status?email=test@example.com"
```

## Phone verification

- Set `PHONE_VERIFICATION_PROVIDER=mock` (default) to exercise the flow locally without Twilio. The mock provider uses `PHONE_VERIFICATION_MOCK_CODE` (default `000000`).
- To use Twilio Verify, add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_VERIFY_SERVICE_SID`, then set `PHONE_VERIFICATION_PROVIDER=twilio`.

```bash
curl -X POST http://127.0.0.1:4000/v1/verification/phone/start \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","phone":"+15555550123"}'

curl -X POST http://127.0.0.1:4000/v1/verification/phone/check \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","phone":"+15555550123","code":"123456"}'

curl "http://127.0.0.1:4000/v1/verification/phone/status?email=test@example.com"
```


## CI & Security
- GitHub Actions workflow (.github/workflows/ci.yml) runs npm ci, typecheck, lint, backend API tests, installs Playwright browsers, and executes the Playwright E2E suite on pushes and pull requests targeting main, master, or develop.
- Helmet automatically enables HTTP security headers when NODE_ENV=production; development builds remain unchanged.
- CSRF protection is active when ENABLE_CSRF=true or in production; fetch a token via GET /v1/csrf-token and include it with unsafe requests.
- CSRF is disabled by default for local development and automated tests; set ENABLE_CSRF=true in your environment to exercise the flow locally.
- In production deployments, set ENABLE_CSRF=true (or rely on NODE_ENV=production) so cookie-based CSRF defenses are enforced.
- Emergency kill switches: set `KILL_SWITCH_<FLAG>=true` (for example `KILL_SWITCH_OPENING_MOVES_V1=true`) and restart the API to immediately disable a feature without mutating the database.

## Lifestyle feature flag
- LIFESTYLE_STRICT (default false): when true, strict keys act as hard filters (only when both sides have the field); missing data never rejects.
- LIFESTYLE_STRICT_KEYS (CSV; default smoking): which lifestyle keys are strict (e.g., smoking,wantsKids).
- LIFESTYLE_WEIGHT (default 0.30): soft scoring weight for lifestyle similarity.
- Dev toggles:
  - `npm run strict:on` (turns on strict mode for the backend dev server)
  - `npm run strict:off` (returns to soft scoring only)

## Incognito mode (Sprint 2)
- Feature flag `incognito_mode_v1` (enabled in non-production by default) hides profiles from browse/search unless they are public, already liked by the viewer, liked the viewer, or were concierge curated.
- Toggle via `PATCH /profiles/me/incognito`; fetch status with `GET /profiles/me`.
- Feed/search/mutuals live under `/profiles/*` and emit metrics (`incognito.toggle.count`, `incognito.reveal.count`) plus domain events (`incognito.toggled`, `like.sent`).
- Mobile client ships a settings toggle and banner reminding members that liking someone reveals their profile.
- Seeding:
  - `npm run seed:candidates` (dev-only; guarded by NODE_ENV !== 'production' and SEED_CANDIDATES=true)

## WebRTC voice/video (Sprint 3)
- Feature flag `webrtc_calls_v1` (auto-enabled for dev/staging) gates the new `/voice/calls` API: create sessions, exchange ephemeral signaling tokens, end calls, submit feedback, and file reports.
- TURN/STUN configuration lives in `.env` (`STUN_URIS`, `TURN_URIS`, `TURN_STATIC_SECRET`, `RTC_SIGNALING_SECRET`, `RTC_SIGNALING_URL`). Local defaults point to `coturn` running on localhost.
- Run the dedicated signaling service alongside the API:
  ```bash
  # health endpoint on http://localhost:4200/health
  npm run dev --workspace packages/rtc
  ```
- Coturn Terraform module now emits the TURN URI + admin credentials. Rotate `turn_secret` to invalidate long-term credentials.
- Metrics: `call.start.counter`, `call.duration.seconds`, `call.drop.rate`, and `turn.usage.rate` feed into OTEL.
- Mobile UI includes a pre-call sheet, in-call HUD (duration, rapid end, report), and post-call feedback tied to `/voice/calls/:id/feedback` and `/reports`.

## CORS & CSRF
- Set `FRONTEND_ORIGIN=https://<your-static-site>.onrender.com` so the backend accepts browser requests from the static domain.
- CSRF protection is active when `ENABLE_CSRF=true` or `NODE_ENV=production`.
- The frontend fetches `/v1/csrf-token` and includes the `X-CSRF-Token` header automatically for unsafe requests.

## CORS & CSRF in production
- BACKEND env: FRONTEND_ORIGIN (exact static URL, no trailing slash), ENABLE_CSRF=true
- STATIC SITE env: VITE_API_BASE_URL=https://<your-api>.onrender.com
- Preflight must succeed because Access-Control-Allow-Origin is NOT '*' when credentials are used
- /v1/csrf-token exists even when CSRF is disabled (returns null)

## Cross-site CORS & CSRF
- BACKEND (Web Service) env:
  - FRONTEND_ORIGIN=https://<your-static-site>.onrender.com # exact, no trailing slash
  - ENABLE_CSRF=true
- STATIC SITE env:
  - VITE_API_BASE_URL=https://<your-api>.onrender.com
- With credentials, CORS cannot use "*".
- CSRF cookie uses SameSite=None; Secure for cross-site requests.
- Token endpoint: GET /v1/csrf-token (always available; returns null when CSRF disabled).


- PayPal alternative: `POST /api/paypal/subscriptions` starts checkout for `FOUNDING_VERIFIED` (seat-capped, if configured) or `VERIFIED` (default). PayPal sends the member back to `/subscribe/success?subscription_id=...`, where the frontend calls `GET /api/paypal/subscriptions/:id` to finalize and persist status.
- Plan bootstrap: run `tsx scripts/paypal/createPlan.ts` to create both Founding (`$7`) and Verified (`$19`) plans. The script prints exact env var assignments (`PAYPAL_PLAN_ID_FOUNDING_VERIFIED`, `PAYPAL_PLAN_ID_VERAMI_MONTHLY`) you should copy into Render. Plan IDs must be real PayPal IDs (`P-...`), not labels.
- Webhooks: point PayPal sandbox webhooks at `https://<api>/api/paypal/webhook`. Events are signature-verified (`PAYPAL_WEBHOOK_ID`) and update `plan_status` automatically (Activated → trial/paid, Cancelled → canceled, Suspended/Payment failures → past_due). All payloads are logged in `paypal_events` for debugging/idempotency.

## Native iPhone app

[Verami for iPhone](apps/ios/README.md) is the SwiftUI client in `apps/ios`. Open its checked-in Xcode project to run the labeled preview, or see its release guide for the new native sign-in deployment requirements.
