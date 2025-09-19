# Duet Concierge Monorepo

AI-first dating app with an **AI concierge** front door and escrow-backed date stakes. This repo now runs as an npm workspace: backend API (Express + TypeScript), Expo mobile client, shared packages, and infra assets.

> Defaults: **Pilot city: Dallas**, **Stake: $5**, **Plan: $19/mo trial**. Override via environment variables validated by `@duet/config`.

## Quick Start

### Prerequisites
- Node.js 20+
- npm 10+
- Docker (for Postgres + pgvector)
- OpenAI + Stripe credentials

### 1. Install dependencies
```bash
npm install
```
This resolves all workspace packages (`apps/*`, `packages/*`).

### 2. Bring up infrastructure
```bash
cd infra
docker compose up -d
psql postgresql://duet:duet@localhost:5432/duet -f migrations/001_init.sql
```
- Postgres: `localhost:5432` (duet/duet)
- Adminer: http://localhost:8080 (server: db)

### 3. Configure environment
Backend expects `.env` (see `apps/backend/.env` for current values). Minimum keys:
```
OPENAI_API_KEY=...
DATABASE_URL=postgresql://duet:duet@localhost:5432/duet
STRIPE_SECRET_KEY=...
STRIPE_PRICE_MONTHLY=price_123
```
Mobile `.env` mirrors `API_URL` pointing to backend.

### 4. Run services
```bash
# Terminal 1 - backend API
npm run dev:backend

# Terminal 2 - mobile client (Expo)
npm run dev:mobile
```
Backend listens on `http://127.0.0.1:4000` by default (configured via env loader). Expo opens the project dashboard for simulators or Expo Go.

### Helpful scripts
| Command | Description |
| --- | --- |
| `npm run build` | Build all workspaces that define a `build` script |
| `npm run typecheck` | Run TypeScript checks across workspaces |
| `npm run lint` | Execute ESLint (placeholder until rules land) |
| `npm run fmt` | Verify Prettier formatting |
| `npm run test` | Aggregate unit test targets (backend wired, more TBD) |
| `npm run db:migrate` | Reserved for Prisma migrations (currently TODO) |
| `npm run db:seed` | Reserved for deterministic seed data (currently TODO) |

## Repository Layout
- `apps/backend`: Express API (now bootstrapped via `createApp`, typed env loader, deterministic match suggestions WIP)
- `apps/mobile`: Expo React Native client
- `packages/config`: Zod-powered environment loader shared across services
- `packages/shared`: Shared types and Zod schemas (intake validators, etc.)
- `infra`: Docker compose + SQL migration seed
- `docs`: Audit and refactor plan (+ future architecture/security/privacy docs)

## Status & Next Steps
- ? Repo-level tooling scaffolding (`eslint`, `prettier`, workspace scripts)
- ? Typed env loader consumed by backend
- ? Intake routes now validate payloads with shared Zod schemas
- ? `/v1/matches/suggestions` returns deterministic candidate reasons/conflicts
- ? Replace LLM-based intake completion with deterministic engine + Prisma persistence
- ? Implement multi-step intake wizard (web) and consent/verification flows
- ? Wire automated tests (Vitest, Supertest, Playwright) and CI

## Troubleshooting
- `npm install` fails with `workspace:` errors ? ensure you are at repo root with npm 10+. Packages now use `file:` spec for local deps.
- Expo cannot reach API ? confirm backend runs on `127.0.0.1` and update `API_URL` for simulators/emulators if needed.
- Stripe/OpenAI missing ? set env vars or the backend will throw at startup (env loader enforces presence soon).

---
Starter scaffold originally generated 2025-08-08. This iteration adds typed env management, validation middleware, and deterministic match scaffolding.