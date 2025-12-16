# ADR 0001: Canonical API for Verami

## Status
Proposed

## Context
- The repo contains multiple backends (`apps/backend`, `apps/codex-backend`, `packages/api`).
- Render blueprint and web env defaults now point at the canonical API host (`https://duet-concierge.onrender.com`), while product docs and OpenAPI references emphasize `packages/api`.
- Maintaining split API surfaces creates drift, duplicated logic, and security gaps.

## Decision
- **Canonical API surface: `packages/api`** will be the single source of truth for Verami production traffic.
- `apps/backend` remains only as a legacy shim until web/mobile clients are fully cut over.

## Consequences
- New features and fixes land in `packages/api` first.
- `apps/backend` should serve only as a compatibility proxy for legacy routes during migration; no new surface area.
- Infra and env defaults must converge on one base URL (packages/api) to prevent split-brain.

## Migration Plan
1) **Client unification**: Point web (and mobile) production builds to one base URL env (`VITE_API_BASE_URL` / `EXPO_PUBLIC_API_URL`) targeting the canonical API host.
2) **Compatibility layer**: Add a thin rewrite/redirect for legacy `/v1/*` calls to their canonical equivalents where needed.
3) **Deprecation**: Emit warnings when clients hit legacy hosts or paths; remove dual-base config once telemetry shows negligible legacy use.
4) **Infra**: Update deployment configs to run `packages/api` as the primary web service; keep `apps/backend` behind a maintenance banner only for transitional routes.
5) **Documentation**: Keep this ADR in `docs/adr/` and update runbooks to reference `packages/api` endpoints and OpenAPI spec.

## Data model convergence (staged)
- Canonical schema: `packages/api/prisma/schema.prisma`.
- Step 1 (this sprint): add enums + hot indexes to legacy schema to align safety/perf without breaking writes.
- Step 2: backfill and align missing fields/models from canonical schema into legacy DB.
- Step 3: cut over reads/writes to canonical API and schema.
- Step 4: remove legacy schema usage after stable cutover and data parity checks.
