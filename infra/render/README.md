# Render Blueprint Runbook

This folder stores a documentation-first snapshot of the Render setup. It is intentionally scrubbed of secrets.

## Regenerate the Blueprint

1) Open the Render dashboard and select the Verami workspace.
2) Open the project/environment you want to snapshot.
3) Use the Render UI to export a Blueprint (Infrastructure as Code).
4) Redact secrets and any sensitive values.
5) Save the sanitized file as `infra/render/render.yaml` and update `docs/render.md`.

## Environment Group Scoping

Environment groups are scoped inside the project environment now (Verami - Production -> Production). This means shared env vars live under that project/environment boundary instead of globally across all projects.

## Operational Warnings

- Editing environment groups can redeploy linked services.
- Service-level env vars override env-group vars; deleting service-level vars can change runtime behavior.
- Never commit secrets.
- Never apply this blueprint directly to production without manually setting secrets in Render.
