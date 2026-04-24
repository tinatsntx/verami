# Live App Audit - 2026-04-24

## 1. Executive summary

This audit was performed against the local Verami/Duet app because the prompt still contained placeholder values for repository name, deployed URL, and test credentials. I used the in-app browser on the running local web app, plus Playwright only for mobile-width screenshots because Browser Use in this runtime does not expose viewport resizing.

The local unauthenticated journey is not ready for a full first-time-user pilot smoke test. The launch gate and waitlist render, but DB-backed launch/waitlist calls return 500 when `DATABASE_URL` is missing. The app also logs noisy unauthenticated `/me` failures on public pages. Login/onboarding/dashboard/messaging/billing could not be completed because no test login method or disposable account was provided.

One issue was already fixed before this audit file was written: backend startup no longer requires Stripe config when Verami is running PayPal payments. That fix is in `apps/backend/src/services/stripeCustomerService.ts`.

## 2. Tested URLs and accounts used

Tested local URLs:

- `http://localhost:3000/launch-gate`
- `http://localhost:3000/waitlist`
- `http://localhost:3000/login?callbackUrl=%2Fdashboard`
- `http://localhost:3000/dashboard`
- `http://localhost:3000/terms`
- `http://localhost:3000/privacy`
- `http://localhost:3000/admin`
- `http://localhost:3000/admin/ops`
- `http://localhost:3000/admin/deletion`

Service health checks:

- `http://127.0.0.1:3000/health`
- `http://127.0.0.1:4000/v1/meta`

Accounts used:

- No real account credentials were provided.
- Disposable form email used for waitlist failure-path testing: `codex-audit@example.com`.
- No password, OTP, real phone number, admin token, payment method, identity document, or real message was used.

Not tested:

- Production/staging URL comparison: prompt contained `[PASTE PRODUCTION OR STAGING URL]`.
- Full login/signup/onboarding: prompt contained placeholder test credentials.
- Real email, SMS, payment, identity verification, matching, messaging, and admin mutation flows.

## 3. Full user journey map

Observed unauthenticated journey:

1. `/` redirects to `/launch-gate`.
2. Launch gate renders a two-column journey explanation and attempts launch status.
3. With local DB unset, `/v1/launch/status` fails and launch gate shows "We couldn't check your location."
4. User can click "Join the waitlist instead."
5. Waitlist form renders email, ZIP, intent, opt-in checkbox, and submit.
6. Empty waitlist submit appears to do nothing visible because native validation prevents submission.
7. Fake waitlist submit reaches the backend and fails with generic "Something went wrong. Please try again."
8. Login page renders Google sign-in and disabled email sign-in.
9. Protected `/dashboard` redirects to `/login?callbackUrl=%2Fdashboard`.
10. Static terms and privacy pages render.

Blocked authenticated journey:

- Google sign-in cannot complete with the local dummy OAuth values.
- Email login is disabled without SMTP/SendGrid config.
- Onboarding, RCFA, verification, dashboard, messages, matches, privacy settings, billing, logout, and re-login require a valid test account.

Admin/operator journey:

- `/admin` renders the admin shell and tabs before API auth fails with "Admin access required."
- `/admin/ops` renders the pilot support dashboard shell and many operator headings before API data fetches fail.
- `/admin/deletion` shows an admin token gate. I did not enter or submit a token.

## 4. Feature coverage checklist

- Landing / launch gate: partial, rendered but launch status call fails locally without DB.
- Signup: blocked by launch gate and missing test credentials.
- Login: partial, page renders but no usable test provider.
- Onboarding: blocked by login.
- Profile/account setup: blocked by login.
- Verification: blocked by login and no test phone/identity fixtures.
- Dashboard/home: protected redirect verified; authenticated dashboard blocked.
- Primary navigation: blocked after login.
- Settings/account/privacy pages: public privacy page rendered; authenticated dashboard settings blocked.
- Notifications/messages/email/SMS screens: blocked by login; email provider disabled locally.
- Billing/subscription screens: blocked by login; no payment actions attempted.
- Admin/operator screens: public route exposure checked; no mutations attempted.
- Logout/re-login: blocked by missing login.
- Invalid form inputs: waitlist empty submit and fake submit tested.
- Duplicate signup attempt: blocked by missing DB/account.
- Expired/invalid login attempt: blocked by missing usable test login method.
- Mobile width: screenshots captured for launch gate, waitlist, and login.
- Refresh behavior on protected route: `/dashboard` refresh redirects to login.
- Back button behavior during onboarding: blocked by login.

## 5. Bugs found

### Critical

None confirmed with available local access. Full auth/admin/payment/identity testing was blocked by missing test credentials and DB.

### High

1. Public launch/waitlist routes hard-fail on missing DB.
   - Evidence: `POST /v1/launch/status` and `POST /v1/launch/waitlist` return 500 with `PrismaClientInitializationError: Environment variable not found: DATABASE_URL`.
   - User impact: first-time users see "We couldn't check your location" and waitlist submit fails generically in a local/staging-like environment without DB.
   - Root cause: `apps/backend/src/services/launchConfig.ts` checks whether Prisma delegates exist, but does not catch Prisma initialization errors when delegates exist but `DATABASE_URL` is absent. `apps/backend/src/routes/launch.ts` directly writes `prisma.waitlistEntry.create`.

2. Admin/operator UI shells are reachable unauthenticated.
   - Evidence: `/admin` and `/admin/ops` render operator headings, tabs, filters, and empty panels before API auth errors.
   - User impact: reveals internal product/ops surface and creates trust/security concern even if data APIs deny access.
   - Root cause: `apps/web/src/App.tsx` defines `/admin` and `/admin/ops` outside `RequireAuth`. Some page-level API calls fail, but UI still renders.

3. Backend startup incorrectly required Stripe before the fix.
   - Evidence from earlier local startup: backend crashed with `Stripe not configured` even when `PAYMENTS_PROVIDER=none`/PayPal path was intended.
   - Root cause: `apps/backend/src/services/stripeCustomerService.ts` created a Stripe client at import time. `apps/backend/src/routes/stripeWebhook.ts` imports that service even when Stripe payments are disabled.
   - Status: fixed before this audit file by moving `getStripeClient()` inside Stripe-only functions.

### Medium

1. Public pages produce noisy unauthenticated `/me` 401 console errors.
   - Evidence: mobile captures show console errors for 401 resources on launch, waitlist, and login.
   - User impact: visible only to console/devtools, but masks real client failures during QA and can train teams to ignore red console noise.
   - Root cause: `SessionProvider` in `apps/web/src/hooks/useSession.tsx` runs `fetchSession()` globally on every page. Backend `/me` correctly returns 401; browser logs failed resources.

2. Waitlist error message is too generic for operational debugging.
   - Evidence: fake waitlist submit shows "Something went wrong. Please try again."
   - User impact: user has no recovery path if the waitlist service is down.
   - Root cause: `apps/web/src/routes/launch/WaitlistForm.tsx` maps non-validation backend failures to generic copy.

3. Privacy and terms pages are stale relative to current compliance-sensitive functionality.
   - Evidence: both pages show "Last updated: October 2024"; privacy says "a comprehensive policy will follow soon."
   - User impact: trust issue for a dating app collecting photos, verification, SMS, matching, and safety data.
   - Root cause: static pages in `apps/web/src/routes/static`.

### Low

1. React Router future-flag warnings appear in browser logs.
   - Evidence: repeated v7 transition/splat warnings in Browser Use logs.
   - User impact: developer noise only.

2. Built bundle is large.
   - Evidence: `npm run build --workspace apps/web` reports `assets/index.js` over 500 kB.
   - User impact: slower mobile load; not a blocker.

## 6. UX friction found

- Launch gate failure copy says "Please try again in a moment" even when the real local failure is server configuration/DB. It is acceptable for users, but insufficient for QA.
- Waitlist generic failure copy does not explain whether the user should retry, contact support, or use another channel.
- Login page shows "Continue with Email" disabled without a visible reason.
- Admin/operator pages show partial operational UI before proving access, which feels unpolished and risky.
- No authenticated empty states could be reviewed because login was blocked.

## 7. Security/privacy concerns

- Admin and operator routes are discoverable without authentication (`/admin`, `/admin/ops`). API calls deny data, but internal headings and controls render.
- Admin deletion console stores an admin token in `sessionStorage` after entry. This is better than localStorage, but still sensitive to XSS. Route copy says access should also be restricted via VPN/IP allowlists.
- Public privacy copy is incomplete/stale for a trust-heavy app.
- Full destructive flows were not tested. I stopped before entering any admin token or invoking account deletion actions.

## 8. Console/network errors

Observed backend errors:

- `POST /v1/launch/status` -> 500: missing `DATABASE_URL`.
- `POST /v1/launch/waitlist` -> 500: missing `DATABASE_URL`.
- `GET /me` -> 401 on unauthenticated public pages.

Observed browser console/resource errors:

- 401 resource errors on public pages from global session refresh.
- 500 resource error on launch gate due missing DB.
- React Router future-flag warnings.

## 9. Screenshots/artifacts captured

Artifacts are stored in `docs/audit-artifacts/2026-04-24/`:

- `browser-results.json`
- `admin-route-results.json`
- `mobile-results.json`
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
- `mobile-launch-gate.png`
- `mobile-waitlist.png`
- `mobile-login.png`

## 10. Root-cause file references

- `apps/web/src/App.tsx`: admin/operator routes are outside `RequireAuth`.
- `apps/web/src/hooks/useSession.tsx`: global session refresh causes unauthenticated `/me` calls on public pages.
- `apps/web/src/api/session.ts`: `fetchSession()` handles 401 as null, but the network still logs 401 errors.
- `apps/web/src/components/RequireLaunchGate.tsx`: authenticated protected flow depends on launch gate state and API session.
- `apps/web/src/routes/launch/WaitlistPage.tsx`: waitlist entry surface.
- `apps/web/src/routes/launch/WaitlistForm.tsx`: waitlist validation and generic error rendering.
- `apps/backend/src/routes/launch.ts`: launch status and waitlist persistence.
- `apps/backend/src/services/launchConfig.ts`: launch config DB fallback is incomplete when Prisma initializes but DB URL is missing.
- `apps/backend/src/middleware/auth.ts`: `/me` 401 is expected for unauthenticated users.
- `apps/backend/src/services/stripeCustomerService.ts`: Stripe import-time startup bug fixed.

## 11. Recommended fixes

Immediate:

- Protect `/admin` and `/admin/ops` behind auth/admin checks or render a hard access gate before any operator UI.
- Add DB-unavailable fallback or explicit 503 handling for launch status and waitlist routes in non-production local/staging setups.
- Reduce public-page console noise by avoiding backend `/me` refresh until a backend token exists or by routing unauthenticated session checks through the web auth session only.
- Improve waitlist failure copy for service outages.

Follow-up:

- Provide a seeded disposable test account and local/staging DB so the full onboarding, dashboard, matching, messaging, payments, and verification flows can be exercised.
- Update legal/privacy pages to current feature scope.
- Add E2E coverage for public launch -> waitlist failure/success and admin-route access control.

## 12. Do not ship until fixed

- Do not ship a release where admin/operator UI is reachable by unauthenticated users.
- Do not ship a pilot build without a working DB-backed launch/waitlist path or a graceful service-unavailable response.
- Do not ship a real pilot without a working, documented test account path for QA to verify onboarding end to end.

## 13. Nice to improve later

- Split the large web bundle.
- Opt into React Router v7 future flags after testing.
- Add a visible reason why email login is disabled in local/staging.
- Add stronger public empty/error state copy for launch and waitlist outages.
