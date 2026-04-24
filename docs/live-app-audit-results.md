# Live App Audit Results - 2026-04-24

## What was tested

Local app only. The prompt still had placeholder production/staging URL and credential fields, so I tested `http://localhost:3000` with disposable data and no real account, payment, SMS, identity, or admin-token actions.

Browser-reviewed areas:

- Launch gate, waitlist, login, terms, privacy, protected dashboard refresh, admin route exposure, and mobile launch/waitlist/login.
- Admin/operator unauthenticated access before and after the route fix.
- Full Playwright E2E coverage after fixes, including mocked pilot onboarding, concierge, dashboard privacy, admin ops, messages, matches, and intake flows.
- Follow-up in-app browser route sweep after the user correctly pointed out that mocked E2E coverage was not the same as going through the app in the browser. This sweep visited 41 local routes first, then reran a corrected-stack subset after rebuilding the web bundle with `VITE_API_BASE_URL=http://127.0.0.1:4000` and `VITE_MEMBER_API_BASE_URL=http://127.0.0.1:4000`.

Blocked live areas:

- Real signup/login/onboarding/dashboard/messaging/billing/identity verification because no usable test credentials or staging URL were provided.
- DB-backed local launch/waitlist success path because `DATABASE_URL` was not configured in the local audit environment.
- Actual authenticated app traversal in the in-app browser remains blocked. The browser reaches the login page, Google login with the dummy local OAuth client fails at Google, and email login is unavailable with the current local provider config.

## What was fixed

- Removed the import-time Stripe requirement from `apps/backend/src/services/stripeCustomerService.ts` so PayPal/non-Stripe local startup does not fail just because Stripe routes import Stripe helpers.
- Protected `/admin` and `/admin/ops` in `apps/web/src/App.tsx` with `RequireAuth`, so unauthenticated users now redirect to login before any operator UI renders.
- Fixed a privacy export race in `apps/web/src/routes/dashboard/DashboardPrivacyPage.tsx` where the initial privacy-state load could overwrite a just-requested ready export with `null`.
- Added Playwright coverage for unauthenticated admin/admin-ops redirects in `apps/web/tests/e2e/admin-ops.spec.ts`.
- Updated stale Playwright selectors in `apps/web/tests/e2e/concierge-turn.spec.ts` and `apps/web/tests/e2e/pilot-smoke.spec.ts` to match the current product copy.

## Commands run

- `npm run test --workspace apps/backend -- src/routes/identityFaceCheck.test.ts` - passed.
- `npx playwright test apps/web/tests/e2e/admin-ops.spec.ts -g "redirects unauthenticated admin"` - passed.
- `VITE_API_BASE_URL=http://127.0.0.1:4000 VITE_MEMBER_API_BASE_URL=http://127.0.0.1:4000 npm run build --workspace apps/web` - passed with existing bundle-size warning.
- `npm run lint` - passed.
- `npm run typecheck` - passed after stopping local dev servers that held a Prisma engine DLL.
- `npm run test` - passed. Some DB-backed backend suites skipped because no local `DATABASE_URL` was configured.
- `npm run build` - passed with existing bundle-size and baseline-browser-mapping warnings.
- `npm run test:e2e` - initially failed on stale selectors and the privacy export race; after fixes, passed: 15/15.

## Browser retest results

- `/admin` now redirects to `/login?callbackUrl=%2Fadmin`.
- `/admin/ops` now redirects to `/login?callbackUrl=%2Fadmin%2Fops`.
- The admin route screenshots after the fix show the login screen rather than the operator/admin shells.
- Full Playwright E2E passed after the fix set.
- Corrected-stack in-app browser route sweep:
  - `/`, `/launch-gate`: render launch gate, then show "We couldn't check your location" because `/v1/launch/status` returns 500 without `DATABASE_URL`.
  - `/waitlist`: renders and accepts disposable QA input, then shows "Something went wrong. Please try again." because `/v1/launch/waitlist` returns 500 without `DATABASE_URL`.
  - `/dashboard`, `/dashboard/messages`, `/intake/account`, `/concierge`, `/results`, `/admin`, `/admin/ops`: redirect to login with callback URLs.
  - `/admin/deletion`: still renders its token gate.
  - `/membership`, `/stakes`, `/privacy`, `/terms`: render without requiring login.

## Screenshots and artifacts

Artifacts are in `docs/audit-artifacts/2026-04-24/`.

Key files:

- `browser-results.json`
- `mobile-results.json`
- `admin-route-results.json`
- `admin-route-postfix-results.json`
- `../2026-04-24-live-followup/route-sweep-results.json`
- `../2026-04-24-live-followup-corrected-stack/route-sweep-results.json`
- `../2026-04-24-live-followup-corrected-stack/waitlist-submit-result.json`
- `desktop-launch-gate.png`
- `desktop-waitlist-empty.png`
- `desktop-waitlist-invalid-submit.png`
- `desktop-waitlist-fake-submit.png`
- `desktop-login.png`
- `desktop-terms.png`
- `desktop-privacy.png`
- `desktop-dashboard-protected-refresh.png`
- `desktop-admin.png`
- `desktop-admin-ops.png`
- `desktop-admin-deletion.png`
- `desktop-admin-postfix.png`
- `desktop-admin-ops-postfix.png`
- `mobile-launch-gate.png`
- `mobile-waitlist.png`
- `mobile-login.png`

## Remaining risks

- A real production/staging comparison was not possible without a real URL.
- Full first-time-user onboarding was not live-tested with a real account because test credentials and OTP/SMS details were not provided.
- Local launch/waitlist API calls still fail without `DATABASE_URL`; that is documented in the audit and should be fixed or intentionally documented as a local setup requirement before pilot QA.
- The original audit overstated authenticated browser coverage. The actual in-app browser coverage now captured is route-level unauthenticated coverage plus a waitlist form submission; authenticated end-to-end app traversal still needs a usable test account or a local dev-auth path.
- Public pages still produce unauthenticated `/me` 401 network noise from the global session refresh.
- Static legal/privacy copy remains stale for a dating app with verification, photos, SMS, safety, matching, and payment flows.
- The build still emits a large bundle warning.

## Commit SHA

The final commit SHA is recorded in the final Codex response for this audit. A self-referential exact SHA cannot be embedded into this same committed file without changing the SHA again.
