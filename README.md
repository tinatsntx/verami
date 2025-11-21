# Duet Concierge Monorepo

AI-first dating app with an **AI concierge** front door and escrow-backed date stakes. This repo runs as an npm workspace: backend API (Express + TypeScript), web intake wizard (Vite + React), Expo mobile client, and shared packages.

> Defaults: **Pilot city: Dallas**, **Stake: $5**, **Plan: $19/mo trial**, **Trial length: `TRIAL_DAYS = 7` (from `@duet/shared`)**. Override via environment variables validated by `@duet/config`.

## Quick Start

### Prerequisites
- Node.js 20+
- npm 10+
- Docker (for Postgres + pgvector)
- OpenAI + Stripe credentials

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
STRIPE_SECRET_KEY=...
STRIPE_PRICE_MONTHLY=price_123
```
Web intake expects `VITE_API_URL` (see `apps/web/.env.example`). For legacy `/v1/*` endpoints, set `VITE_LEGACY_API_URL` (defaults to the same local backend). Mobile `.env` mirrors `API_URL` pointing to the backend.

### 4. Run services
```bash
# Terminal 1 - backend API
npm run dev:backend

# Terminal 2 - web intake wizard
npm run dev --workspace apps/web

# Terminal 3 (optional) - mobile client (Expo)
npm run dev:mobile
```
Backend listens on `http://127.0.0.1:4000` by default; the web wizard proxies to this origin. Expo opens the project dashboard for simulators or Expo Go.

### Helpful scripts
| Command | Description |
| --- | --- |
| `npm run build` | Build all workspaces that define a `build` script |
| `npm run typecheck` | Run TypeScript checks across workspaces |
| `npm run lint` | Execute ESLint (placeholder until rules land) |
| `npm run fmt` | Verify Prettier formatting |
| `npm run test` | Aggregate unit test targets (backend wired, more TBD) |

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
Run the Playwright E2E suite:
```bash
npm run test:e2e
```

### Render blueprint
Sprint 0 ships a Render blueprint under `infra/render/render.yaml` that provisions the API + web services with the same `sk_test`/`pk_test` keys from `.env.example`. Apply it with `render blueprint apply infra/render/render.yaml` and hit `/health/stripe` to verify Render surfaced the env vars.

### Membership checkout (Sprint 1)
- Backend exposes `POST /api/stripe/checkout-session` and `POST /api/stripe/portal-session`. Provide `{ userId }` and you’ll receive a hosted Stripe URL—`checkout-session` starts the $19/mo plan with a 7-day trial, while `portal-session` opens the Billing Portal for updates/cancellations.
- Configure `STRIPE_VERAMI_MONTHLY_PRICE_ID` (defaults to `STRIPE_PRICE_MONTHLY`) and `FRONTEND_ORIGIN` so Redirect URLs point back to the wizard (`/membership?state=success|cancel|manage`).
- The wizard now shows “Start membership” / “Manage billing” buttons on the submission success card and dedicated Membership page (`/membership`). Buttons call the new endpoints and set `window.location.href = url`, so card data never touches our servers.
- Stripe webhooks land on `POST /api/stripe/webhook` (raw body, verified with `STRIPE_WEBHOOK_SECRET`). We handle:
  - `checkout.session.completed` → set `plan_status` to `active_trial` when the subscription is `trialing`, otherwise `active_paid`; store Stripe customer + subscription IDs.
  - `invoice.paid` → promote to `active_paid`, `invoice.payment_failed` → `past_due`, and `customer.subscription.deleted` → `canceled`.
  - Every event ID is persisted (`stripe_events` table) to guarantee idempotency. Point a Stripe Dashboard webhook to the Render API URL to keep staging/prod in sync; use `stripe listen --forward-to http://127.0.0.1:4000/api/stripe/webhook` for local testing.
- Protected API routes can opt into `requireMembership()`; `/v1/matches/*` now returns `403 membership_required` unless the user’s `plan_status` is `active_trial` or `active_paid`.

### Date stakes (Sprint 3)
- Card collection: `POST /api/stripe/setup-intent` returns a client secret scoped to the user’s Stripe customer. The web wizard (Payment Element) and mobile app (Stripe PaymentSheet) confirm the Setup Intent client-side. Webhook `setup_intent.succeeded` sets the card as the customer default and stores the payment method on the user row.
- Stakes API (all require membership and a saved card):
  - `POST /api/stakes/hold` `{ userId, dateId }` → places a manual-capture $5 auth hold (PaymentIntent metadata: `kind=date_stake`) and records a row in `stake_intents`.
  - `POST /api/stakes/capture` `{ paymentIntentId }` → captures the hold, marking the stake intent `captured`.
  - `POST /api/stakes/release` `{ paymentIntentId }` → cancels the auth, marking the intent `canceled`.
- Stripe webhooks keep stake state in sync:
  - `payment_intent.amount_capturable_updated` → `requires_capture`
  - `payment_intent.canceled` → `canceled`
  - `payment_intent.succeeded` → `captured`
- Database: `stake_intents` tracks amount, currency, PaymentIntent ID, and `auth_expires_at = created_at + 6 days` for future re-auth flows. Users now store `stripe_default_payment_method_id`.
- Testing workflow:
  1. `stripe listen --forward-to http://127.0.0.1:4000/api/stripe/webhook` (or configure the Render URL).
  2. Call `/api/stripe/setup-intent` → confirm the client secret with the Stripe CLI or Payment Element → verify the user row now has `stripe_default_payment_method_id`.
  3. Hit `/api/stakes/hold` and inspect the resulting PaymentIntent + the `stake_intents` table (status should be `requires_capture`).
  4. Use `/api/stakes/capture` (or `/release`) and verify the PaymentIntent + table update, or trigger the same via `stripe trigger payment_intent.amount_capturable_updated` etc.
- PayPal hold flow (Sprint 3 refresh):
  1. `POST /api/stakes/hold` → creates a PayPal order (`intent=AUTHORIZE`) for $5, inserts a `stake_intents` row (`provider='paypal'`, `status='pending_approval'`) and returns `{ approveUrl, orderId, stakeIntentId }`.
  2. Redirect the member to `approveUrl`. PayPal sends them back with `token=<orderId>`.
  3. `POST /api/stakes/confirm` `{ orderId }` → calls `/v2/checkout/orders/{orderId}/authorize`, stores the `paypal_authorization_id`, and marks the row `authorized` (`auth_expires_at = now + 29d`).
  4. `POST /api/stakes/capture` `{ stakeIntentId }` → captures the PayPal authorization and marks the stake `captured`. Use `POST /api/stakes/void` to void instead. Admin helpers: `GET /api/stakes/active` lists pending/authorized holds, `POST /api/stakes/void/:id` force-voids a specific stake.
  5. Test in sandbox via `https://www.sandbox.paypal.com` buyers; verify `stake_intents` rows move through `pending_approval → authorized → captured/voided`. Webhooks for `PAYMENT.AUTHORIZATION.VOIDED` can be added later to mark `expired`, but captures/voids are initiated directly via the API for now.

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
- **Background worker**: `npm run selfie:verify` (or schedule via cron) loads all `selfie_status='pending'` users, runs basic heuristics (resolution, brightness, contrast via `sharp`), and auto-approves/auto-rejects with reasons. Adjust thresholds or plug in a real model later.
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
- Web wizard cannot reach API ? confirm backend runs on `127.0.0.1:4000` and adjust `VITE_API_URL` (and `VITE_LEGACY_API_URL` when legacy routes are still served from another origin) for simulators/emulators if needed.
- Stripe/OpenAI missing ? set env vars or the backend will throw at startup (env loader enforces presence).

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


- PayPal alternative: `POST /api/paypal/subscriptions` kicks off a sandbox subscription using `PAYPAL_PLAN_ID_VERAMI_MONTHLY`. The endpoint returns `approveUrl`; redirect the browser there. PayPal sends the member back to `/subscribe/success?subscription_id=...`, where the frontend calls `GET /api/paypal/subscriptions/:id` to finalize, persist the `paypal_subscription_id`, and set `plan_status = active_trial`. Set `APP_URL` so the return/cancel URLs are correct, and configure PayPal sandbox creds (`PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, `PAYPAL_PLAN_ID_VERAMI_MONTHLY`).
- Plan bootstrap: run `tsx scripts/paypal/createPlan.ts` to create the sandbox product + plan (includes a 7-day trial + $19/month regular cycle). Copy the printed plan id into `PAYPAL_PLAN_ID_VERAMI_MONTHLY` before hitting the subscription endpoint.
- Webhooks: point PayPal sandbox webhooks at `https://<api>/api/paypal/webhook`. Events are signature-verified (`PAYPAL_WEBHOOK_ID`) and update `plan_status` automatically (Activated → trial/paid, Cancelled → canceled, Suspended/Payment failures → past_due). All payloads are logged in `paypal_events` for debugging/idempotency.
