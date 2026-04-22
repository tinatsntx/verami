# Privacy Center

Verami now exposes member-facing privacy workflows from the dashboard and keeps the sensitive-artifact lifecycle explicit in backend jobs and admin ops.

## Member flows

| Surface | Purpose |
| --- | --- |
| `/dashboard/privacy` | Request a JSON account export and schedule or cancel account deletion. |
| `/settings/privacy` | Review verification consent and the same deletion / export controls from settings. |
| `/privacy` | Public privacy policy. |

## Backend endpoints

| Endpoint | Description |
| --- | --- |
| `GET /v1/account/deletion-requests/current` | Current deletion request state for the authed member. |
| `POST /v1/account/deletion-requests/reauth` | Step-up proof for deletion or export. |
| `POST /v1/account/deletion-requests` | Schedule account deletion after the grace window. |
| `POST /v1/account/deletion-requests/cancel` | Cancel a pending or scheduled deletion request. |
| `GET /v1/account/deletion-export` | Current export job state. |
| `POST /v1/account/deletion-export` | Create a member-safe JSON export. |
| `GET /v1/account/deletion-export/download/:token` | Download a ready export bundle until expiry. |

## Retention and purge

- Raw verification and chemistry media are purged by cron / worker jobs, not in the HTTP request path.
- Expired exports are marked expired and their payloads are pruned.
- Deletion runs remove or schedule removal of sensitive artifacts before the user row is erased.
- See [docs/production/retention-matrix.md](docs/production/retention-matrix.md) for the current artifact matrix.

## Operator visibility

- `/admin/ops` summarizes deletion and export backlog plus purge job freshness.
- `/api/admin/privacy/retention-health` returns the raw retention health payload for operator tooling.
