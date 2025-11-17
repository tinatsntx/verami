# Incident Response Playbook

## Detection
- Alerts flow into PagerDuty + Slack `#verami-ops`.
- First responder acknowledges within 5 minutes, classifies severity (SEV1–SEV3), and starts an incident Zoom/Meet.

## Containment
1. Capture current metrics (API p95, queue depth, Twilio status) and pin to the channel.
2. Freeze risky deploys via `npm run kill-switch -- flag=<name>` or manually flip feature flags in the database (see feature-rollback playbook).
3. If PII is at risk, revoke tokens by rotating `JWT_SECRETS`.

## Eradication & Recovery
- Triage logs (all PII redacted) via Stackdriver. Filter by `incidentId`.
- Apply mitigations (scale replicas, disable experiments, drain queues).
- Validate SLOs are green for 10 minutes before closing the incident.

## Communication
- Update `#verami-ops` every 15 minutes.
- Send customer status page entries when SEV1/SEV2 declared.

## Post-incident
- File a retro within 48 hours summarizing timeline, contributing factors, and follow-up tasks.
