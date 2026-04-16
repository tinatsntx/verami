# Runbook: Report Spike

## Trigger

- `Reports in last 7 days` alert enters `watch` or `alert`.
- Moderation queue age or urgent-case count rises faster than operator throughput.

## Immediate actions

1. Open `/admin/ops` and `/admin` -> `Moderation`.
2. Confirm whether the spike is concentrated in one region, one match cohort, or one reason code.
3. If urgent cases are piling up, assign an operator and raise severity on violence, threat, impersonation, or minor-safety cases first.
4. Pause new admits with `/admin` -> `Pilot` if the spike suggests an unsafe launch state.

## Stabilize

1. Review `reportsLast7d`, `openCases`, `urgentCases`, and severity mix.
2. Spot-check recent case events and audit history for duplicate subjects or repeat reporters.
3. If the spike is caused by one message pattern or onboarding lane, restrict or suspend affected users and require re-verification where appropriate.

## Exit criteria

- Urgent queue is assigned.
- New severe cases are triaged inside SLA.
- Launch controls are intentionally left open, paused, or moved to waitlist-only.

## Drill evidence

Record the drill in [docs/production/drill-evidence.md](../production/drill-evidence.md) with queue screenshots, audit ids, and the specific launch-control decision taken.
