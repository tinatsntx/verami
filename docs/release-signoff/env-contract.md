# Phase 2.9 Environment Contract

`npm run release:doctor` is the first gate for the Phase 2.9 release lane. It must fail before any ambiguous live call when the runtime, environment, or protected admin auth contract is wrong.

## Required workflow inputs

The protected workflow `.github/workflows/release-go-no-go.yml` requires:

- `release_sha`
- `environment_label`
- `environment_tag`
- `expected_launch_mode`
- `verami_web_url`
- `verami_api_url`
- `run_activation_if_go`

Optional evidence inputs:

- `attestation_json_path`
- `attestation_json`
- `drills_json_path`
- `drills_json`

## Required environment variables

`release:doctor`, `release:preflight:live`, and `release:go-no-go` require:

- `VERAMI_API_URL`
- `VERAMI_WEB_URL`
- `RELEASE_SIGNOFF_ADMIN_TOKEN`
- `RELEASE_SIGNOFF_ENV_LABEL`
- `RELEASE_SIGNOFF_ENV_TAG`
- `RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE`
- `RELEASE_SIGNOFF_CONFIRM_LIVE=live_signoff_acknowledged`
- `RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE=non_production_database_confirmed`
- `DATABASE_URL`

Optional file-backed evidence variables:

- `RELEASE_SIGNOFF_ATTESTATION_FILE`
- `RELEASE_SIGNOFF_DRILL_EVIDENCE_FILE`

## Runtime contract

The release lane is pinned to:

- Node `20.19.x`
- npm `10.x`

`.nvmrc` and `.node-version` both pin the same runtime. Any other runtime is a doctor failure.

## URL contract

`release:doctor` and `release:preflight:live` require:

- HTTPS URLs only
- no `localhost`, `127.0.0.1`, or `0.0.0.0`
- `VERAMI_API_URL` must authenticate to protected admin endpoints with the admin token

## Protected admin auth contract

The admin token must succeed against:

- `/api/admin/pilot/health`
- `/api/admin/release/attestation/latest`
- `/api/admin/release/drills`
- `/api/admin/release/health/latest`
- `/api/admin/release/evidence`

The diagnostics must distinguish:

- bad token
- wrong environment URL
- auth OK but protected health red
- endpoint shape mismatch
- network failure

## Database safety contract

`DATABASE_URL` is required when DB-backed checks are part of the lane. It must point at a safe non-production database. `release:doctor` warns when the URL does not look obviously non-production and `release:preflight:live` fails closed unless the explicit non-production confirmation token is present.

## Evidence contract

Attestation and drill evidence must be:

- valid JSON
- structurally valid against the Phase 2.9 schemas
- tied to the same commit SHA, environment label, and environment tag
- fresh enough for the current signoff window

Example inputs:

- [release-signoff-attestation.example.json](/Users/mstin/code/duet-concierge/docs/production/release-signoff-attestation.example.json)
- [drill-evidence.example.json](/Users/mstin/code/duet-concierge/docs/production/drill-evidence.example.json)
