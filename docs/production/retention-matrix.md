# Retention Matrix

Defaults come from `apps/backend/src/services/retentionOps.ts` and can be overridden by environment configuration.

| Artifact class | Stored where | Access | Default retention | Purge trigger | Export behavior | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Profile photos | backend storage (`/uploads/profile-photos` or configured object storage) | member + product surfaces | Until user deletes or account is deleted | explicit delete or account deletion | included as member account data references | Product photos, not verification media. |
| Verification selfies | selfie storage | ops/trust flows only | current approved selfie retained; old session media purged after `SELFIE_SESSION_RETENTION_HOURS` (default 24h) | scheduled purge job or account deletion | not exported as raw media | Session artifacts are purged; limited status metadata can remain. |
| Face Check captures | trust media storage | ops/trust flows only | `FACE_CHECK_RETENTION_HOURS` (default 24h) | scheduled purge job or account deletion | raw media excluded; status metadata only | Used for re-verification / duplicate review, not matching. |
| Chemistry photos / scan artifacts | trust media storage | matching pipeline + privacy workflows | `CHEMISTRY_RAW_RETENTION_DAYS` (default 1 day) or sooner if user resets chemistry | scheduled purge job, user reset, or account deletion | raw media excluded; consent and user-relevant summary may appear | Optional internal signal only. |
| ID / 18+ uploads | trust media storage | trust review only | provider/manual-review dependent; purge when the verification flow completes or account deletion runs | provider cleanup, manual cleanup, or account deletion | raw media excluded | Keep copy and operations aligned with the active trust mode. |
| Verification session metadata | database | support, trust, audit | policy retention | explicit retention policy and audit retention windows | member-safe status may be included | Minimal metadata can remain after raw media is removed. |
| Moderation evidence / report metadata | database + linked evidence refs | admin / moderation only | `REPORT_AUDIT_RETENTION_DAYS` (default 365 days) unless policy requires longer | retention policy | internal-only, not member export | Each report is linked to a moderation case and audit trail. |
| Data export bundles | database payload + signed download token | requesting member | `ACCOUNT_DELETION_EXPORT_TTL_DAYS` (default 7 days) | export expiry job | delivered as JSON export | Expired bundles are marked expired and payloads are pruned. |
| Account deletion requests + audit logs | database | admin / audit only | `ACCOUNT_DELETION_AUDIT_RETENTION_DAYS` (default 365 days) | policy retention | status only, not internal audit trail | Deletion uses a grace window before final erase. |
| Launch-control / admin audit | database | admin / ops only | `LAUNCH_AUDIT_RETENTION_DAYS` (default 365 days) | policy retention | not exported | Covers trust-mode and launch-control changes. |

## Operational notes

- Purge runs belong to the cron / worker path, never the HTTP request path.
- The admin retention health view is available at `/api/admin/privacy/retention-health` and summarized in `/admin/ops`.
- `/admin/ops` now also exposes worker backlog, cron freshness, and the latest release signoff recommendation so privacy backlog can be read in launch context.
- Account deletion removes or schedules removal of sensitive artifacts before the user row is erased.
- Raw verification and chemistry media are not part of the member export bundle.
