FROM node:20-alpine AS base
WORKDIR /usr/src/app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY vendor ./vendor
COPY packages ./packages
COPY apps ./apps

RUN npm install --workspaces --include-workspace-root
RUN npm run build --workspace packages/trait-engine \
 && npm run build --workspace packages/reciprocal-matcher \
 && npm run build --workspace packages/conversational-profiler

WORKDIR /usr/src/app/apps/codex-backend
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /usr/src/app

ENV NODE_ENV=production

COPY --from=base /usr/src/app/node_modules ./node_modules
COPY --from=base /usr/src/app/apps/codex-backend/dist ./dist
COPY --from=base /usr/src/app/apps/codex-backend/package.json ./package.json
COPY --from=base /usr/src/app/apps/codex-backend/prisma ./prisma
COPY --from=base /usr/src/app/packages ./packages

EXPOSE 4000

CMD ["node", "dist/server.js"]
