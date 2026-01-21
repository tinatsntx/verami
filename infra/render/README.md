# Render Blueprint (Sanitized)

This folder stores a documentation-first snapshot of the Render setup. It is intentionally scrubbed of secrets.

## Regenerate the Blueprint

1) Open the Render dashboard and select the Verami workspace.
2) Open the project/environment you want to snapshot.
3) Use the Render UI to export a Blueprint (Infrastructure as Code).
4) Redact secrets and any sensitive values.
5) Save the sanitized file as `infra/render/render.yaml` and update `docs/render.md`.

## Safety Warnings

- Never commit secrets.
- Never apply this blueprint directly to production without manually setting secrets in Render.
- Treat service names as stable identifiers (renaming can break internal hostnames).

## Staging Workflow (Future Work)

1) Create a new Render workspace or staging project.
2) Apply the blueprint there.
3) Manually set secrets in Render.
4) Validate staging behavior before any production changes.
