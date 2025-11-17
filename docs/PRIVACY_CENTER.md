# Privacy Center

This document describes the privacy-facing assets added in Sprint 9.

## Endpoints

| Endpoint | Description |
| --- | --- |
| `GET /privacy/consents/export` | Returns JSON export of the authed user's consent records (type, version, timestamp, region). |
| `POST /privacy/data-deletion` | Records a deletion request with optional context and returns the current status. |
| `GET /privacy/data-deletion` | Fetches the latest deletion request status for the authed user. |
| `GET /legal/biometric-verification-notice` | Serves Markdown notice from `apps/mobile/src/content/legal/biometric_verification_notice.md`. |

## Consent & Threshold History

- `consentVersion` captured on verification session creation.
- Current IDV thresholds: `doc=0.92`, `face=0.85`, `liveness=0.90`.
- Guardrail thresholds: `toxicity=0.7`, `nudge=0.3`.
- Adjustments logged in `/docs/runbooks/threshold-tuning.md`.

## Retention

- Raw biometric captures deleted by `verificationTtlJob` when `ttlExpiresAt` passes.
- Message logs + inbound SMS hashed, stored for 30 days.
- Deletion requests tracked in `data_deletion_requests` with statuses `pending`, `in_review`, `completed`.
