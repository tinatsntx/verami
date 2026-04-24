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

## Commit SHA

Pending until commit is created.
