# ADR 0001: Canonical API for Verami

## Status
Superseded by `docs/production/canonical-backend.md`

## Context
- The repo contains multiple backends (`apps/backend`, `apps/codex-backend`, `packages/api`).
- Render blueprint and web env defaults currently point at `apps/backend` (`duet-api.onrender.com`), while product docs and OpenAPI references emphasize `packages/api`.
- Maintaining split API surfaces creates drift, duplicated logic, and security gaps.

## Decision
- **Canonical API surface: `apps/backend`** is the single source of truth for Verami production member traffic.
- `packages/api` remains legacy-only and should not receive new member-product route families.

## Consequences
- New member-product features and fixes land in `apps/backend`.
- `packages/api` should keep only documented legacy and compatibility routes.
- Infra, docs, and frontend clients should converge on the canonical member backend to prevent split-brain behavior.

## Migration Plan
1) **Client unification**: Point member-authenticated web/mobile flows at the canonical member backend.
2) **Compatibility layer**: Keep only temporary fallback logic while draining legacy traffic.
3) **Deprecation**: Emit warnings when clients hit retired member routes on `packages/api`.
4) **Infra**: Keep `apps/backend` as the primary web service and run workers/cron out of process.
5) **Documentation**: Treat this ADR as historical context only; current guidance lives in `docs/production/`.

## Data model convergence (staged)
- Canonical member schema: `apps/backend/prisma/schema.prisma`.
- `packages/api/prisma/schema.prisma` is not the source of truth for new member-product data model work.
