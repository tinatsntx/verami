# Audit

## Stack Overview
- Monorepo with npm workspaces; backend served by Express app bootstrapped in `apps/backend/src/server.ts` and route modules under `apps/backend/src/routes/`.
- Backend integrations implied: Prisma database client (`apps/backend/src/routes/auth.ts`), OpenAI concierge flows (`apps/backend/src/routes/concierge.ts`), PayPal stakes (`apps/backend/src/routes/stakes.ts`), mock verification provider (`apps/backend/src/routes/verification.ts`).
- Frontend is a Vite + React Router SPA using React Query and Tailwind (`apps/web/src/main.tsx`, `apps/web/src/styles/tailwind.css`). Intake wizard rendered via `apps/web/src/routes/intake/*` with shared Zod schemas from `@duet/shared`.

## Current Behavior
- Intake wizard captures sections in context, applies per-section Zod parsing, saves drafts to `/v1/concierge/intake/draft` and drives navigation with `WizardNavigation` (`apps/web/src/hooks/useIntakeWizard.tsx`).
- Concierge API keeps sessions and drafts in-memory, calls OpenAI helpers to complete transcripts and suggest matches, returning narrative context + candidate details (`apps/backend/src/routes/concierge.ts`).
- Auth routes issue OTP codes and upsert consent flags on the profile; verification routes check `consentVerification` before starting a provider check (`apps/backend/src/routes/auth.ts`, `apps/backend/src/routes/verification.ts`).
- Matching route surfaces ranked candidates via deterministic engine but currently exposes only read-only GET `/suggestions` (`apps/backend/src/routes/matches.ts`).

## Gaps & Risks
- Intake wizard lacks server submission flow, OTP UX, and granular validation feedback per field; section gate logic depends on manual booleans instead of schema-derived requirements (`apps/web/src/routes/intake/*.tsx`).
- Draft persistence relies on in-memory maps, so restarts lose state; no rate-limiting, auth, or ownership checks on draft endpoints (`apps/backend/src/routes/concierge.ts`).
- Verification flow depends on prior consent but wizard never POSTs `/v1/auth/consent`; no UI to launch `/v1/verification/document/start` or poll status (`apps/web/src/routes/intake/ReviewConsentStep.tsx`).
- Matching recommendations mix AI-driven concierge summaries with deterministic endpoint; there is no shared scoring record or explanation persistence (`apps/backend/src/routes/concierge.ts`, `apps/backend/src/routes/matches.ts`).
- Accessibility polish needed: several clickable pills rendered as bare <button> without labels/ARIA states, navigation buttons always present even when disabled, and no focus management when steps change (`apps/web/src/routes/intake/*.tsx`).
