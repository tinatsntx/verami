# Architecture

This repository is organised as an npm workspace with three applications and two shared packages:

- **apps/backend** - Express + TypeScript API. Responsibilities include concierge chat orchestration, deterministic
  matching, OTP verification, and (for now) in-memory intake draft storage. It consumes Zod schemas from `@duet/shared`
  and Prisma (Postgres) for persistence of candidates, users, preferences, and verification metadata.
- **apps/web** - Vite + React + Tailwind web intake wizard. Steps are routed under `/intake/*` and share state through
  a context provider that validates with shared Zod schemas and persists drafts via the backend.
- **apps/mobile** - Expo React Native prototype chat + concierge surfaces (legacy intake chat remains for reference).
- **packages/shared** - Type definitions and Zod schemas reused across web + backend for request validation.
- **packages/config** - Environment loader built on `zod` to enforce typed configuration.

## Request Flow
1. Web intake wizard collects structured data per step. Draft saves call `POST /v1/concierge/intake/draft` with the
   shared `intakeWizardDraftSchema` payload; retrieval calls `GET /v1/concierge/intake/draft?email=`.
2. OTP requests hit `POST /v1/auth/request-otp`, persisting a hashed code via Prisma. Verification updates the user
   record (`/v1/auth/verify-otp`). Consent toggles land on `POST /v1/auth/consent`, updating profile consent flags.
3. Document verification is mediated through the mock provider under `/v1/verification/document/start` with the latest
   status exposed by `/v1/verification/status`.
4. Intake completion now returns a normalized values snapshot derived from the concierge transcript.
   This snapshot is intended to drive downstream deterministic matching once the catalogue hooks back in.

## Matching Engine
- Candidate data is seeded via Prisma from `apps/backend/src/matchmaker/candidates.ts` and hydrated using the
  `loadCandidateSnapshots` repository.
- `rankCandidates` applies hard filters (age bounds, intent alignment, dealbreakers) followed by soft-scoring overlaps
  for values and interests.
- Explanations are generated deterministically (no LLM) to satisfy the "no phantom data" requirement.

## Shared Validation
- All request bodies flow through `validate` middleware which wraps Zod. Schemas live in `packages/shared/src/schemas`.
- Web wizard reuses the same Zod schema to keep client + server aligned and avoid divergent shapes.

## Extensibility Notes
- Intake drafts are currently in-memory; schema additions in Prisma (`Profile` consent flags, `VerificationStatus`,
  `OtpToken`) pave the way for durable storage once migrations are ready.
- Verification adapters are pluggable via `src/verify/providers` - the mock provider can be swapped for a real vendor
  behind the same interface.
- Feature modules are routed in Express via `src/app.ts` so new services (e.g., /me/export) can slot in under `/v1`.

## Sprint 0 - Platform Scaffold

```
              +------------+
              |  Mobile    |  Expo / React Native (consumes GET /flags)
              +------------+
                    |
                    | HTTP
                    v
      +------------+      +----------------+      +---------------+
      |  RTC App   |<---->|   API Service  |<---->|   IDV Service |
      | packages/  |  WS  |  packages/api  | REST |  packages/idv |
      |    rtc     |      +----------------+      +---------------+
            |                 |                          |
            |                 | BullMQ / Redis           |
            |                 v                          |
            |        +---------------+                   |
            +------->|     Redis     |<------------------+
                     +---------------+
                           |
                           v
                     +---------------+
                     |  PostgreSQL   |  users, feature_flags, experiments, audit_logs
                     +---------------+
```

- **packages/api** - Express + Prisma monolith hosting `/health`, `/flags`, Swagger UI, feature flag SDK, BullMQ bootstrap, JWT auth, and OpenTelemetry wiring.
- **packages/idv** - Shell service for AI-only identity verification workflows.
- **packages/rtc** - Dedicated WebSocket signaling service for WebRTC voice/video (token-verified, TURN-aware).
- **apps/mobile** - Expo-managed React Native app demonstrating feature flag consumption.
- **infra/terraform** - Terraform stubs for VPC, Postgres, Redis, Coturn.
- **Sprint 1 additions** - Opening moves prompts, match timers, extension workflow, policy enforcement, and expiry job with push nudges all live behind `opening_moves_v1`.

All new functionality is gated by DB-backed feature flags; default values are seeded (all `false`). Telemetry exports through OTLP, and CI (GitHub Actions) enforces lint/type/test before merge.

## Sprint 3 - Voice/Video signaling

```
      +-------------------+          +-------------------------+
      |  Mobile client    |<--WSS--> |  packages/rtc (ws/ws)   |
      |  (Expo / RN)      |          |  Token-verified channel |
      +-------------------+          +------------+------------+
                   | REST (Bearer)                |
                   v                              |
          +-------------------+                   |
          | packages/api      |<------------------+
          | /voice/calls,     |    Publish events + metrics
          | /reports          |
          +-------------------+
                   |
                   v
          +-------------------+
          | PostgreSQL (call  |
          | sessions, signals |
          | feedback, reports)|
          +-------------------+
```

- The API issues short-lived signaling + TURN credentials from `/voice/calls` (feature-flagged by `webrtc_calls_v1`).
- The RTC service verifies HMAC tokens (`RTC_SIGNALING_SECRET`) before relaying messages between participants.
- Coturn credentials use the same static secret/TTL; Terraform outputs admin credentials to rotate secrets.
- Safety hooks (`/reports`, post-call feedback) persist alongside metrics (`call.start.counter`, `call.duration.seconds`, `call.drop.rate`, `turn.usage.rate`) for observability.
