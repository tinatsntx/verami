# Runbook: Force Trust Feature To Manual Review Only

## Use when

- Provider health is uncertain.
- Ops needs a temporary hold on automated trust claims.
- The feature should keep supporting review workflows without implying automation.

## Steps

1. Set the relevant `TRUST_MODE_*` value to `manual_review_only`.
2. Restart the backend service.
3. Confirm `/admin` -> `Trust` shows:
   - `mode=manual_review_only`
   - accurate provider configured state
   - healthy or degraded status
4. Review member-facing copy for the impacted flow.

## Exit criteria

- The feature no longer claims automated or vendor-backed guarantees.
- Operators still have a safe manual workflow where applicable.
