# Canonical Backend

## Status
- Canonical production member backend: `apps/backend`
- Legacy service retained only for transitional and non-member surfaces: `packages/api`

## Decision
`apps/backend` is the single source of truth for Verami member traffic, member data models, RCFA flows, matching, verification, dashboard surfaces, and production runbooks.

This aligns the codebase with:
- `infra/render/render.yaml`
- the mounted web/member routes in `apps/backend/src/app.ts`
- the richer Prisma domain model in `apps/backend/prisma/schema.prisma`
- the route guardrails already present in `packages/api/src/routes/legacyRouteInventory.ts` and `packages/api/src/routes/retiredMemberRoutes.ts`

## Operating Rules
- Add new member product routes to `apps/backend`.
- Treat `packages/api` as legacy-only unless a route family is explicitly documented below.
- Do not add new split-write or split-read flows between the two backends.
- Web and mobile clients should target the canonical member backend for member-authenticated flows.

## Route Ownership
- `apps/backend`
  - `/v1/auth`
  - `/v1/launch`
  - `/v1/intake`
  - `/v1/matches`
  - `/v1/concierge`
  - `/v1/me`
  - `/v1/rcfa`
  - `/v1/reports`
  - `/v1/safety`
  - `/v1/account`
  - `/v1/verification`
  - `/v1/idv`
  - `/v1/credentials`
  - `/api/identity`
  - `/api/paypal`
  - `/api/stakes`
  - `/api/date-stakes`
  - `/api/admin`

- `packages/api`
  - legacy compatibility endpoints still needed outside the member-product spine
  - explicit 410/guardrail responses for retired member routes
  - route families documented by [`packages/api/src/routes/legacyRouteInventory.ts`](../../packages/api/src/routes/legacyRouteInventory.ts)

## Migration Notes
- RCFA, dashboard, matching, verification, and member action surfaces should not fall back to `packages/api`.
- Any remaining client-side fallback logic should be treated as temporary compatibility code and removed in follow-up slices.
- Infra changes should provision background worker and cron processes next to the canonical backend instead of running business jobs in the HTTP service.
