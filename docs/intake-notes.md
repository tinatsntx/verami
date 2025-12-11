# Intake implementation notes (current state, pre-refactor)

## UI entry points
- Web wizard routes: `apps/web/src/App.tsx` routes `/intake/*` to `IntakeLayout` with steps:
  - `AccountStep`, `BasicsStep`, `LocationAvailabilityStep`, `PreferencesStep`, `DealbreakersStep`, `MediaStep`, `ReviewConsentStep` (under `apps/web/src/routes/intake/`).
- Wizard state/hooks: `apps/web/src/hooks/useIntakeWizard.tsx` loads/saves draft, validates sections, and submits via existing API calls.
- Mobile proxies to web intake: `apps/mobile/src/screens/IntakeWizard.tsx` embeds the web URL.

## Schemas and payloads
- Source of truth: `apps/web/src/schemas/intake.ts` (mirrored in `apps/backend/src/schemas/intake.ts` and `packages/shared/src/schemas/intakeWizard.ts`).
- Shapes:
  - `IntakeDraft` (client-side, partial/optional).
  - `IntakeSubmitInput` (required fields enforced).
  - `createEmptyDraft()`, `pruneDraftForSave()`, and `buildSubmitPayload()` normalize before submit.
- Section schemas:
  - `account`: `{ email, phone?, otpConsent }` (submit requires email, otpConsent true).
  - `basics`: `{ displayName, birthdate?, pronouns?, relationshipIntent (long_term|casual|exploring), genderIdentities[], sexualOrientations[], relationshipStyles[] }` (arrays required on submit).
  - `location`: `{ city, coordinates?, willingToTravelKm?, availability: { timezone, typicalWeek?, budget? } }` (submit requires city + timezone).
  - `preferences`: `{ ageMin?, ageMax?, values?, interests? }`.
  - `dealbreakers`: `{ mustNot?, lifestyle: { smoking, drinking, wantsKids }, safety? }` (lifestyle required on submit).
  - `media`: `{ photos?, selfieVerified? }`.
  - `review`: `{ matchmakingConsent, verificationConsent, notesForMatchmaker? }` (consents required on submit).

## API endpoints (current)
- Backend routes: `apps/backend/src/routes/intake.ts`
  - `GET /v1/intake/draft` (session-bound draft retrieval).
  - `POST /v1/intake/save-draft` (persist draft) – validated by `intakeSaveDraftSchema`.
  - `POST /v1/intake/submit` (final submission) – validated by `intakeSubmitSchema`.
- Concierge intake endpoints (`apps/backend/src/routes/concierge.ts`) use a separate schema but can ingest `intakeSummary` derived from the wizard.

## Confidence / gating usage
- No standalone `calculateConfidence` function found in the web app; instead, downstream engines consume intake completeness:
  - Trait engine normalization and overrides: `packages/trait-engine/src/rules.ts` and `packages/trait-engine/src/sensitive.ts` read fields like relationship intent, lifestyle (smoking/drinking), distance (`willingToTravelKm`), availability, etc.
  - Profiler runtime (`apps/backend/src/lib/profilerRuntime.ts`) ingests `intake` to derive signals (e.g., email/phone presence, media count, location/timezone) that likely feed confidence/risk gating.
- Implication: Any conversational UX must preserve the exact `IntakeDraft`/`IntakeSubmitInput` shape so these downstream consumers see the same fields; no weighting logic should be altered.

## Submission flow
- `useIntakeWizard` handles per-section validation with `intakeSectionSchemas`, saves drafts, and on submit calls backend `/v1/intake/submit`.
- `pruneDraftForSave` removes empty fields/objects before parsing; `buildSubmitPayload` enforces the submit schema.

## Notes for refactor
- Keep section keys (`account`, `basics`, `location`, `preferences`, `dealbreakers`, `media`, `review`) and field ids unchanged.
- Any conversational state should map 1:1 to `IntakeDraft`; adapters should call `buildSubmitPayload` before submission.
- Leave the existing wizard intact behind a flag until the conversational flow is validated.
