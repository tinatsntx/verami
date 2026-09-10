# Branch consolidation - September 10, 2026

Scope: integrate all 16 local branches other than `main` and all remote heads into `main`, preserving history and current product safeguards. At inventory time GitHub had only `main`, no open pull requests, and head `13d6261f468777691f8eb66113cbfed777368375`. The local checkout was 36 commits behind and was fast-forwarded first.

## Branch decisions

| Branch or group                                         | Integration decision                                                                                                                                                                                                                |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codex/astra-migration`                                 | Already an ancestor of remote `main`.                                                                                                                                                                                               |
| `codex/fix-mobile-height`                               | Already an ancestor of remote `main`.                                                                                                                                                                                               |
| `security/daybreak-blue-verami-2026-08-27`              | Already an ancestor of remote `main`.                                                                                                                                                                                               |
| `improve-test-require-csrf-11482147103302387805`        | PR #38 was squash-merged; identical test content. Original history merged in `a890caf`.                                                                                                                                             |
| `jules-require-recent-reauth-tests-1199646556655962078` | PR #44 was squash-merged; identical test content. Original history merged in `a890caf`.                                                                                                                                             |
| `jules-9926166191060713315-eaef5535`                    | PR #47 was squash-merged; identical test content. Original history merged in `a890caf`.                                                                                                                                             |
| `jules-13828589865620900081-4d8c43a9`                   | PR #48 was squash-merged; identical test content. Original history merged in `a890caf`.                                                                                                                                             |
| `codex/sprint-10-render-config`                         | Included through sprint 14. Preserve current API host resolution and deployment configuration.                                                                                                                                      |
| `codex/sprint-11-intake-smoke-tests`                    | Included through sprint 14. Current email, public-route, and browser tests cover the evolved intake; preserve current `/me` routing and CI setup.                                                                                   |
| `codex/sprint-12-paypal-webhooks`                       | Included through sprint 14. Integrate envelope validation and missing webhook-ID handling with current membership processing and targeted tests.                                                                                    |
| `codex/sprint-13-selfie-backfill`                       | Included through sprint 14. Adapt ownership checks to byte previews and current storage providers; add paged, counts-only dry runs and conditional updates.                                                                         |
| `codex/sprint-14-enum-migration-safety`                 | Merge `3f0736f`. Keep the applied migration unchanged: its existing CASE casts already normalize old values. Add a read-only legacy status preflight using the existing Prisma client.                                              |
| `infra/render-project-blueprint`                        | Reconcile history with current deployment configuration retained. Old project exports are historical snapshots. Useful documentation is consolidated into `docs/render.md`.                                                         |
| `infra/render-project-envgroup`                         | Included through `infra/render-blueprint-instance`; retain existing configuration and document the historical environment-group context.                                                                                            |
| `infra/render-blueprint-instance`                       | Reconcile history without reactivating an obsolete root Blueprint or replacing current workers, crons, service identities, or settings.                                                                                             |
| `jules-6302060505935835099-aa42dd44`                    | Closed PR #27. Its intended helmet/global limiter already exists. Preserve the current implementation, parallel/batched processing, dependency versions, and test suites instead of replaying old test deletions and build changes. |

The final reconciliation merge deliberately retains the current source tree for the three independent infrastructure/closed-PR heads, with the reviewed documentation above added. This records disposition of superseded proposals; it does not claim that every historical patch was applied verbatim. Branch refs and the detached worktree are retained.

## Verification

- Node 20.19.4 / npm 10.9.9; `npm run bootstrap` passed.
- `npm run lint` and `npm run typecheck` passed.
- `npm run test`: 1,289 tests passed across workspaces. Backend database suites and one legacy API test were skipped locally. Local verification used an explicitly unavailable loopback test database; no production database was used.
- Package builds passed. The backend strict build initially identified imported JSON/Prisma and pagination typing issues; after correction, `npm run build:apps` passed for backend and web.
- Final focused verification: 29 tests passed, covering PayPal validation, selfie storage/backfill, and admin preview ownership including refusal of direct-URL fallback after invalid keys.
- The helper CLIs were exercised against the unavailable loopback database and reported sanitized failures. No backfill was applied. The historical preflight's unavailable `pg` dependency was replaced with the repository's existing Prisma client.
- Applied migration content is byte-equivalent under Git hashing. Current web, dependency lockfile, CI configuration, and deployment manifest were preserved.

After publication, verify every branch tip is an ancestor of remote `main`, exact remote/local SHA equality, completed CI (including its disposable Postgres and browser suites), and live API commit metadata. CI and deployment are separate checks.
