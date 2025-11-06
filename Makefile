install:
	npm install

dev-api:
	npm run dev --workspace packages/api

lint:
	npm run lint

typecheck:
	npm run typecheck

test:
	npm run test --workspaces --if-present

db-migrate:
	npm run db:migrate --workspace packages/api

.PHONY: install dev-api lint typecheck test db-migrate
