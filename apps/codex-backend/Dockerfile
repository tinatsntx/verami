FROM node:20-alpine AS base
WORKDIR /usr/src/app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY vendor ./vendor
COPY packages ./packages
COPY apps ./apps

RUN npm install --workspaces --include-workspace-root

WORKDIR /usr/src/app/apps/codex-backend
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /usr/src/app

ENV NODE_ENV=production

COPY --from=base /usr/src/app/node_modules ./node_modules
COPY --from=base /usr/src/app/apps/codex-backend/dist ./dist
COPY --from=base /usr/src/app/apps/codex-backend/package.json ./package.json
COPY --from=base /usr/src/app/apps/codex-backend/prisma ./prisma

EXPOSE 4000

CMD ["node", "dist/server.js"]
