# Duet + Concierge (MVP Starter)

AI-first dating app with an **AI concierge** front door and **Stake‑to‑Date** escrow to reduce ghosting.
This starter gives you a runnable scaffold: React Native (Expo) client + TypeScript/Express API + SQL migrations + OpenAI + Stripe hooks.

> Defaults: **Pilot city: Dallas**, **Stake: $5**, **Plan: $19/mo with 7‑day trial**. Update in `apps/backend/src/config/defaults.ts`.

## Quick Start

### Prereqs
- Node.js 18+ (recommend 20+)
- npm or pnpm
- Docker (for Postgres + pgvector)
- OpenAI API key, Stripe keys

### 1) Infra: DB up
```bash
cd infra
docker compose up -d
# Postgres at localhost:5432 (user: duet, pass: duet, db: duet)
# Adminer at http://localhost:8080 (System: PostgreSQL, Server: db, User: duet, Password: duet, Database: duet)
psql postgresql://duet:duet@localhost:5432/duet -f migrations/001_init.sql
```

### 2) Backend
```bash
cd apps/backend
cp .env.example .env
# put keys in .env
npm install
npm run dev
# API on http://localhost:4000
```

### 3) Mobile (Expo)
```bash
cd apps/mobile
cp .env.example .env
npm install
npm run start
# Press 'i' for iOS simulator or scan QR with Expo Go
```

### Environment Variables
See `.env.example` in backend and mobile. At minimum set:
- `OPENAI_API_KEY` – ChatGPT main brain
- `STRIPE_SECRET_KEY` – Stripe server key
- `STRIPE_PRICE_MONTHLY` – Price ID for $19/mo
- `DATABASE_URL` – e.g. `postgresql://duet:duet@localhost:5432/duet`

### What’s in here
- **apps/backend** – Express + TypeScript API w/ minimal endpoints: auth, concierge, matches, dates/stakes, feedback
- **apps/mobile** – Expo RN app w/ simple screens (Onboarding, Concierge Chat, Home, Match)
- **packages/shared** – shared types & initial prompt snippets
- **infra** – docker-compose for Postgres + pgvector, SQL migration from the spec

### Next Steps
- Wire real auth (passwordless email magic link or phone OTP)
- Implement full bot‑to‑bot negotiation state & calendar invites
- Connect Stripe Customer + Subscription creation on signup
- Add moderation + safety queue in admin
- Expand the OpenAI tool-calling functions as per PRD

---

_Starter generated 2025-08-08T13:38:51.759383._
