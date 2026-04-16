# Phase 2.10 Operator Runbook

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

Dry-run-only recovery inputs:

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

1. Open `.github/workflows/release-go-no-go.yml`.
2. Enter `release_sha`, `environment_label`, `environment_tag`, `expected_launch_mode`, `verami_web_url`, and `verami_api_url`.
3. For a safe proving run, set `dry_run=true` and provide example or recovery JSON only if backend-captured evidence is unavailable.
4. For a real authoritative run, set `dry_run=false` and ensure the operator / approver have already captured fresh attestation, drills, and protected live health in `/admin/ops`.
5. Leave `run_activation_if_go=false` unless the run is explicitly approved to activate on success.
6. Start the workflow and wait for:
   - doctor
   - attestation validation
   - drills validation
   - repo-proof
   - preflight
   - go/no-go
   - optional activation
7. Download the uploaded artifact bundle.
8. Check the workflow summary, final signoff JSON, decision summary Markdown, and blocker ledger.

## How to re-run after a failure

1. Read the doctor or signoff blocker list.
2. Fix the first concrete blocker.
3. Refresh attestation, drills, and protected health if the previous evidence is stale or tied to the wrong commit.
4. Re-run the protected workflow from the new release commit or the same commit after the operator issue is fixed.

## Decision meanings

- `pilot_go`: the managed runner, protected health, human evidence, and live lane all aligned on the same commit/environment.
- `awaiting_operator_dispatch`: the dry-run path or managed packet is valid, but the real protected live run still needs human/operator dispatch and approval.
- `no_go/freeze`: activation must remain blocked. Capture or refresh evidence, fix blockers, and rerun.
- `freeze`: use the explicit admin freeze control when live posture worsens after activation.

## Artifact checklist

Every run should leave behind:

- doctor JSON
- admin-auth JSON
- repo-proof JSON
- preflight JSON
- protected health capture metadata
- attestation validation JSON
- drills validation JSON
- attestation JSON used
- drill evidence JSON used
- final signoff JSON
- final signoff Markdown
- workflow metadata JSON
- workflow summary / console output

## After a real GO

1. Confirm `/admin/ops` shows `launchPosture.status=pilot_go`, `launchPosture.authoritativeOutcome=pilot_go`, and `launchPosture.dryRun=false`.
2. If approved, run activation through the same protected path or the explicit admin route.
3. Start the 72-hour watch and record T+1h, T+6h, T+24h, T+48h, and T+72h checkpoints.
