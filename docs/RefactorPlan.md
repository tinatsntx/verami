# Refactor & Delivery Plan

## Guiding Objectives
1. Ship an explainable, deterministic matchmaking pipeline with no phantom data.
2. Replace the chat-only intake with a consent-aware, multi-step wizard that saves drafts.
3. Stand up security, privacy, and observability guardrails (validation, CSRF, logging, feature flags).
4. Establish OpenAPI-first contracts, shared Zod schemas, and automated testing/CI to prevent regressions.

## Workstreams & File-Level Plan

### 1. Tooling & Foundations
- Create `packages/config/env.ts` with zod-powered env loader shared by backend/web. Update `apps/backend/src/server.ts` to consume it.
- Introduce repo-wide TypeScript project references where needed; add `tsconfig.base.json` at root and tighten mobile/web configs (enable strict, no implicit any, JSX). Adjust `apps/backend/tsconfig.json` (remove `skipLibCheck`, align module ESM).
- Add ESLint + Prettier configs at root (`.eslintrc.cjs`, `.prettierrc`), plus `.editorconfig`.
- Update package scripts (`package.json` at root via new workspace tool) for `dev`, `build`, `typecheck`, `lint`, `fmt`, `test`, `test:api`, `test:e2e`, `db:migrate`, `db:seed`.
- Scaffold `pnpm` or `npm` workspaces (decide after audit of existing tooling) and update lockfiles.

### 2. Backend Platform
- Restructure backend source tree:
  - `apps/backend/src/app.ts` for Express app setup.
  - `apps/backend/src/lib` for utilities (logger, errors).
  - `apps/backend/src/middleware` for validation, auth, csrf, rate limiting, helmet, logging.
  - `apps/backend/src/schemas` for shared Zod definitions (import from `packages/shared` where possible).
  - `apps/backend/src/routes` reorganized per domain: `intake`, `matches`, `auth`, `profile`, `verification`, `privacy`.
- Implement typed request handlers using `zod` & `zod-express-middleware` (custom) to reject unknown fields.
- Replace in-memory sessions with Postgres persistence: add Prisma or Drizzle? Choose Prisma for speed.
  - Add `apps/backend/prisma/schema.prisma`, generated client, migrations to align with `infra/migrations` (sunset raw SQL or port structure into Prisma).
  - Update `infra/migrations` to `prisma/migrations` or maintain both (prefer Prisma).
- Implement OTP endpoints: `POST /v1/auth/request-otp`, `POST /v1/auth/verify-otp`, with rate limiting & Postgres store.
- Add verification adapter interface `src/verify/providers/*` with `mock.ts` default returning canned response. Provide DI container or simple registry.
- Build deterministic matching engine modules:
  - `src/match/matchingEngine.ts` to apply hard filters (age, radius, dealbreakers) and score via weighted sums.
  - `src/match/explanations.ts` to derive top reasons/conflicts from stored fields (no generative AI).
  - Store candidate/profiles in DB; add seeds referencing `seed/profiles.ts`.
- Update `/v1/matches/recommendations` endpoint to use engine + explanations, returning structured reasons/conflicts arrays.
- Add privacy endpoints `/v1/me/export`, `/v1/me/delete` with audit logging and background job stub.
- Ensure `/openapi.yaml` maintained (generate via `zod-to-openapi` or manual). Commit initial spec matching new routes.

### 3. Intake Wizard (Web)
- Add new `apps/web` (Vite + React + TypeScript + Tailwind + TanStack Router). Folder structure `apps/web/src/routes/intake/*` with steps: `Account`, `Basics`, `Location`, `Availability`, `Preferences`, `Dealbreakers`, `Media`, `ReviewConsent`.
- Implement shared state via React Query or Zustand; persist drafts to backend via `/v1/intake/draft` endpoints.
- Include accessibility features (semantic HTML, focus outlines, keyboard loops, aria-live for errors). Add skeleton loaders & empty states.
- Integrate verification toggles; hide doc upload unless consent given.
- Provide screenshot capture instructions; store assets in `docs/screens/`.

### 4. Mobile App Alignment
- Update RN screens to consume new structured APIs (match reasons/conflicts). Add accessibility improvements (Pressable with `accessibilityRole`, focus order). Optionally embed wizard via WebView or re-implement native flow after web shipped.
- Remove phantom routes (`/v1/concierge/negotiate`), replace with deterministic data.

### 5. Security & Observability
- Add `helmet`, CSP, rate limiter (e.g., `rate-limit-flexible`), CSRF tokens (double-submit cookie) for unsafe verbs.
- Introduce `pino` logger with PII filtering (structured logs). Connect to express middleware.
- Add request tracing IDs; prepare hook for feature flags (simple config service).
- Implement error boundary for web app; log to console with sanitized details.

### 6. Documentation & Governance
- Author `docs/Architecture.md`, `SECURITY.md`, `PRIVACY.md`, `TESTING.md`, plus update `README` quickstart & environment instructions.
- Document bundle size and API latency measurements in `docs/Audit.md` once instrumentation added.

### 7. Testing & CI
- Create `tests/unit` (Vitest) for matching engine & explanation generator.
- Create `tests/api` (Supertest) for intake/matches/auth/consent endpoints.
- Build Playwright suite under `apps/web/tests/e2e` covering intake happy path, validation rejection, consent gating; integrate `axe-core` for a11y assertions.
- Add GitHub Actions workflow `.github/workflows/ci.yml` running install, lint, typecheck, unit, api, e2e (headless browsers), caching node_modules, uploading Playwright traces on failure.

## Acceptance Criteria & Test Plan
| Requirement | Implementation Notes | Tests / Commands |
| --- | --- | --- |
| No phantom data | Matching engine only uses stored profile fields; UI hides missing props | `tests/unit/matchingEngine.spec.ts`; `tests/api/matches.reasons.test.ts`; Playwright check `intake-results.spec.ts` ensuring undefined fields absent |
| Validation errors | Zod schemas for each payload; respond 400 with per-field messages | `tests/api/intake.validation.test.ts`; Playwright `intake-validation.spec.ts` verifying inline errors |
| Consent gates | Backend checks consent flag before verification endpoints; UI hides buttons | `tests/api/verification.consent.test.ts`; Playwright `consent-gate.spec.ts` |
| Explainable matches | `src/match/explanations.ts` returns reasons/conflicts arrays | Property-based test `tests/unit/explanations.property.test.ts` (fast-check) |
| Accessibility | Axe audit + keyboard nav | Playwright `a11y-intake.spec.ts` invoking axe; manual checklist logged in `docs/TESTING.md` |
| Security smoke | CSRF token required, helmet enabled, OTP rate limited | `tests/api/security.csrf.test.ts`; `tests/api/auth.otpRateLimit.test.ts` |
| Polish | Skeleton loaders & error states in wizard/results | Playwright `ui-polish.spec.ts` verifying skeleton presence before data |

### Tooling & Runbook
- **Type checks:** `npm run typecheck` (runs `tsc --noEmit` in backend/web/mobile workspaces).
- **Lint/format:** `npm run lint`, `npm run fmt`.
- **Unit tests:** `npm run test` (Vitest); coverage output required.
- **API tests:** `npm run test:api` (Supertest, uses test DB seeded via `db:seed`).
- **E2E tests:** `npm run test:e2e` (Playwright with `--reporter=line`).
- **Database:** `npm run db:migrate`, `npm run db:seed` after environment bootstrap.

## Sequencing
1. Tooling foundations & env loader.
2. Backend restructuring + schemas + OpenAPI (keep concierge routes functional via adapters during transition).
3. Matching engine + deterministic recommendations; sunset generative endpoints.
4. Intake wizard & consent flows.
5. Verification adapters & privacy endpoints.
6. Mobile alignment & polish.
7. Observability + docs + CI + final QA (bundle size & latency capture).

This plan keeps the product operational while layering in security, compliance, and explainability features required for release.