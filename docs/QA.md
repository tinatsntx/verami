# QA Checklist

This checklist is the release baseline for Verami web-first pilot flows.

## Automated Verification

Run from repo root:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

Targeted suites (optional, faster reruns):

```bash
npm run test --workspace apps/backend
npm run test --workspace packages/api
npm run test --workspace apps/web --if-present
```

## Manual Smoke (Core User Journey)

1. Sign in:
   - Confirm auth succeeds and session persists across refresh.
2. Launch gate:
   - In-pilot user reaches onboarding/intake path.
   - Out-of-pilot user is clearly routed to waitlist.
3. Intake + RCFA:
   - Intake submit transitions into RCFA quick check-in.
   - RCFA incomplete users cannot access matches.
   - RCFA completion transitions to membership/matches in expected order.
4. Verification:
   - Phone verification and selfie verification status reflect correctly.
   - Verified users do not see stale "verify to chat" blockers.
5. Membership / PayPal:
   - Free, Founding Verified, and Verified tiers render expected badges/states.
   - "Continue with PayPal" redirects to PayPal approval when configured.
   - API error states are user-safe (no dead-end, no stack traces).
6. Matches + messaging:
   - Self-user is never returned as a candidate.
   - No-match state messaging is honest ("searching / notify when aligned").
   - Messaging requires mutual consent before first message.
7. Admin selfie review path:
   - Pending selfie appears in admin queue.
   - Approve/reject updates user verification state correctly.

## Branding/Asset Checks

1. Landing header logo uses shipped brand asset files only (no generated icon substitutions).
2. Favicon resolves correctly on `verami.app` and `www.verami.app`.
3. Landing color tokens match approved Verami palette.

## PayPal Live/Sandbox Checklist

1. `PAYPAL_ENV` and `PAYPAL_BASE_URL` match mode:
   - `live` + `https://api-m.paypal.com`
   - `sandbox` + `https://api-m.sandbox.paypal.com`
2. Plan IDs configured and valid (`P-...`) for:
   - Founding Verified (optional seat-capped lane)
   - Verified monthly
3. Webhook ID and webhook URL are aligned with active environment.
4. Membership page status call succeeds before pressing checkout.

## Exit Criteria

Release is ready when:

1. Automated verification passes.
2. Core manual smoke passes end-to-end.
3. No P0/P1 regressions in launch gating, verification, membership, or messaging.
