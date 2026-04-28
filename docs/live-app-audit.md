# Live App Audit - Verami

Date: 2026-04-24

Follow-up: A 2026-04-27 gap-closure pass added public production smoke, Render deployment metadata, mobile browser onboarding coverage, and safe provider-boundary checks. See `docs/live-app-audit-results.md` and `docs/audit-artifacts/2026-04-27-gap-closure/`.

## 1. Executive Summary

I completed a live local browser audit against `http://localhost:3000` using the in-app Browser Use surface and a disposable audit account. The full onboarding path was completed through account, phone verification, basics, location, preferences, dealbreakers, media, review, RCFA Quick, Chemistry handoff, membership, dashboard, admin ops, settings, privacy, public legal pages, logout, and re-login.

The main blockers found were local auth/env friction, authenticated API caching returning stale/empty 304-style reads, admin ops fetching the web server instead of the backend API, RCFA completion being stored as `COMPLETED` while dashboard copy/actions only treated `COMPLETE` as done, and avoidable console errors around Date Stakes session loading. Fixes were made for the high-confidence app issues and verified with focused tests plus fresh browser screenshots.

This audit did not execute real payments, send real messages, upload real identity media, delete accounts, or perform destructive admin actions.

## 2. Tested URLs And Accounts

- Local app: `http://localhost:3000`
- Backend: `http://127.0.0.1:4000`
- Live production/staging URL: not provided in the prompt; no deployed comparison was performed.
- Account: `browser-audit@example.com`
- Phone: disposable test number ending in `1010`
- OTP: mock local code redacted
- Database: dedicated non-production audit Postgres on Render, expires 2026-05-24
- Payment config: PayPal sandbox/dummy local values only; no Stripe purchase path was used.
- Secrets: redacted; no private values committed.

## 3. Full User Journey Map

1. Launch gate and waitlist were opened from the public entry points.
2. Login was exercised with a local dev-auth audit account because production Google OAuth secrets were not present locally.
3. Onboarding account step completed phone verification with mock local verification.
4. Basics, location, preferences, dealbreakers, media, and review consent were completed.
5. RCFA Quick was completed through all 44 items in the browser.
6. Chemistry step was reached and correctly treated as unavailable/optional in this environment.
7. Membership screen was tested on the Free Core path with PayPal-oriented membership state.
8. Dashboard home, profile, messages, matches, Date Stakes, verification, payments, privacy, settings, and credentials routes were visited.
9. Admin console and admin ops were visited with the audit account listed in `ADMIN_EMAILS`.
10. Logout and protected-route re-login were verified with callback routing.
11. Public pages visited: `/launch-gate`, `/waitlist`, `/privacy`, `/terms`, `/sms-consent`, `/preferences`, `/subscribe/cancel`, `/subscribe/success`.

## 4. Feature Coverage Checklist

- Landing/launch gate: covered
- Signup/login: covered with local dev auth
- Onboarding: covered end to end
- Phone verification: covered with mock test code
- RCFA Quick: covered end to end
- Chemistry: covered to unavailable/optional handoff
- Membership/billing surface: covered without purchase
- Dashboard primary navigation: covered
- Messages/matches empty states: covered
- Date Stakes: covered without PayPal authorization
- Settings/privacy/credentials: covered
- Admin/operator screens: covered
- Logout/re-login: covered
- Public legal/preferences pages: covered
- Mobile width: completed in the 2026-04-27 gap-closure pass with local browser automation at `390x844`.

## 5. Bugs Found

### Critical

- None confirmed.

### High

- Admin ops used raw relative `fetch("/api/admin/...")`, so the browser hit the web server and parsed HTML as JSON. Fixed in `apps/web/src/routes/admin/OpsPage.tsx`.
- Authenticated reads could use normal browser caching, causing protected API calls to behave like empty/stale reads after state changes. Fixed with `cache: "no-store"` in `apps/web/src/api/http.ts` and `apps/web/src/api/session.ts`.
- Dashboard RCFA actions/copy treated only `COMPLETE` as complete while the app writes `COMPLETED`, causing completed users to be told to complete RCFA again. Fixed in `apps/backend/src/services/relationshipProfile.ts` and `apps/backend/src/services/dashboardOperator.ts`.

### Medium

- Local browser QA could not proceed without Google OAuth and precise geolocation provider config. Added non-production-only dev auth and launch gate bypass flags for local audit runs.
- Date Stakes could log an avoidable authenticated fetch error before session state was ready or on the public `/stakes` route. Fixed in `apps/web/src/routes/static/StakesPage.tsx`.
- Public `/preferences` had encoding mojibake in title/address copy. Fixed in `apps/web/src/routes/static/PreferencesPage.tsx`.

### Low

- Onboarding location date-budget select did not visibly update during automation, though Continue remained possible.
- Media step allowed progression without a profile photo while copy implied stronger verification/photo expectations.
- Public legal pages should be re-reviewed for date freshness before launch.

## 6. UX Friction Found

- Onboarding has several long, dense steps; invalid/empty-state feedback is present but not always specific.
- Face/photo verification appears optional/unavailable locally, but dashboard copy still pushes selfie completion strongly.
- Free Core Date Stakes state needs clearer "not available yet" language when no match conversation exists.
- Admin ops is dense and slow enough that loading states matter.

## 7. Security And Privacy Concerns

- RCFA item administration did not expose trait names in the browser during the user-facing item flow.
- Scoring keys stayed server-side in the observed browser flow.
- Dev-auth and launch-gate bypass are explicitly non-production guarded and must remain disabled in production.
- Admin ops is reachable only after auth and audit account admin allowlisting in the local run.
- No real payment, SMS, identity media upload, or destructive admin action was executed.

## 8. Console And Network Errors

- Fixed: admin ops `Unexpected token '<'` JSON parse error.
- Fixed: repeated stale/failed session refreshes caused by server restarts and authenticated cache behavior.
- Fixed: Date Stakes session-load console error for unauthenticated/pre-session state.
- Remaining config warning: local server logs show `API key does not start with "SG."` when an invalid SendGrid value is present in the environment. This is local configuration hygiene, not a browser blocker.

## 9. Screenshots And Artifacts

Artifacts are stored in `docs/audit-artifacts/2026-04-24-full-live-browser/`.

- `01-launch-gate.png`
- `02-login-dev-auth.png`
- `04-intake-account-empty.png` through `16-intake-review-filled.png`
- `17-rcfa-question-01.png`
- `19-rcfa-complete.png`
- `20-chemistry-unavailable.png`
- `21-membership.png`
- `27-direct-dashboard-matches-loaded.png`
- `35-dashboard-verification.png`
- `37-dashboard-privacy.png`
- `38-dashboard-settings.png`
- `49-protected-callback-relogin-after-wait.png`
- `51-admin-ops-final-after-api-fix.png`
- `67-dashboard-home-after-rcfa-fix.png`
- `68-dashboard-verification-after-state-fix.png`
- `69-public-preferences-after-encoding-fix.png`
- `70-admin-ops-after-restart.png`

## 10. Root-Cause File References

- `apps/web/server/auth.ts`: Google OAuth was hard-required locally; dev auth needed a safe non-production path.
- `apps/web/server/index.ts`: local browser audit needed dev session endpoints.
- `apps/web/src/lib/authClient.ts`: auth client needed dev session fallback.
- `apps/web/src/routes/auth/LoginPage.tsx`: login screen needed a local dev-auth button when provider secrets are absent.
- `apps/backend/src/routes/launch.ts`: local Browser Use could not grant precise geolocation; audit needed non-production launch bypass.
- `apps/web/src/api/http.ts`: shared API client needed `cache: "no-store"` for authenticated requests.
- `apps/web/src/api/session.ts`: session fetch needed `cache: "no-store"`.
- `apps/web/src/routes/admin/OpsPage.tsx`: admin calls needed shared API helpers instead of web-relative fetch.
- `apps/backend/src/services/relationshipProfile.ts`: RCFA completion status mismatch.
- `apps/backend/src/services/dashboardOperator.ts`: RCFA completion status mismatch.
- `apps/web/src/routes/static/PreferencesPage.tsx`: invalid encoding/mojibake.
- `apps/web/src/routes/static/StakesPage.tsx`: authenticated summary fetch ran before session readiness.

## 11. Recommended Fixes

- Keep the local dev-auth and launch-gate bypass paths non-production-only.
- Add permanent E2E coverage for onboarding, RCFA completion, dashboard summary, admin ops, and Date Stakes blocked states.
- Keep the mobile browser onboarding pass in the recurring QA checklist.
- Add authenticated production/staging comparison when a staging URL and disposable test account are provided.

## 12. Do Not Ship Until Fixed

- Do not ship if admin ops returns HTML/JSON parse errors.
- Do not ship if completed RCFA users are prompted to complete RCFA again.
- Do not ship if authenticated dashboard reads can be served stale/empty cached responses.
- Do not ship until a real staging/prod smoke is run with actual configured auth, PayPal, SMS, and email provider values.

## 13. Nice To Improve Later

- Split dashboard bundle size with route-level code splitting.
- Tighten onboarding select/dropdown feedback.
- Make selfie/photo optionality clearer across onboarding and dashboard.
- Add specific empty states for no matches, no messages, and no Date Stakes eligibility.
- Refresh public legal-page dates and owner contact copy before pilot launch.
