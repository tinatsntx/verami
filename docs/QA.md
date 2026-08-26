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

## Hard Test: Two-User Match + Messaging (UI)

Seed a real pair and an open chat thread:

```bash
npm run qa:seed:match-chat -- --a=you+qa-a@example.com --b=you+qa-b@example.com
```

Optional env vars:

- `QA_MATCH_A_NAME`, `QA_MATCH_B_NAME` (display names)
- `QA_RESET_THREAD=1` (wipe existing thread for this pair, then seed fresh starter messages)

Optional CLI flags:

- `--a-name=QA Avery`, `--b-name=QA Blake`
- `--reset-thread=true`

What this seeder does:

1. Upserts both users.
2. Marks trust gates ready (`phoneVerified=true`, `selfieStatus=approved`).
3. Marks RCFA complete and writes a valid `RcfaAssessmentResult`.
4. Ensures a mutual open match exists.
5. Seeds a two-message conversation if the thread is empty.

Manual UI verification:

1. Sign in as user A in one browser profile and open `/results`.
2. Sign in as user B in another profile/incognito and open `/results`.
3. Confirm the same match appears for both accounts.
4. Send chat messages from both sides.
5. Refresh both views and verify ordering + persistence.

## Manual Smoke (Core User Journey)

1. Sign in:
   - Confirm auth succeeds and session persists across refresh.
2. Launch gate:
   - In-pilot user reaches onboarding/intake path.
   - Outside-Texas user is clearly routed to the waitlist while Texas users continue into registration.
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
