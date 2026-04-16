# Release-Grade Sign-Off

Use this flow when deciding whether the current branch is safe to run as a small, reversible Verami pilot.

## 1. Local gate

From repo root:

```bash
npm run release:signoff
```

That command remains the deterministic local/CI gate:

- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run build`
- `npm run test:e2e`
- `npm run test:e2e:live`
- `npm run release:smoke:live`
- `npm run release:smoke:live-ui`

Do not start a pilot signoff until this command passes on the candidate commit.

## 2. Staging signoff artifact

The operator-facing signoff flow is:

```bash
$env:VERAMI_API_URL="https://api.verami.app"
$env:VERAMI_WEB_URL="https://intake.verami.app"
$env:RELEASE_SIGNOFF_ADMIN_TOKEN="<admin bearer token>"
$env:RELEASE_SIGNOFF_REVIEWER="operator name"
$env:RELEASE_SIGNOFF_ENV_LABEL="staging"
$env:RELEASE_SIGNOFF_MIGRATION_VERSION="202604151200_phase2"
npm run release:signoff:staging
```

That command:

1. Runs the release gate commands individually.
2. Pulls `/api/admin/pilot/health` to capture launch readiness, worker health, and cron health.
3. Writes a human-readable Markdown signoff record to `artifacts/release-signoff/` unless `RELEASE_SIGNOFF_OUTPUT` overrides the path.
4. Posts the same signoff payload to `/api/admin/release/signoff` when `RELEASE_SIGNOFF_ADMIN_TOKEN` is present.
5. Fails closed to `no_go` if required proof is missing, live commands fail, or manual checks are not marked `passed`.

## 3. Manual check inputs

Before running `release:signoff:staging`, set these environment variables to record the live trust/privacy checks:

- `RELEASE_CHECK_REPORT_TO_MODERATION=passed|failed|skipped|not_run`
- `RELEASE_CHECK_MODERATION_VISIBLE=passed|failed|skipped|not_run`
- `RELEASE_CHECK_PRIVACY_EXPORT=passed|failed|skipped|not_run`
- `RELEASE_CHECK_DELETION_PATH=passed|failed|skipped|not_run`
- `RELEASE_CHECK_LAUNCH_MODE_CHANGE=passed|failed|skipped|not_run`
- `RELEASE_CHECK_TRUST_MODE_TRUTHFULNESS=passed|failed|skipped|not_run`

If any check is omitted, the script records `not_run` and returns `no_go`.

## 4. Required admin review

Confirm these surfaces before approving a pilot:

- `/admin` -> `Pilot`
- `/admin` -> `Trust`
- `/admin` -> `Moderation`
- `/admin/ops`

Verify:

- the effective launch mode is the intended pilot state
- worker and cron status are visible and not red
- live signoff is recorded against the candidate commit
- trust-sensitive features show truthful modes
- export/deletion backlog is measurable
- report intake is converting into moderation cases

## 5. Failure classification

Treat the signoff as blocked by the first failing lane:

- migration/config: missing or wrong migration version, startup config, or admin token
- HTTP/live smoke: `test:e2e:live`, `release:smoke:live`, or `release:smoke:live-ui`
- worker path: unpublished event backlog, failed events, or stale publisher health
- cron path: stale purge/deletion/KPI refresh state
- trust truthfulness: trust mode or member/admin copy does not match reality
- privacy/reporting: export, deletion, or report-to-case checks not proven

## 6. Evidence to retain

Every release signoff should leave:

- the generated Markdown artifact
- the latest `/api/admin/release/signoff` record
- the operator name and timestamp
- the candidate commit SHA
- environment URLs
- migration version
- live command outcomes
- manual trust/privacy/reporting check outcomes
- the final `pilot_go`, `pilot_go_with_restrictions`, or `no_go` decision
