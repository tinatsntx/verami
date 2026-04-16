# Runbook: Verification Vendor Outage

## Trigger

- Phone verification, ID / 18+ check, or a related provider dependency is degraded or unavailable.

## Immediate actions

1. Set the affected `TRUST_MODE_*` value to `manual_review_only` or `disabled`.
2. Restart the affected backend service so runtime safety and the trust registry re-evaluate the mode.
3. Confirm `/admin` -> `Trust` reflects the new state.

## Member impact controls

1. Update the safe fallback copy if launch flow expectations need to change.
2. Pause new admits or invites if the outage makes the pilot operationally unsafe.
3. Do not claim automated verification while the provider is degraded.

## Recovery

1. Restore provider credentials or service health.
2. Move the trust mode back only after `/admin` -> `Trust` shows provider configured and healthy.
3. Audit any cases or pending verification sessions that require manual follow-up.

## Drill evidence

Record the outage drill in [docs/production/drill-evidence.md](../production/drill-evidence.md) with:

- trigger used
- launch control or trust-mode action taken
- visible admin state change
- customer-facing effect
- recovery evidence
