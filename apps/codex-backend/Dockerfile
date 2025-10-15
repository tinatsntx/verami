FROM node:20-alpine AS base
WORKDIR /usr/src/app

RUN apk add --no-cache openssl1.1-compat

COPY package.json package-lock.json* ./
RUN npm install

COPY . .

RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /usr/src/app

ENV NODE_ENV=production

COPY --from=base /usr/src/app/node_modules ./node_modules
COPY --from=base /usr/src/app/dist ./dist
COPY --from=base /usr/src/app/package.json ./package.json

EXPOSE 4000

CMD ["node", "dist/server.js"]
