# Security Overview

## Canonical production backend
- The canonical member-product backend is `apps/backend`.
- `packages/api` is legacy-only and should not be treated as the source of truth for member auth, verification, RCFA, matching, or dashboard behavior.

## Authentication and admin access
- Bearer JWT is the production auth path.
- Admin routes require a JWT carrying the `admin` role.
- Non-production helpers still exist for local tooling:
  - `ALLOW_DEV_IMPERSONATION`
  - `ALLOW_DEV_ADMIN_BASIC`
- Production startup now fails closed if either helper is enabled.

## Runtime safety assertions
Production startup blocks on:
- dev bypass flags enabled
- weak or missing `JWT_SECRET` / `JWT_ACCESS_SECRET`
- weak or missing `EMAIL_JWT_SECRET`
- weak or missing `CONCIERGE_STATE_SECRET` when the concierge profiler is enabled
- missing `ALLOWED_ORIGINS` / `FRONTEND_ORIGIN`
- missing webhook secrets for enabled payment or identity paths
- stub-backed ID-age or selfie-age features enabled without an explicit override

## Request protection
- `registerCoreMiddleware` applies:
  - `helmet` in production
  - coarse global rate limiting
  - stricter route-level throttles for report submission, concierge generation, membership checkout, admin mutations, and phone verification
  - structured request logging
  - request context
  - JSON/urlencoded parsing
- CSRF protection is enforced for cookie-authenticated unsafe requests in production (or when `ENABLE_CSRF=true`), with explicit exemptions for upload/webhook-style flows and Bearer-token requests.
- CORS fails closed in production when no allowlist is configured.

## Verification and trust features
- Phone verification is rate-limited and backed by Twilio or mock/test modes depending environment.
- Selfie review, selfie-age gating, and ID-age fallback are intentionally treated as separate capabilities.
- Stub-backed ID-age and selfie-age features, the `/v1/verify` mock flow and mock document verification are blocked in production by default unless `ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION=true` is set deliberately.
- Feature flags available for staged rollout:
  - `ID_AGE_CHECK_ENABLED`
  - `SELFIE_AGE_GATE_ENABLED`
  - `FACE_CHECK_ENABLED`
  - `CHEMISTRY_ENABLED`
  - `FEATURE_RCFA_ENABLED`
  - `FEATURE_RCFA_MATCH_RANKING_ENABLED`
  - `FEATURE_RCFA_EXPLANATIONS_ENABLED`

## Sensitive data handling
- RCFA scoring keys remain server-side under `config/rcfa/rcfa_v1/`.
- Participant-facing RCFA administration does not expose construct names per item.
- Matching uses compatibility vectors and explicit preference mismatches, not a single deterministic score.
- Verification media is uploaded to storage, processed, and cleaned up with best-effort deletion paths instead of being retained indefinitely in the database.

## Logging and observability
- Request logs include correlation context such as `requestId`.
- Domain events are published out of process through a dedicated worker entrypoint.
- Scheduled business jobs now run via a dedicated cron entrypoint instead of the HTTP server path.

## Current limitations
- ID-age fallback remains a stub integration and should not be represented as vendor-backed verification.
- Selfie-age gating is heuristic-only and should not be represented as definitive age verification.
- `packages/api` still exists in-repo for legacy-only transitional traffic and should not be treated as the member-product source of truth.
