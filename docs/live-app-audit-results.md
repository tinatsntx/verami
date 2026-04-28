# Live App Audit Results

Date: 2026-04-24

## What Was Tested

- Local browser URL: `http://localhost:3000`
- Backend URL: `http://127.0.0.1:4000`
- Test account: `browser-audit@example.com`
- Test phone: redacted disposable number ending in `1010`
- Database: dedicated non-production audit Postgres
- Browser path: launch gate, login, complete onboarding, phone verification, RCFA Quick 44 items, Chemistry handoff, membership, dashboard, messages, matches, Date Stakes, verification, payments, privacy, settings, credentials, admin, admin ops, logout, re-login, public legal/preferences/subscription pages.

## What Was Fixed

- Added non-production-only dev auth so local browser QA can log in without Google OAuth secrets.
- Added non-production-only launch-gate bypass for local Browser Use QA where precise geolocation is unavailable.
- Forced authenticated API/session requests to use `cache: "no-store"`.
- Routed admin ops calls through shared authenticated backend API helpers.
- Fixed RCFA `COMPLETED` status handling in relationship summary and next-best-action logic.
- Fixed public email preferences encoding.
- Gated Date Stakes dashboard summary fetch on authenticated session readiness to avoid expected 401 console noise.

## Commands Run

- `npm run test --workspace apps/web -- src/api/session.test.ts`
- `npm run typecheck --workspace apps/web`
- `npm run build --workspace apps/web`
- `npm run test --workspace apps/web -- src/api/session.test.ts src/api/http.auth.test.ts`
- `npm run test --workspace apps/web -- src/routes/admin/OpsPage.test.tsx`
- `npm run test --workspace apps/web -- src/api/session.test.ts src/api/http.auth.test.ts src/routes/admin/OpsPage.test.tsx`
- `npm run test --workspace apps/backend -- src/services/relationshipProfile.test.ts src/services/dashboardOperator.test.ts`
- `npm run typecheck --workspace apps/backend`
- `npm run typecheck --workspace apps/web`
- `npm run build --workspace apps/web`
- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run build`

## Test Results

- Web session/API/admin focused tests: passed.
- Backend relationship profile/dashboard operator focused tests: passed.
- Web typecheck: passed.
- Backend typecheck: passed after stopping the running backend process that had locked Prisma's Windows query engine DLL.
- Web production build: passed with the existing large chunk warning.
- Root lint/typecheck/test/build: passed.

## Browser Results

- Onboarding completed through RCFA and membership.
- Dashboard no longer shows `Complete RCFA Quick` after RCFA completion.
- Dashboard relationship profile no longer says `RCFA is still incomplete` after RCFA completion.
- Verification checklist shows phone verification as ready after settling; selfie remains the next action.
- Admin ops loads without the prior HTML/JSON parse failure.
- Preferences page title and footer no longer contain replacement characters.

## Screenshots And Artifacts

Directory: `docs/audit-artifacts/2026-04-24-full-live-browser/`

Key evidence:

- `19-rcfa-complete.png`
- `21-membership.png`
- `49-protected-callback-relogin-after-wait.png`
- `51-admin-ops-final-after-api-fix.png`
- `67-dashboard-home-after-rcfa-fix.png`
- `68-dashboard-verification-after-state-fix.png`
- `69-public-preferences-after-encoding-fix.png`
- `70-admin-ops-after-restart.png`

## Remaining Risks

- A deployed production/staging comparison was not run because no live URL or test production credentials were provided.
- Mobile viewport testing was not completed; Browser Use did not expose viewport resize before the browser pane became unavailable.
- Real PayPal, SMS, email, identity media upload, and destructive admin flows were not executed.
- Local Date Stakes session-guard fix was validated by build/typecheck after the Browser Use pane became unavailable; rerun this route in browser when the pane is reopened.
- The local environment still emits a SendGrid API-key shape warning if an invalid `SENDGRID_API_KEY` value is inherited.

## 2026-04-27 Gap-Closure Pass

This pass targeted the gaps above without using real customer data, triggering payments, sending messages, uploading real identity media, or executing destructive admin actions.

### Production And Deployment Comparison

- Public production smoke was run against the repo defaults:
  - API: `https://duet-concierge.onrender.com`
  - Web: `https://verami-intake-web-node.onrender.com`
- Render metadata was checked with `RENDER_API_KEY` present and secret values redacted:
  - Verami API: deploy `dep-d7l82dvlk1mc73b1dqvg`, status `live`, commit `2f625e1e5498831f6f498a4774e9fa8455462aa9`
  - Verami Intake Web: deploy `dep-d7kirs5ckfvc73btgsh0`, status `live`, commit `2f625e1e5498831f6f498a4774e9fa8455462aa9`
  - Verami Landing: deploy `dep-d7kirrtckfvc73btgsdg`, status `live`, commit `2f625e1e5498831f6f498a4774e9fa8455462aa9`
- A true authenticated production-vs-staging account comparison remains blocked until a staging URL and disposable test credentials are supplied. Existing Render PR preview services are branch previews, not a reliable current staging environment for this branch.

### Mobile Browser Coverage

- Local web was started at `http://127.0.0.1:5173`.
- Browser automation ran the app at `390x844` through:
  - launch gate
  - account/phone verification with routed mock OTP responses
  - profile basics
  - location
  - preferences
  - review/consent
  - intake submit
  - RCFA Quick completed state
  - Chemistry handoff
- Final mobile URL: `http://127.0.0.1:5173/intake/chemistry`.
- Result: no failed browser requests. Console output contained only React Router future-flag warnings.

### Safe Provider And Destructive-Flow Coverage

- PayPal: safe backend authorization/rate-limit coverage was run; no real PayPal approval or payment was executed.
- SMS/email: SMS policy and Twilio keyword handling tests were run; no outbound SMS or email was sent.
- Identity media: face-check route tests exercised disposable in-memory file uploads, nonce validation, and expired-session handling; no real identity media or third-party identity vendor flow was used.
- Admin/operator: admin ops UI tests covered action creation/update and export/control visibility with mocked data; no destructive production admin action was executed.

### Commands Run

- `npm run release:smoke:live`
- `npm run release:smoke:live-ui`
- Render REST API checks for owners, Verami services, and latest deploy metadata
- Browser automation against `http://127.0.0.1:5173` at `390x844`
- `npm run test --workspace apps/backend -- src/routes/paypal.authz.test.ts src/routes/identityFaceCheck.test.ts src/routes/identitySelfieSession.test.ts src/routes/phoneVerificationGuardrails.test.ts`
- `npm run test --workspace packages/api -- tests/smsPolicy.test.ts tests/twilioKeyword.test.ts`
- `npm run test --workspace apps/web -- src/api/identity.test.ts src/utils/faceCheckState.test.ts src/routes/admin/OpsPage.test.tsx`

### Gap-Closure Test Results

- Public live smoke: passed.
- Public live UI smoke: passed.
- Mobile browser onboarding: passed.
- Backend provider-boundary tests: passed for PayPal rate limiting and face-check routes; DB-backed selfie/phone suites skipped because `DATABASE_URL` is unset.
- SMS policy/Twilio keyword tests: passed.
- Web identity/admin tests: passed.

### Gap-Closure Screenshots And Artifacts

Directory: `docs/audit-artifacts/2026-04-27-gap-closure/`

- `mobile-01-launch-gate.png`
- `mobile-02-basics.png`
- `mobile-03-review-consent.png`
- `mobile-04-rcfa-complete.png`
- `mobile-05-chemistry.png`
- `prod-01-launch-gate-desktop.png`
- `prod-02-login-desktop.png`
- `vite-web.out.log`
- `vite-web.err.log`

### Remaining Risks After Gap Closure

- Authenticated production/staging onboarding cannot be completed until a real staging URL plus disposable login/OTP method is available.
- Real PayPal approval, SMS delivery, email delivery, third-party identity verification, and destructive admin paths still require explicit manual confirmation and a sandbox/test account. They should be tested only in sandbox or a disposable non-production environment.
- The local Browser Use in-app pane still reported unavailable during setup; the pass used Playwright browser automation after that backend failed.

## 2026-04-28 Real-Pilot Signoff Prep

This pass targeted the remaining "not a full real-pilot signoff yet" items without sending provider traffic, approving payments, sending SMS/email, uploading identity media, or executing destructive admin actions.

### Safe Checks Completed

- Public live smoke still passes for the configured API and intake web targets.
- Public live UI smoke still passes through the launch gate to the login redirect.
- Render environment key inventory was rechecked with values redacted.
- Release preflight was run locally and failed closed, as expected, because protected signoff inputs were not available in this shell.

### Production/Staging Auth Blockers

- No stable staging URL with disposable credentials was available in-session.
- No disposable production/staging login or OTP method was available in-session.
- Protected admin signoff endpoints returned unauthorized without `RELEASE_SIGNOFF_ADMIN_TOKEN`.
- The local runner has Node/npm version drift from the release contract, and the current worktree includes unrelated dirty files.
- `DATABASE_URL`, release SHA, environment label/tag, expected launch mode, live confirmation token, and non-production database confirmation token were not exported locally.

### Provider Blockers

- PayPal: sandbox/live approval was not executed because no sandbox buyer credentials and no explicit action-time confirmation were available.
- SMS: no Twilio delivery test was executed because no disposable recipient and explicit send confirmation were available.
- Email: no SendGrid/SMTP delivery test was executed because no disposable recipient and explicit send confirmation were available.
- Identity: no third-party identity-media flow was executed because no sandbox identity fixture/media and explicit upload confirmation were available.
- Destructive admin flows were not executed; these still require final confirmation screens plus explicit operator approval.

### PayPal Configuration Finding

The backend API owns `/api/paypal`, but the redacted Render key inventory shows the PayPal keys on the intake web service and not on the API service. That is a deployment-risk finding because membership checkout and webhook handling depend on backend PayPal configuration, not only frontend configuration.

Runtime safety now fails closed in production when PayPal is selected but the backend is missing PayPal client credentials, webhook ID, or a valid verified membership Billing Plan ID.

### Commands Run

- `npm run release:smoke:live`
- `npm run release:smoke:live-ui`
- `npm run release:preflight:live`
- `npm run test --workspace apps/backend -- src/bootstrap/runtimeSafety.test.ts`
- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run build`
- Render REST API environment-key inventory for Verami API and Verami Intake Web, with values redacted from the report.

### Artifacts

- `docs/release-signoff/2026-04-28-phase-2-10-preflight.json`

### Remaining Required For Real-Pilot Signoff

- Confirm target: production with a disposable test account, or provide a stable staging URL.
- Provide disposable login/OTP credentials.
- Provide sandbox PayPal buyer credentials and explicit confirmation before creating or approving any subscription.
- Provide disposable SMS and email recipients plus explicit confirmation before sending.
- Provide identity sandbox fixture/media plus explicit confirmation before upload.
- Provide `RELEASE_SIGNOFF_ADMIN_TOKEN`, safe non-production `DATABASE_URL`, release SHA, env label/tag, expected launch mode, and required confirmation tokens.
- Run the managed release lane or `npm run release:signoff:live` only after the protected inputs are present.

## Commit SHA

Pending until commit is created.
