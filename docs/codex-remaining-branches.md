# Codex Remaining Branches Second Pass

Date: 2026-04-28

Base branch: `origin/main`

Work branch: `codex/remaining-branch-tests`

Remote cleanup status: after this branch was pushed, the 23 superseded source branches listed below were deleted from `origin`. The 13 protected-area branches remain intentionally retained.

## Executive summary

Reviewed the 36 remote branches intentionally left after the first branch audit cleanup. The safe path was not another mass merge. Most remaining branches were either already superseded by `origin/main`, contained useful tests that could be extracted without old package or CI churn, or touched protected areas that should remain isolated for human review.

This branch consolidates the useful low-risk work from the remaining test branches:

- Added missing conversational-profiler tests for retrieval and profiler value adaptation.
- Added missing trait-engine rules and PII tests.
- Fixed a PII phone-redaction bug where `+` and `(` could be left behind after redaction.
- Added missing IDV mock-provider coverage without taking unrelated chemistry service import changes.

## Branches consolidated here

| Source branch | What was taken | What was rejected |
| --- | --- | --- |
| `origin/add-trait-engine-rules-test-3235585634248767965` | `packages/trait-engine/__tests__/rules.test.ts` | Old `apps/backend/package.json` changes. |
| `origin/jules-10342241851901179076-3afa5950` | `packages/conversational-profiler/tests/profilerValueAdapter.test.ts` | Old `apps/backend/package.json` changes. |
| `origin/jules-add-retrieval-tests-16795397256279336491` | `packages/conversational-profiler/tests/retrieval.test.ts` | Old `apps/backend/package.json` changes. |
| `origin/add-pii-tests-12560444566603139303` | `packages/trait-engine/__tests__/pii.test.ts` plus the one-line phone regex fix in `packages/trait-engine/src/pii.ts`. | Unrelated `apps/backend/src/services/chemistryV2.ts` no-op/different branch context. |
| `origin/test/mock-provider-coverage-13159108353673570717` | `packages/idv/src/plugins/mockProvider.test.ts` | Runtime `apps/backend/src/services/chemistryV2.ts` import rewrite. |

## Superseded branches safe to delete

These branches should not be merged. Their useful files are either already identical on `origin/main`, consolidated on `codex/remaining-branch-tests`, or stale/conflicting with current CI and package layout. They were deleted from `origin` after the consolidation branch was pushed.

- `origin/add-idv-types-tests-12554786704247347304`
- `origin/add-matching-tests-1514123515648321719`
- `origin/add-openai-tests-12694378839221744539`
- `origin/add-pii-tests-12560444566603139303`
- `origin/add-rerank-test-6089919676770378156`
- `origin/add-test-openaiClient-15732634470539851233`
- `origin/add-tests-for-questions-sensitive-16518070301628535099`
- `origin/add-trait-engine-rules-test-3235585634248767965`
- `origin/add-validation-tests-17351146293781972005`
- `origin/fix-missing-profilestate-tests-1161455065090128739`
- `origin/jules-10342241851901179076-3afa5950`
- `origin/jules-4469011467312790958-82fcde5b`
- `origin/jules-add-retrieval-tests-16795397256279336491`
- `origin/jules-add-stealth-tests-8855648778095536162`
- `origin/jules-mrz-tests-16294432358472466560`
- `origin/jules-remove-zodissue-import-16453812033159090685`
- `origin/jules/reciprocal-matcher-tests-18095613487706883862`
- `origin/remove-unused-route-import-e2e-7270035909125716443`
- `origin/security-fix-insecure-randomness-verification-token-9726198099610003585`
- `origin/test/bias-8681672087898212112`
- `origin/test/mock-provider-coverage-13159108353673570717`
- `origin/testing/env-ts-6257380538145961742`
- `origin/testing/playwright-config-7701963065277114036`

## Branches still retained for human review

These were deliberately not deleted or merged. They touch deployment, PayPal, migrations, admin/security middleware, privacy/delete, or runtime performance behavior.

- `origin/codex/sprint-10-render-config`
- `origin/codex/sprint-11-intake-smoke-tests`
- `origin/codex/sprint-12-paypal-webhooks`
- `origin/codex/sprint-13-selfie-backfill`
- `origin/codex/sprint-14-enum-migration-safety`
- `origin/infra/render-blueprint-instance`
- `origin/infra/render-project-blueprint`
- `origin/infra/render-project-envgroup`
- `origin/jules-300657218826009769-edc348fd`
- `origin/perf-account-deletion-1971060139570874024`
- `origin/perf-optimize-domain-event-publisher-12625866501357197684`
- `origin/perf-rcfa-cache-batch-insert-14050362179543768515`
- `origin/perf/optimize-expire-matches-17341240231022048651`

## Verification

Passed on `codex/remaining-branch-tests`:

- `npm test --workspace packages/conversational-profiler -- --runTestsByPath tests/profilerValueAdapter.test.ts tests/retrieval.test.ts`
- `npm test --workspace packages/trait-engine -- --runTestsByPath __tests__/pii.test.ts __tests__/rules.test.ts`
- `npm test --workspace packages/idv -- src/plugins/mockProvider.test.ts`
- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run build`

Observed non-blocking warnings only:

- Existing `ts-jest` isolatedModules deprecation/config warnings.
- Existing React Router future flag warnings in web tests.
- Existing Vite CJS API deprecation and bundle-size warnings.

## Recommended next action

Merge `codex/remaining-branch-tests` into `main` only after reviewing this small patch. The 23 superseded source branches are already deleted from `origin`; keep the 13 retained branches isolated until someone explicitly reviews their protected-area behavior.
