FROM node:20-alpine AS base
WORKDIR /usr/src/app

COPY package.json package-lock.json* tsconfig.json tsconfig.base.json ./
COPY prisma ./prisma
COPY vendor ./vendor
COPY src ./src

RUN npm install
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /usr/src/app

ENV NODE_ENV=production

COPY --from=base /usr/src/app/node_modules ./node_modules
COPY --from=base /usr/src/app/dist ./dist
COPY --from=base /usr/src/app/package.json ./package.json
COPY --from=base /usr/src/app/prisma ./prisma
COPY --from=base /usr/src/app/vendor ./vendor

EXPOSE 4000

CMD ["node", "dist/server.js"]
