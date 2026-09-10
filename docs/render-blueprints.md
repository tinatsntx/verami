# Render Blueprint notes

The repository's existing example manifest is `infra/render/render.yaml`. It contains API, web, worker, and cron definitions. It is not a live service inventory.

The historical infrastructure branches proposed a root `render.yaml` and production project exports. The September 10, 2026 consolidation preserved the current manifest instead: the old exports omit newer worker/cron definitions, contain superseded names and environment settings, and include an API start command that no longer exists at the repository root. No root Blueprint was activated by this merge.

When preparing a future Blueprint, use the current workspace entrypoints and compare the proposed changes with the intended live services. Preserve service identities and data resources. Store credentials as environment-managed values rather than copying exported values into Git.

Application auto-deploy and Blueprint configuration synchronization are separate operations. A successful Git push or healthy endpoint alone does not prove a Blueprint was applied.

See [deployment architecture](render.md) for the code entrypoints and health checks.
