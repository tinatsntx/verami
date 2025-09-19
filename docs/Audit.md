# Duet Concierge – Current State Audit

## Stack Snapshot
- **Backend:** Node 20, Express 4, TypeScript (strict=true but `skipLibCheck`), `tsx` for dev reload, no framework-level auth/validation. Uses OpenAI SDK directly; no structured schema layer.
- **Frontend:** React Native (Expo SDK 51) app in `apps/mobile`; navigation via `@react-navigation/native`. No web client.
- **Database:** Postgres assumed (Docker + SQL migration in `infra/migrations/001_init.sql`) with `pg` pool helper, but API routes never reference the DB. No ORM/migrations wiring.
- **Auth/Identity:** None implemented. No sessions, OTP, or verification endpoints.
- **Testing:** No project-owned unit, integration, or E2E tests. Only dependency tests in `node_modules`.
- **Tooling:** No ESLint/Prettier configs, no formatting or lint scripts, no CI, no OpenAPI spec, no env typing.

## Gaps Against Requirements
- **Intake experience:** Mobile app only has a single chat (`ConciergeChat.tsx`) with the concierge; no multi-step wizard, no draft persistence, no review/consent checkpoint.
- **Matching engine:** `/v1/matches/suggestions` calls the OpenAI concierge prompt, returning free-form prose. There is no deterministic filtering or stored scoring, and explanations come straight from the model (fails "no phantom data").
- **Identity & verification:** No email OTP flow, no consent toggles, no verification adapters.
- **Privacy & safety:** No consent capture, `/me/export` or `/me/delete` endpoints, no redaction logic, no policy docs.
- **Security posture:** `helmet`, CSRF, rate limiting, request validation, and structured error handling are absent. Stripe routes expose colon-mangled paths (`stake:hold`) and accept arbitrary payloads without verification.
- **Observability:** No request logging, metrics, tracing, or error boundaries. No feature flag framework.
- **Performance & UX polish:** RN screens use inline styles, no Tailwind/nativewind, no skeleton loaders, no accessibility affordances (contrast, landmarks, keyboard nav). API responses block on OpenAI; no caching or timeouts.
- **OpenAPI-first mandate:** No `openapi.yaml` or typed DTOs. Shared schemas folder does not exist.
- **Package scripts:** Backend only supplies `dev`; mobile only `start/android/ios`. Missing build/typecheck/lint/test/db scripts.

## Data Integrity / Phantom Data Risks
- `apps/mobile/src/screens/Match.tsx` hits `/v1/concierge/negotiate`, which is **undefined** server-side, so UI implies functionality that does not exist.
- `/v1/matches/suggestions` fabricates "real candidates" via LLM text, ignoring actual candidate catalog introduced in `matchmaker/candidates.ts` (unused). Violates "no phantom data" and explainability requirements.
- `feedback` route echoes arbitrary `scores`/`notes` without validation or persistence; nothing ensures fields were actually collected.
- Mobile copy (Home screen) references "Today’s Suggestions" even though backend returns raw LLM prose. No structure or reason/ conflict breakdown.

## Version & Config Notes
- Backend uses TypeScript 5.4.5; no `tsc --noEmit` script, and current run fails (`@types/pg` missing, Stripe API version literal mismatch flagged).
- Expo project extends `expo/tsconfig.base` without stricter compiler options.
- No ESLint/Prettier configuration; formatting inconsistent (mix of `'` and `"`, stray high-ASCII quotes like ``Today??Ts``).
- `Stripe` client pinned to API version `2024-06-20`, but TypeScript type expects literal `'2023-10-16'`; build currently errors.

## Testing & Quality Status
- No automated test scaffolding (Jest/Vitest, Supertest, Playwright, axe, etc.).
- No manual QA artifacts, screenshots, or acceptance criteria captured.
- No seed data aside from static `matchmaker/candidates.ts` (not wired to API).

## Documentation & Governance
- README offers minimal context (no quickstart / env instructions for current flow).
- No SECURITY.md, PRIVACY.md, Architecture docs, or Testing guide.
- No `openapi.yaml` or schema references; request/response shapes only implied by code.

## Key Risks to Address First
1. Establish authoritative data layer & schemas before expanding UI (prevent phantom info).
2. Introduce authentication/consent primitives and verification adapter interface.
3. Replace AI-generated match endpoints with deterministic engine + explanation builder.
4. Stand up validation/security middleware (Zod, CSRF, helmet, rate limiting) plus typed env loader.
5. Lay down tooling scaffolding (scripts, linting, tests, CI, docs) before feature expansion.