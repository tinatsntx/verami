# Trust Feature Modes

Phase 2 requires every trust-sensitive feature to run in an explicit production mode, not by inference.

## Modes

| Mode | Meaning |
| --- | --- |
| `vendor_backed` | A production provider is configured and the feature may be presented as provider-backed. |
| `manual_review_only` | The feature can support trust operations, but a human or ops review may still be required. |
| `disabled` | The feature must not be used for member-facing trust decisions. |
| `internal_eval_only` | Internal-only or experimental signal. It must not be presented as a safety or identity guarantee. |

## Current registry

| Feature | Env key | Allowed production modes | Current claim boundary |
| --- | --- | --- | --- |
| Phone verification | `TRUST_MODE_PHONE_VERIFICATION` | `vendor_backed`, `manual_review_only`, `disabled`, `internal_eval_only` | One-time code confirmation only. |
| Selfie review | `TRUST_MODE_SELFIE_REVIEW` | `manual_review_only`, `disabled`, `internal_eval_only` | Photo review may include a human check before trust features unlock. |
| Selfie age gate | `TRUST_MODE_SELFIE_AGE_GATE` | `manual_review_only`, `disabled`, `internal_eval_only` | May trigger an additional 18+ review. Not a diagnosis or guarantee. |
| ID / 18+ check | `TRUST_MODE_ID_AGE_CHECK` | `manual_review_only`, `disabled`, `internal_eval_only` | Additional documentation or review can be required. |
| Face check / duplicate review | `TRUST_MODE_FACE_CHECK` | `manual_review_only`, `disabled`, `internal_eval_only` | Supports re-verification or duplicate review. |
| Chemistry signals | `TRUST_MODE_CHEMISTRY` | `disabled`, `internal_eval_only` | Optional internal matching signal only. Never a verification result. |
| Credential claims | `TRUST_MODE_CREDENTIAL_CLAIMS` | `manual_review_only`, `disabled`, `internal_eval_only` | Claims may be manually reviewed before display. |
| Launch gate / region controls | `TRUST_MODE_LAUNCH_GATE` | `manual_review_only`, `disabled`, `internal_eval_only` | Invite, region, and ops policy controls only. |

## Production rules

- Every `TRUST_MODE_*` key must be set explicitly in production.
- Startup fails closed if a production mode is missing, invalid, or claims `vendor_backed` without the required provider config.
- `selfie_age_gate`, `id_age_check`, `face_check`, and `chemistry` cannot truthfully run as `vendor_backed` with the current internal implementations.
- Member-facing copy must match the active mode. If a feature is `manual_review_only` or `internal_eval_only`, the UI must not imply automated guarantees.

## Operator surfaces

- Admin truth table: `/admin` -> `Trust`
- Ops health summary: `/admin/ops`
- Pilot launch state and launch-control audit: `/admin` -> `Pilot`
- Backend source of truth: `apps/backend/src/services/trustRegistry.ts`
