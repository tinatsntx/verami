# Security Overview

## Authentication & Verification
- Email OTP endpoints (`/v1/auth/request-otp`, `/v1/auth/verify-otp`) hash codes (`sha256`) before storage in `OtpToken`
  and enforce max attempts per token. Codes are returned in responses only for non-production builds to support local
  testing.
- Consent endpoint (`/v1/auth/consent`) records matchmaking/verification toggles on the Profile record, ensuring
  document verification is blocked until consent is granted.
- Document verification calls a mock adapter under `/v1/verification/document/start`. The adapter interface lives in
  `src/verify/providers`, enabling a real provider drop-in without touching route contracts.

## Request Validation & Error Handling
- Every route passes through `validate` middleware to coerce/validate payloads with shared Zod schemas. Unknown fields are
  rejected (`.strict()`), and per-field messages bubble back to clients.
- Express `registerCoreMiddleware` currently applies JSON parsing and CORS. `helmet`, rate limiting, request logging,
  and CSRF protections are TODOs noted in `registerCoreMiddleware.ts`.

## Data Protection
- Prisma models extend `profiles` with explicit consent flags and add `verification_status` for minimal status storage:
  provider, status, reference, and optional redacted URL only. No raw ID media is persisted.
- Intake drafts are currently stored in-memory for rapid iteration; migrating to the database will follow once migrations
  are wired to avoid data loss between restarts.

## Secrets & Configuration
- Typed environment loading lives in `@duet/config`. Required keys (OpenAI, Stripe, database) must be provided before the
  server boots. Web app expects `VITE_API_BASE_URL` (or legacy `VITE_API_URL`) to target the API origin.

## Pending Hardening Tasks
- Add rate limiting middleware (OTP endpoints first), structured request logging, and CSRF protection for state-changing
  routes.
- Replace the mock verification provider with a real vendor behind the same interface and store audit logs of decisions.
- Persist intake drafts and verification events in the database with migrations + tests.
