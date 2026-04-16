# Phase 2.9 Operator Runbook

This is the single-path operator workflow for a protected Verami release signoff.

## Where to run signoff

Run signoff from `.github/workflows/release-go-no-go.yml`. Do not treat a laptop-only run as the authoritative launch decision.

## What you need before the run

- release commit SHA
- target environment label and tag
- expected launch mode
- protected `RELEASE_SIGNOFF_ADMIN_TOKEN`
- safe non-production `DATABASE_URL`
- any live-suite secrets needed by the protected environment
- named operator and approver ready to perform manual checks

Optional recovery inputs:

- attestation JSON file
- drill evidence JSON file

## Human checks to perform in `/admin/ops`

Before the workflow or during a recovery rerun, complete:

1. Capture named operator and approver attestation.
2. Confirm the exact API and web URLs used.
3. Confirm the expected launch mode and acknowledge the go/no-go criteria.
4. Mark the manual checks:
   - member login + launch gate
   - invite / waitlist path
   - verification status surface
   - privacy export
   - privacy deletion
   - report -> moderation case
   - admin ops visibility
   - worker / cron visibility
   - launch mode visibility + audit trail
5. Record the required drills.
6. Capture protected live health immediately before signoff.

## Workflow steps

1. Open the protected workflow.
2. Enter `release_sha`, `environment_label`, `environment_tag`, `expected_launch_mode`, `verami_web_url`, and `verami_api_url`.
3. Leave `run_activation_if_go=false` unless the run is explicitly approved to activate on success.
4. Start the workflow and wait for:
   - doctor
   - repo-proof
   - preflight
   - go/no-go
   - optional activation
5. Download the uploaded artifact bundle.
6. Check the workflow summary and the final signoff JSON.

## How to re-run after a failure

1. Read the doctor or signoff blocker list.
2. Fix the first concrete blocker.
3. Refresh attestation, drills, and protected health if the previous evidence is stale or tied to the wrong commit.
4. Re-run the protected workflow from the new release commit or the same commit after the operator issue is fixed.

## Decision meanings

- `pilot_go`: the managed runner, protected health, human evidence, and live lane all aligned on the same commit/environment.
- `pilot_go_with_restrictions`: the release can proceed only under explicit cohort limits and heightened watch ownership.
- `no_go`: activation must remain blocked. Capture or refresh evidence, fix blockers, and rerun.
- `freeze`: use the explicit admin freeze control when live posture worsens after activation.

## Artifact checklist

Every run should leave behind:

- doctor JSON
- admin-auth JSON
- repo-proof JSON
- preflight JSON
- attestation JSON used
- drill evidence JSON used
- final signoff JSON
- final signoff Markdown
- workflow summary / console output

## After a real GO

1. Confirm `/admin/ops` shows `launchPosture.status=pilot_go`.
2. If approved, run activation through the same protected path or the explicit admin route.
3. Start the 72-hour watch and record T+1h, T+6h, T+24h, T+48h, and T+72h checkpoints.
