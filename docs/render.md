# Render deployment architecture

The member-product API runs from `apps/backend`; the intake/member web app runs from `apps/web`. The landing site lives in `landing`. `packages/api` is legacy-only, as documented in [SECURITY.md](../SECURITY.md).

Use the workspace build/start scripts in the current `package.json` files. The API, domain-event worker, and scheduled jobs have separate entrypoints. Preserve the current worker and cron definitions when reviewing deployment configuration.

The public routes checked during the September 10, 2026 branch consolidation were:

| Surface                        | Endpoint                             |
| ------------------------------ | ------------------------------------ |
| Member API deployment identity | `https://api.verami.app/health/meta` |
| Intake web health              | `https://intake.verami.app/health`   |

The API metadata includes `commitSha`; web health alone does not establish the web deployment's commit. Validate CI and deployed commit identity separately from HTTP health.

Historical `infra/render-project-*` and `infra/render-blueprint-instance` branches contain service inventories, domain mappings, and exports. These are historical snapshots, not verified current infrastructure state. Their old service names, plans, environment-group membership, and build paths must not overwrite newer configuration during a Git merge.

Keep secret values in the hosting environment. Historical exports use `sync: false` placeholders and sometimes reference an environment group named `global`; verify actual group membership and service overrides against the intended service before editing infrastructure.

See [Blueprint notes](render-blueprints.md) and the [branch consolidation record](qa/2026-09-10-branch-consolidation.md).
