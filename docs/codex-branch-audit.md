# Codex Branch Audit

Date: 2026-04-28

Base: `origin/main` at `fb5af0631cf1eb16a6219cfe46c64bc216b61dc7`

Integration branch: `codex/integration-branch-audit`

Post-review status: merged into `origin/main` on 2026-04-28 as `9ce3309c41ef5c4cddad7dd7aab32cf14d27c7ba`. Remote cleanup then removed all branches already merged into `origin/main` plus the audit-classified duplicate/stale rejects. A final unsafe-branch cleanup on 2026-04-28 removed the remaining unmerged remote branches that were not safe to merge, and closed PR #21.

## Executive summary

I audited all remote branches not merged into `origin/main` and did not touch or push `main`.

- Remote branches already merged into `origin/main`: 74
- Remote branches not merged into `origin/main`: 40
- Branches auto-integrated into `codex/integration-branch-audit`: 1
- Branches probed but not integrated: 2
- Branches requiring human review or cherry-pick review: 37

Only one branch met the automatic integration rules: `origin/chore/update-agents-workflows`. It is documentation-only and updates `AGENTS.md` command references for `dev:web` and `test:web`.

No auth, payment, migration, Twilio, email, privacy/delete, admin permission, verification, environment, or deployment behavior branches were merged.

Final cleanup status:

- Open GitHub PRs after cleanup: 0
- Remote branches not merged into `origin/main` after cleanup: 0
- Deleted unsafe/human-review-only remote branches: 13
- Closed stale unsafe PR: #21, `perf-rcfa-cache-batch-insert-14050362179543768515`

## Test results

Commands run on `codex/integration-branch-audit`:

- `npm ci` passed. Warning: local Node/npm are `v24.12.0` / `11.6.2`; repo declares Node `20.x` / npm `10.x`. Existing audit/deprecation warnings were reported.
- `npm run lint` passed.
- `npm run typecheck` passed.
- `npm run test` passed. Expected existing test stderr/warnings appeared, including React Router future flag warnings, mocked network failure logs, and DB-backed suites skipped when local DB is not configured.
- `npm run build` passed.

## Integrated branches

| Branch | Risk | Ahead / behind | Decision | Result |
| --- | --- | ---: | --- | --- |
| `origin/chore/update-agents-workflows` | LOW | 1 / 95 | AUTO-INTEGRATE-CANDIDATE | Merged and committed as `0076dc7` on `codex/integration-branch-audit`. |

Integrated change:

- `AGENTS.md`: documents `npm run dev:web` as the web dev shortcut and adds `npm run test:web` to targeted tests.

## Probed but rejected

| Branch | Risk | Ahead / behind | Decision | Reason |
| --- | --- | ---: | --- | --- |
| `origin/jules-792881461290845291-e174c28c` | LOW | 2 / 139 | DUPLICATE-IGNORE | `packages/conversational-profiler/tests/informationGain.test.ts` is already present on `origin/main`; `merge --no-commit` produced no tree changes, so the merge was aborted. |
| `origin/remove-unused-route-import-e2e-7270035909125716443` | LOW | 1 / 139 | CHERRY-PICK-ONLY | Useful E2E helper cleanup idea, but `merge --no-commit` conflicted in `apps/web/tests/e2e/dashboard-messages-ui.spec.ts`; merge was aborted. |

## Branch inventory

The file list column is the high-signal diff from `git diff --name-only origin/main...BRANCH`. For large/stale branches, the listed files are representative risk-bearing files rather than every repeated inherited file.

| Branch | Last commit | Ahead / behind | Apparent purpose | Changed files / diff summary | Overlap | Risk | Recommendation |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| `origin/add-idv-types-tests-12554786704247347304` | 2026-03-11 | 3 / 139 | Add IDV type tests and a chemistry type fix. | `apps/backend/src/services/chemistryV2.ts`, `package-lock.json`, `packages/idv/src/types.test.ts`; 564 insertions, 83 deletions. | March test branches, IDV test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/add-matching-tests-1514123515648321719` | 2026-03-11 | 2 / 139 | Add conversational profiler matching tests. | `apps/backend/package.json`, `packages/conversational-profiler/tests/matching.test.ts`; 206 insertions. | March profiler test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/add-openai-tests-12694378839221744539` | 2026-03-11 | 2 / 139 | Add conversational profiler OpenAI client tests. | `apps/backend/package.json`, `packages/conversational-profiler/tests/openaiClient.test.ts`; 220 insertions. | `add-test-openaiClient-*`. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/add-pii-tests-12560444566603139303` | 2026-03-11 | 3 / 139 | Add PII stripping tests and adjust phone regex boundary. | `apps/backend/src/services/chemistryV2.ts`, `packages/trait-engine/__tests__/pii.test.ts`, `packages/trait-engine/src/pii.ts`; 122 insertions. | Trait-engine privacy/test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/add-rerank-test-6089919676770378156` | 2026-03-11 | 2 / 139 | Add reciprocal matcher rerank tests. | `apps/backend/package.json`, `packages/reciprocal-matcher/__tests__/rerank.test.ts`; 271 insertions. | Reciprocal matcher test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/add-test-openaiClient-15732634470539851233` | 2026-03-11 | 3 / 139 | Add OpenAI client tests. | `packages/conversational-profiler/tests/openaiClient.test.ts`, `packages/shared/package.json`; 315 insertions, 31 deletions. | `add-openai-tests-*`. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/add-tests-for-questions-sensitive-16518070301628535099` | 2026-03-11 | 2 / 139 | Add questions-sensitive tests. | `apps/backend/package.json`, `packages/conversational-profiler/tests/questions_sensitive.test.ts`; 63 insertions. | March profiler test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/add-trait-engine-rules-test-3235585634248767965` | 2026-03-11 | 2 / 139 | Add trait-engine rules tests. | `apps/backend/package.json`, `packages/trait-engine/__tests__/rules.test.ts`; 354 insertions. | Trait-engine test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/add-validation-tests-17351146293781972005` | 2026-03-11 | 2 / 139 | Add IDV validation tests. | `apps/backend/package.json`, `packages/idv/src/validation.test.ts`; 188 insertions. | IDV test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/chore/update-agents-workflows` | 2026-04-14 | 1 / 95 | Update AGENTS workflow command docs. | `AGENTS.md`; 2 insertions, 2 deletions. | None material. | LOW | AUTO-INTEGRATE-CANDIDATE |
| `origin/code-health-cors-import-7875038146909150336` | 2026-03-11 | 1 / 139 | Remove unused CORS import. | No effective diff against current main. | Already represented on main. | LOW | DUPLICATE-IGNORE |
| `origin/codex/sprint-10-render-config` | 2025-12-16 | 1 / 535 | Render config and API host docs. | `README.md`, `SECURITY.md`, `apps/web/.env.example`, `apps/web/src/api/http.ts`, `infra/render/render.yaml`; deployment config touched. | Later sprint/render branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/codex/sprint-11-intake-smoke-tests` | 2025-12-16 | 2 / 535 | Add intake smoke tests and CI updates. | `.github/workflows/ci.yml`, backend auth tests, web E2E, `infra/render/render.yaml`, `package-lock.json`; 291 insertions. | Sprint 10/12/13/14 chain. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/codex/sprint-12-paypal-webhooks` | 2025-12-16 | 3 / 535 | PayPal webhook signature verification. | `apps/backend/src/routes/paypalWebhook.ts`, PayPal webhook tests, `.github/workflows/ci.yml`, `infra/render/render.yaml`, `package-lock.json`; 427 insertions. | Sprint 11/13/14 chain. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/codex/sprint-13-selfie-backfill` | 2025-12-16 | 4 / 535 | Selfie storage backfill and legacy handling. | `apps/backend/scripts/selfieBackfill.ts`, `apps/backend/src/routes/admin.ts`, PayPal webhook files, selfie storage service/tests, Render config; 640 insertions. | Sprint 12/14 chain. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/codex/sprint-14-enum-migration-safety` | 2025-12-16 | 5 / 535 | Prisma enum migration safety and preflight. | Migration SQL, admin route, PayPal route, status enum scripts/runbooks, Render config; 760 insertions. | Sprint 13 chain. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/fix-missing-profilestate-tests-1161455065090128739` | 2026-03-11 | 2 / 139 | Add profile state tests and backend package script tweak. | `apps/backend/package.json`, `packages/conversational-profiler/tests/profileState.test.ts`; 287 insertions. | March profiler test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/infra/render-blueprint-instance` | 2026-01-25 | 17 / 366 | Align Render blueprints to live UI inputs. | `docs/render*.md`, `infra/render/render.yaml`, root `render.yaml`; 715 insertions, 79 deletions. | Render infra branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/infra/render-project-blueprint` | 2026-01-21 | 1 / 366 | Add Render project layout docs/blueprint. | `docs/render.md`, `infra/render/README.md`, `infra/render/render.yaml`; 642 insertions. | Render infra branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/infra/render-project-envgroup` | 2026-01-22 | 1 / 366 | Document Render project env group scoping. | `docs/render.md`, `infra/render/README.md`, `infra/render/render.yaml`; 351 insertions. | Render infra branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/jules-10342241851901179076-3afa5950` | 2026-03-11 | 2 / 139 | Add profiler value adapter tests. | `apps/backend/package.json`, `packages/conversational-profiler/tests/profilerValueAdapter.test.ts`; 67 insertions. | March profiler test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/jules-300657218826009769-edc348fd` | 2026-03-11 | 2 / 139 | Add security middleware. | `apps/backend/src/app.ts`, `apps/backend/src/middleware/registerCoreMiddleware.ts`; 16 insertions. | Security/runtime middleware work. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/jules-4469011467312790958-82fcde5b` | 2026-03-11 | 5 / 139 | Fix CI typecheck by building dependencies and config tests. | `apps/backend/package.json`, `packages/config/__tests__/env.test.ts`; 174 insertions, 70 deletions. | Env/package test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/jules-6302060505935835099-aa42dd44` | 2026-03-12 | 9 / 119 | Broad CI/test cleanup stack. | 34 files including `.github/workflows/ci.yml`, multiple package manifests, `package-lock.json`, backend/web tests, generated `update*.js`; 166 insertions, 2350 deletions. | Superset of many March test branches. | HIGH | STALE-REJECT |
| `origin/jules-792881461290845291-e174c28c` | 2026-03-11 | 2 / 139 | Add information gain test. | `packages/conversational-profiler/tests/informationGain.test.ts`; already present on main. | Already represented on main. | LOW | DUPLICATE-IGNORE |
| `origin/jules-add-retrieval-tests-16795397256279336491` | 2026-03-11 | 2 / 139 | Add retrieval tests. | `apps/backend/package.json`, `packages/conversational-profiler/tests/retrieval.test.ts`; 152 insertions. | Profiler retrieval test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/jules-add-stealth-tests-8855648778095536162` | 2026-03-11 | 2 / 139 | Add stealth module tests. | `apps/backend/package.json`, `package-lock.json`, `packages/conversational-profiler/package.json`, stealth test; 469 insertions, 89 deletions. | Profiler package/test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/jules-mrz-tests-16294432358472466560` | 2026-03-11 | 2 / 139 | Add MRZ tests. | `apps/backend/package.json`, `packages/idv/src/utils/mrz.test.ts`; 133 insertions. | IDV test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/jules-remove-zodissue-import-16453812033159090685` | 2026-03-11 | 2 / 139 | Remove unused ZodIssue import and CI tweak. | `.github/workflows/ci.yml`, `apps/backend/src/middleware/validateResource.ts`; small diff. | CI/runtime validation branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/jules/reciprocal-matcher-tests-18095613487706883862` | 2026-03-11 | 4 / 139 | Add reciprocal matcher retrieval tests. | `package-lock.json`, `packages/reciprocal-matcher/__tests__/retrieval.test.ts`, `packages/reciprocal-matcher/package.json`; 599 insertions, 89 deletions. | Reciprocal matcher test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/perf-account-deletion-1971060139570874024` | 2026-03-11 | 1 / 139 | Optimize account deletion query. | `packages/api/src/services/accountDeletionService.ts`, account deletion tests, generated `update*.js`; 74 insertions. | Privacy/delete service area. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/perf-optimize-domain-event-publisher-12625866501357197684` | 2026-03-11 | 2 / 139 | Optimize domain event publisher batching. | `apps/backend/src/services/domainEventPublisher.ts`; 35 insertions, 25 deletions. | Runtime async/event behavior. | MEDIUM | NEEDS-HUMAN-REVIEW |
| `origin/perf-rcfa-cache-batch-insert-14050362179543768515` | 2026-03-11 | 4 / 139 | Batch insert RCFA cache / matches route performance. | `.github/workflows/ci.yml`, `apps/backend/src/routes/matches.ts`, `package-lock.json`, `package.json`; massive lockfile churn. | RCFA/perf/package branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/perf/optimize-expire-matches-17341240231022048651` | 2026-03-11 | 2 / 139 | Optimize match expiration query. | `apps/backend/package.json`, `packages/api/src/services/matchService.ts`; 24 insertions, 22 deletions. | Match service/perf branches. | MEDIUM | NEEDS-HUMAN-REVIEW |
| `origin/remove-unused-route-import-e2e-7270035909125716443` | 2026-03-11 | 1 / 139 | E2E route helper cleanup. | `apps/web/tests/e2e/*`, `apps/web/tests/e2e/helpers/route.ts`; 36 insertions, 87 deletions. | Current E2E tests have moved on. | LOW | CHERRY-PICK-ONLY |
| `origin/security-fix-insecure-randomness-verification-token-9726198099610003585` | 2026-04-01 | 1 / 99 | Use secure randomness for verification tokens. | `apps/backend/src/routes/verify.ts`, `apps/backend/src/routes/verify.test.ts`; 68 insertions. | Verification/security-sensitive route. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/test/bias-8681672087898212112` | 2026-03-11 | 3 / 139 | Add/fix trait-engine bias tests. | `apps/backend/package.json`, `packages/trait-engine/__tests__/bias.test.ts`; 135 insertions. | Trait-engine test branches. | MEDIUM | CHERRY-PICK-ONLY |
| `origin/test/mock-provider-coverage-13159108353673570717` | 2026-03-11 | 3 / 139 | Add IDV mock provider coverage. | `apps/backend/src/services/chemistryV2.ts`, `packages/idv/src/plugins/mockProvider.test.ts`; 187 insertions. | IDV/provider test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/testing/env-ts-6257380538145961742` | 2026-03-11 | 3 / 139 | Add config env tests. | `apps/backend/package.json`, `packages/config/src/env.test.ts`; 60 insertions. | Env/package test branches. | HIGH | NEEDS-HUMAN-REVIEW |
| `origin/testing/playwright-config-7701963065277114036` | 2026-03-11 | 2 / 139 | Add Playwright config test/build tweak. | `apps/backend/package.json`, `playwright.config.test.ts`; 31 insertions. | Test config/package branches. | MEDIUM | CHERRY-PICK-ONLY |

## Recommended merge candidates

Merged now:

- `origin/chore/update-agents-workflows`

No other branch should be batch-merged automatically.

## Branches to ignore

- `origin/code-health-cors-import-7875038146909150336`: no effective diff against current main.
- `origin/jules-792881461290845291-e174c28c`: useful test already exists on current main.

## Branches needing human review

These touch protected or production-sensitive areas and should be reviewed as normal code changes, not mass-merged:

- `origin/add-idv-types-tests-12554786704247347304`
- `origin/add-pii-tests-12560444566603139303`
- `origin/add-validation-tests-17351146293781972005`
- `origin/codex/sprint-10-render-config`
- `origin/codex/sprint-11-intake-smoke-tests`
- `origin/codex/sprint-12-paypal-webhooks`
- `origin/codex/sprint-13-selfie-backfill`
- `origin/codex/sprint-14-enum-migration-safety`
- `origin/infra/render-blueprint-instance`
- `origin/infra/render-project-blueprint`
- `origin/infra/render-project-envgroup`
- `origin/jules-300657218826009769-edc348fd`
- `origin/jules-4469011467312790958-82fcde5b`
- `origin/jules-mrz-tests-16294432358472466560`
- `origin/jules-remove-zodissue-import-16453812033159090685`
- `origin/perf-account-deletion-1971060139570874024`
- `origin/perf-optimize-domain-event-publisher-12625866501357197684`
- `origin/perf-rcfa-cache-batch-insert-14050362179543768515`
- `origin/perf/optimize-expire-matches-17341240231022048651`
- `origin/security-fix-insecure-randomness-verification-token-9726198099610003585`
- `origin/test/mock-provider-coverage-13159108353673570717`
- `origin/testing/env-ts-6257380538145961742`

## Cherry-pick-only branches

These appear to contain potentially useful tests or minor cleanup, but each also touches package manifests, CI/test config, or conflicts with current code. Do not merge the branch wholesale.

- `origin/add-matching-tests-1514123515648321719`
- `origin/add-openai-tests-12694378839221744539`
- `origin/add-rerank-test-6089919676770378156`
- `origin/add-test-openaiClient-15732634470539851233`
- `origin/add-tests-for-questions-sensitive-16518070301628535099`
- `origin/add-trait-engine-rules-test-3235585634248767965`
- `origin/fix-missing-profilestate-tests-1161455065090128739`
- `origin/jules-10342241851901179076-3afa5950`
- `origin/jules-add-retrieval-tests-16795397256279336491`
- `origin/jules-add-stealth-tests-8855648778095536162`
- `origin/jules/reciprocal-matcher-tests-18095613487706883862`
- `origin/remove-unused-route-import-e2e-7270035909125716443`
- `origin/test/bias-8681672087898212112`
- `origin/testing/playwright-config-7701963065277114036`

## Dangerous branches

These are high-risk because they touch protected areas:

- Payments/PayPal: `origin/codex/sprint-12-paypal-webhooks`, `origin/codex/sprint-13-selfie-backfill`, `origin/codex/sprint-14-enum-migration-safety`
- Database migrations/schema: `origin/codex/sprint-14-enum-migration-safety`
- Render/deployment config: `origin/codex/sprint-10-render-config`, `origin/codex/sprint-11-intake-smoke-tests`, `origin/infra/render-*`
- Verification/identity/IDV: `origin/add-idv-types-tests-*`, `origin/add-validation-tests-*`, `origin/jules-mrz-tests-*`, `origin/security-fix-insecure-randomness-verification-token-*`, `origin/test/mock-provider-coverage-*`
- Privacy/delete/PII: `origin/add-pii-tests-*`, `origin/perf-account-deletion-*`
- Admin/security middleware/runtime behavior: `origin/codex/sprint-13-selfie-backfill`, `origin/codex/sprint-14-enum-migration-safety`, `origin/jules-300657218826009769-edc348fd`, `origin/jules-remove-zodissue-import-*`
- Package/lockfile churn: most March test branches with `apps/backend/package.json`, `package.json`, or `package-lock.json`

## Duplicate and stale branches

Duplicate/no-op:

- `origin/code-health-cors-import-7875038146909150336`
- `origin/jules-792881461290845291-e174c28c`

Stale/reject:

- `origin/jules-6302060505935835099-aa42dd44`: broad, stale, overlapping generated patch/update files plus large deletions.
- Old sprint/render branches from December 2025 and January 2026 should not be merged as branches. If any content is still desired, extract it into a new small branch after human review.

## Exact next action recommendation

Completed action: `codex/integration-branch-audit` was reviewed, merged into `origin/main`, validated, pushed, and then deleted from the remote as a merged branch.

Next recommended action: no unmerged remote branches remain. Do not revive any deleted branch wholesale; if a rejected idea is still wanted, recreate it as a new focused branch from current `origin/main` and test it normally.
