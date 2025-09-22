# Refactor Plan

## 1. Intake wizard with Zod validation
1. Derive step requirements directly from `intakeWizardDraftSchema` when computing `canContinue` to eliminate manual booleans (`apps/web/src/hooks/useIntakeWizard.tsx`, `apps/web/src/routes/intake/*.tsx`).
2. Replace `onNext={() => undefined}` with a shared `handleNext(stepId)` helper that calls `validateSection` and triggers navigation so buttons respect validation (`apps/web/src/routes/intake/*.tsx`).
3. Surface field-level errors by catching `ZodError` issues and mapping them to inputs (e.g. pass errors via props, add `aria-invalid` + `aria-describedby`).
4. Add OTP request + verification flows: call `/v1/auth/request-otp` on blur of email, gate advance on `/v1/auth/verify-otp` success, persist consent via `/v1/auth/consent` before moving off Review (`apps/backend/src/routes/auth.ts`).
5. On final submit, post the parsed draft to a new `/v1/concierge/intake/complete` endpoint and reset context after success (`apps/backend/src/routes/concierge.ts`).

## 2. Consent-gated document verification (mock adapter)
1. Ensure Review step toggles immediately POST `/v1/auth/consent` with both consent flags and updates context from response (`apps/backend/src/routes/auth.ts`).
2. Add CTA panel that calls `/v1/verification/document/start` when user opts in; surface provider link or instructions from response (`apps/backend/src/routes/verification.ts`).
3. Poll `/v1/verification/status?email=` via React Query until terminal state; show status + retry guidance in Review step.
4. Stub `verificationProvider` mock to log reference IDs and simulate status progression for local testing.

## 3. Deterministic matching + “why” explanations
1. Move concierge match generation off OpenAI response: call `rankCandidates` with captured snapshot to produce candidates + reasons (`apps/backend/src/routes/concierge.ts`, `apps/backend/src/routes/matches.ts`).
2. Normalize explanation fields (`sharedValues`, `whyItWorks`, `conversationStarter`) into a deterministic template generated from `MatchResult` metadata.
3. Persist snapshots + match decisions via Prisma before responding so future “why” panels can be revisited (requires new repository layer alongside `loadCandidateSnapshots`).
4. Expose `/v1/matches/recommendations` that returns ranked matches + explanation breakdown for the frontend intake completion screen.

## 4. UI polish + accessibility
1. Add focus management on step change (move focus to `<h1>` or step heading) within `IntakeLayoutInner` (`apps/web/src/routes/intake/IntakeLayout.tsx`).
2. Convert pill buttons to toggle chips with `role="checkbox"`/`aria-pressed` and keyboard support (`apps/web/src/routes/intake/*.tsx`).
3. Disable submit buttons via `type="submit"` + form submission rather than click handler; show inline loading states on async actions (`apps/web/src/routes/intake/*.tsx`).
4. Extend Tailwind theme for consistent contrast and ensure icons/text meet WCAG ratios; audit `WizardNavigation` for focus outlines and announce save progress (`apps/web/src/components/WizardNavigation.tsx`).
