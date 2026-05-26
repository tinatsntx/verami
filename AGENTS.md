# RCFA Trait Engine + Matching Integration (Repo Instructions)

You are implementing an evidence-based Relationship Compatibility & Functioning Assessment (RCFA) integration into this dating app.

## Non-negotiable product constraints (must enforce in code + UI)
- This is a NON-diagnostic consumer assessment. Do not present as medical/psychiatric/clinical. No diagnosis language.
- Do NOT ask for or store medical/mental health diagnoses, medications, trauma histories, or protected class targeting as scored traits.
- Participant-facing UI MUST NOT display trait names per item during administration. Only show neutral instructions and item text.
- Scoring keys MUST remain server-side. Client should receive only user-safe summaries + compatibility vector components (no item-to-trait mapping).
- Matching must NOT be shown as a single deterministic "compatibility score." It must return a vector (6-10 dimensions) + neutral explanations.
- "Deal-breaker mismatches" are allowed ONLY for explicit stated preferences (e.g., wants kids vs not), never inferred from traits.

## Integration overview
- After the existing main intake questions complete, run RCFA Quick form by default (44 items).
- Offer RCFA Full form as optional later ("improve your matching accuracy") or as a retake when data quality is low.
- Use one-item-at-a-time administration compatible with AI chat.
- Randomize item order within modules; ensure semantic inconsistency pairs are widely separated.
- Add validity / data-quality flags: attention checks (2), impression management (4-8), inconsistency pairs (4), speeding, straight-lining, acquiescence, extreme responding.
- If validity flags trigger, the AI should offer ONE calm re-check without revealing tricks.

## Required outputs
1) Individual Profile:
- Big Five constructs
- Attachment Anxiety + Avoidance
- Relationship process constructs: emotion regulation, conflict repair/collaboration, empathy/responsiveness, trust/forgiveness, commitment orientation (or the optional constructs configured)

2) Pair Compatibility:
- Foundational Fit (explicit preferences only): alignment + explicit deal-breaker mismatch flags
- Process Fit: dyadic interaction fit across stress/conflict/closeness/empathy/trust
- Compatibility vector (6-10 dimensions) with categorical statuses, not a single score

3) Validity gating:
- Compute data_quality_score (0-100) + interpretability: INTERPRETABLE / CAUTION / NOT_INTERPRETABLE
- If NOT_INTERPRETABLE: do not use for match ranking; soft-message user and offer retake/recheck.

## Artifacts & file paths
Prefer to read assessment files from:
- config/rcfa/rcfa_v1/participant_view.json
- config/rcfa/rcfa_v1/scoring_key.json

If not present, fail gracefully with a clear error instructing where to put them.

## Engineering expectations
- Follow existing repo conventions (framework, routing, db, types).
- Add migrations if needed; keep PII minimal; secure storage.
- Add tests: scoring, validity flags, session flow, and compatibility vector computation.
- Add feature flags for gradual rollout:
  - FEATURE_RCFA_ENABLED
  - FEATURE_RCFA_MATCH_RANKING_ENABLED
  - FEATURE_RCFA_EXPLANATIONS_ENABLED

Why this works: Codex reads and follows AGENTS.md automatically during runs, so you get consistent behavior across tasks.

## Repository Operating Guardrails
- Run setup with: `npm run bootstrap`
- Baseline validation commands:
  - `npm run lint`
  - `npm run typecheck`
  - `npm run test`
  - `npm run build`
- For focused checks during incremental batches, run affected workspace commands (for example `npm run test --workspace apps/backend`).
- After each safe batch of 1-3 related changes:
  - run relevant verification commands,
  - commit with a clear message and `Verification:` block in the commit body,
  - push immediately to origin.
- DB-backed backend suites require `DATABASE_URL`; do not point them at the live Render Postgres instance because the tests create, update, and delete real rows.
- If local Postgres is unavailable, create or use a dedicated non-production Render Postgres instance for DB-backed verification before running mutating route tests.
- Do not use destructive git operations (`git reset --hard`, force-push, or history rewriting).
- Do not commit secrets or private environment values; only update examples/docs.
- Request logging must record route paths without query strings in both `apps/backend` and `packages/api`, including route-local webhook/auth failure logs; query parameters can contain emails, tokens, or other sensitive values.
- Vera/Sentinel agent-persona changes must keep feature-flag behavior, persisted domain-audit events, and privacy export/delete coverage in sync for agent suggestions, feedback, and risk decisions.

## Common workflows (from README)
- Install workspaces: `npm install`
- Infra up (local Postgres): `cd infra && docker compose up -d` then `psql postgresql://duet:duet@localhost:5432/duet -f migrations/001_init.sql`
- Run services: `npm run dev:backend`, `npm run dev:backend:worker`, `npm run dev:backend:cron`, `npm run dev --workspace apps/web` (or `npm run dev:web`), `npm run dev:mobile`, `npm run dev:api`
- Formatting: `npm run fmt` / `npm run fmt:check`
- Targeted tests: `npm run test:backend`, `npm run test:web`, `npm run test:e2e`, `npm run test:e2e:live`, `npm run test:operator-stack-db`, `npm run test --workspace packages/api`
- Phone verification guardrail check: `npm run test --workspace apps/backend -- src/routes/phoneVerificationGuardrails.test.ts` (skips when `DATABASE_URL` is unset)
- Face Check regression check: `npm run test:api --workspace apps/backend -- src/services/faceCheck.test.ts src/routes/identityFaceCheck.test.ts`
- Intake face-check gate check: `npm run test --workspace apps/backend -- src/routes/intake.faceCheck.test.ts src/routes/intake.validation.test.ts`
- Playwright deps: `npx playwright install --with-deps`
- Sprint 0 Makefile helpers: `make install`, `make dev-api`, `make lint`, `make typecheck`, `make test`
- Feature flag toggles (dev only): `npm run strict:on`, `npm run strict:off`
- Seed data (dev only, requires DB): `npm run db:seed` (apps/backend), `npm run db:seed --workspace packages/api` (Verami API), `npm run seed:candidates`
- DB migrate/schema commands: `npm run db:migrate` (apps/backend), `npm run db:migrate --workspace packages/api` (Verami API / Makefile `db-migrate`), `npm run db:push --workspace apps/backend` (CI/local schema push)
- Compatibility evals: `npx tsx scripts/compat_eval.ts` (CI writes `runs.compat.jsonl` / `runs.compat.log`)
- Selfie verifier fallback: `npm run selfie:verify --workspace apps/backend`
- Release/QA helpers: `npm run release:doctor`, `npm run release:repo-proof`, `npm run release:preflight:live`, `npm run release:live:required`, `npm run release:go-no-go`, `npm run release:smoke:live`, `npm run release:smoke:live-ui`, `npm run release:signoff`, `npm run release:signoff:live`, `npm run release:signoff:staging`, `npm run release:activate:first-cohort`, `npm run release:watch:first-cohort`, `npm run qa:seed:match-chat`, `npm run sim`

## Review guidelines
- Focus review comments on correctness, security, data handling, deployment, migration, and test risks.
- Flag missing tests when a changed behavior lacks targeted validation.
- Flag secrets, tokens, credentials, PII/PHI exposure, or unsafe logging as high priority.
- Request logging must store sanitized paths only; do not log query strings because emails, tokens, and other sensitive values can appear there.
- Flag risky changes to auth, permissions, payments, webhooks, background jobs, scheduling, email/SMS, database migrations, and dependency versions.
- Avoid style-only comments unless they hide a real correctness or maintainability risk.
- Prefer minimal, local fixes over broad refactors.
