# Architecture

This repository is organised as an npm workspace with three applications and two shared packages:

- **apps/backend** – Express + TypeScript API. Responsibilities include concierge chat orchestration, deterministic
  matching, OTP verification, and (for now) in-memory intake draft storage. It consumes Zod schemas from `@duet/shared`
  and Prisma (Postgres) for persistence of candidates, users, preferences, and verification metadata.
- **apps/web** – Vite + React + Tailwind web intake wizard. Steps are routed under `/intake/*` and share state through
  a context provider that validates with shared Zod schemas and persists drafts via the backend.
- **apps/mobile** – Expo React Native prototype chat + concierge surfaces (legacy intake chat remains for reference).
- **packages/shared** – Type definitions and Zod schemas reused across web + backend for request validation.
- **packages/config** – Environment loader built on `zod` to enforce typed configuration.

## Request Flow
1. Web intake wizard collects structured data per step. Draft saves call `POST /v1/concierge/intake/draft` with the
   shared `intakeWizardDraftSchema` payload; retrieval calls `GET /v1/concierge/intake/draft?email=`.
2. OTP requests hit `POST /v1/auth/request-otp`, persisting a hashed code via Prisma. Verification updates the user
   record (`/v1/auth/verify-otp`). Consent toggles land on `POST /v1/auth/consent`, updating profile consent flags.
3. Document verification is mediated through the mock provider under `/v1/verification/document/start` with the latest
   status exposed by `/v1/verification/status`.
4. Intake completion culminates in a deterministic match recommendation (`generateMatchRecommendations`) that pulls
   candidate snapshots from the seeded catalogue / database and returns explainable reasons & conflicts.

## Matching Engine
- Candidate data is seeded via Prisma from `apps/backend/src/matchmaker/candidates.ts` and hydrated using the
  `loadCandidateSnapshots` repository.
- `rankCandidates` applies hard filters (age bounds, intent alignment, dealbreakers) followed by soft-scoring overlaps
  for values and interests.
- Explanations are generated deterministically (no LLM) to satisfy the “no phantom data” requirement.

## Shared Validation
- All request bodies flow through `validate` middleware which wraps Zod. Schemas live in `packages/shared/src/schemas`.
- Web wizard reuses the same Zod schema to keep client + server aligned and avoid divergent shapes.

## Extensibility Notes
- Intake drafts are currently in-memory; schema additions in Prisma (`Profile` consent flags, `VerificationStatus`,
  `OtpToken`) pave the way for durable storage once migrations are ready.
- Verification adapters are pluggable via `src/verify/providers` – the mock provider can be swapped for a real vendor
  behind the same interface.
- Feature modules are routed in Express via `src/app.ts` so new services (e.g., /me/export) can slot in under `/v1`.