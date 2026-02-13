# Release-Grade Sign-Off Checklist

This checklist is for shipping the intake + RCFA + matching stack to production without clinical framing and without exposing server-only scoring internals.

## 1) Preflight

- Verify target commit and branch (`main`) match the release candidate.
- Confirm feature flags are set intentionally:
  - `FEATURE_RCFA_ENABLED`
  - `FEATURE_RCFA_MATCH_RANKING_ENABLED`
  - `FEATURE_RCFA_EXPLANATIONS_ENABLED`
- Confirm required RCFA artifacts are present on backend:
  - `apps/backend/config/rcfa/rcfa_v1/participant_view.json`
  - `apps/backend/config/rcfa/rcfa_v1/scoring_key.json`

## 2) Build + Test Gates

Run from repo root:

```bash
npm run test:backend
npm run test:web
npm run test:e2e
npm run release:smoke:live
npm run release:smoke:live-ui
```

`release:smoke:live` checks:

- API: `/health`, `/v1/meta`, `/`
- Web: `/health`, `/api/auth/providers`, `/api/auth/session`, `/launch-gate`

`release:smoke:live-ui` checks (real browser):

- `/launch-gate` renders
- ZIP gate path (`Use ZIP instead` + pilot ZIP) routes to `/login`
- login heading renders and provider CTA(s) are visible

Override endpoints when needed:

```bash
VERAMI_API_URL=https://api.verami.app VERAMI_WEB_URL=https://intake.verami.app npm run release:smoke:live
```

## 3) Database + Migration Safety

- Confirm production DB has RCFA tables:
  - `rcfa_assessment_sessions`
  - `rcfa_assessment_responses`
  - `rcfa_assessment_results`
  - `rcfa_compatibility_cache`
- Confirm `users` has:
  - `rcfa_status`
  - `rcfa_updated_at`
- If migration history contains legacy failed rows (`P3009`), startup fallback must log either:
  - RCFA bootstrap succeeded, or
  - explicit no-op path with service still healthy.

## 4) Runtime Verification

- Verify API service responds `200` on `/health`.
- Verify web service responds JSON `200` on `/health` (not HTML fallback).
- Verify launch gate flow:
  - `/launch-gate` renders
  - ZIP check in pilot region routes to `/login?callbackUrl=%2Fintake%2Faccount`
- Verify login page:
  - provider list loads
  - session-loading state exits or presents retry options
- Verify protected intake route:
  - unauthenticated request redirects to login with callback

## 5) RCFA-Specific Safety

- Participant UI must not show trait labels or scoring keys.
- API responses must not expose item-to-construct mappings.
- Compatibility output must remain a vector (no single deterministic score).
- Deal-breaker flags must be preference-only (kids/structure/goals) and never inferred from pathology.
- Low data quality must gate RCFA influence in ranking.

## 6) Operational Hardening

- Confirm error rate and 5xx alerts are clean after deployment.
- Confirm no repeated auth error spam from platform probes.
- Confirm health endpoints are stable across rolling restarts.
- Confirm rollback path:
  - prior stable deploy id recorded
  - feature flags can disable RCFA ranking independently.

## 7) Sign-Off Record

For each production release, record:

- commit SHA
- deploy ids (API + web)
- test command results
- live smoke output
- open known risks (if any)
- explicit go/no-go decision
