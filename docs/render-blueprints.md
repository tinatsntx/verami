# Render Blueprint Notes

Render Blueprint Instances require a root-level `render.yaml` file in the repository. Render will not discover a blueprint if it only lives under `infra/`.

## Root Blueprint Requirement

- Keep a copy of the sanitized blueprint at repo root: `render.yaml`.
- The root file should match the latest exported blueprint and must not contain secret values.

## Auto Sync Guidance

- Auto Sync should be OFF for production by default.
- Use manual deploys and explicit changes for production to avoid surprise rollouts.

## Secret Handling

- Never commit secrets.
- Blueprint exports must use `envVars` with `sync: false` and no `value` fields.
