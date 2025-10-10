// file: README.md
# Codex Backend

TypeScript/Express backend for Duet Concierge authentication, onboarding, matching, messaging, and realtime notifications.

## Prerequisites
- Node.js 18+
- npm
- Docker (for local Postgres)

## Setup
```bash
npm install
cp .env.example .env
npm run prisma:migrate
npm run prisma:seed
```

## Development
```bash
npm run dev
```
The API listens on `http://localhost:4000`.

## Docker
```bash
docker-compose up --build
```

## Testing
```bash
npm test
```
Ensure a test Postgres instance is available at `postgresql://postgres:postgres@localhost:5432/duet_test?schema=public`, or override `DATABASE_URL`.

## Key Commands
- Migrate: `npm run prisma:migrate`
- Generate Prisma client: `npm run prisma:generate`
- Seed admin user: `npm run prisma:seed`
- Lint: `npm run lint`
- Format: `npm run format`

## API Highlights
- `POST /auth/start-email` — begin passwordless sign-in.
- `POST /auth/verify-email` — complete verification, issues cookies.
- `PATCH /onboarding/intake` — save intake draft (requires verified onboarding).
- `POST /onboarding/submit` — submit intake, transitions to review.
- `POST /admin/users/:id/approve` — admin approval unlocks full access.
- `POST /matches/:userId/like` — like another user, mutual likes create matches.
- `POST /conversations/:id/messages` — send a message (active users only).

Cookies: `access_token`, `refresh_token`, `sid` (`HttpOnly`, `SameSite=Lax`, `Secure` in production).
