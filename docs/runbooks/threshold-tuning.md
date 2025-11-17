# Threshold Tuning Playbook (IDV & Guardrails)

## Inputs
- Metrics: `idv.approve.rate`, `idv.decline.rate`, `idv.retry.rate`, `moderation.block.rate`.
- Sample cases: export via `/privacy/consents/export` for the affected users.

## Procedure
1. Retrieve the current thresholds from environment (`IDV_DOC_THRESHOLD`, `IDV_FACE_THRESHOLD`, `IDV_LIVENESS_THRESHOLD`, `MODERATION_TOXICITY_THRESHOLD`, `MODERATION_NUDGE_THRESHOLD`).
2. Compare the observed false-positive/false-negative rate to targets (IDV <2% false-decline; moderation <3% wrongful nudges).
3. Adjust a single variable at a time (e.g., reduce `IDV_FACE_THRESHOLD` by 0.02) and deploy to staging.
4. Run the acceptance suite for IDV/guardrails and monitor metrics for one hour before applying to prod.
5. Capture adjustments + rationale in `/docs/PRIVACY_CENTER.md#consent-and-threshold-history`.
