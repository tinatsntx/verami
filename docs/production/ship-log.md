# Ship Log

## 2026-04-15
- Declared `apps/backend` as the canonical production member backend and documented route ownership.
- Moved scheduled business jobs off the HTTP server path into dedicated `worker` and `cron` entrypoints.
- Added production startup assertions for unsafe auth bypasses, weak secrets, missing CORS/webhook config, and stub-backed trust features.
- Added explicit feature-flag gating for RCFA-adjacent trust surfaces:
  - `ID_AGE_CHECK_ENABLED`
  - `SELFIE_AGE_GATE_ENABLED`
  - `FACE_CHECK_ENABLED`
  - `CHEMISTRY_ENABLED`
- Removed stale security middleware TODO drift and aligned the backend E2E workspace script with the repo Playwright suite.
- Pointed the RCFA web client to the canonical member backend instead of primary/legacy fallback hopping.
- Added targeted route throttles for concierge generation and report submission.
- Removed member-facing numeric match scoring and score-component UI so matching stays explanation- and vector-based.
- Replaced remaining production-facing "coming soon" copy with current-state messaging for membership, chemistry mobile flow, concierge placeholders, and intake media upload.
- Added an explicit trust registry with admin and ops visibility so production modes are `vendor_backed`, `manual_review_only`, `disabled`, or `internal_eval_only`.
- Turned member reports into moderation cases with severity, status, assignee, event history, and admin audit.
- Added retention job tracking, sensitive-artifact purge paths, export expiry pruning, and deletion-time artifact cleanup.
- Added pilot-health and launch-control admin surfaces for region enablement, admit pause, invite pause, cohort caps, and fallback messaging.
- Expanded CI-safe browser coverage for admin ops health and dashboard privacy request flows.
