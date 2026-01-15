FROM node:20-bullseye

WORKDIR /usr/src/app

ENV NODE_ENV=development

COPY . .

RUN npm ci
RUN npx prisma generate --schema apps/backend/prisma/schema.prisma
RUN npm run build --workspace apps/backend

WORKDIR /usr/src/app/apps/backend

ENV NODE_ENV=production

EXPOSE 4000

CMD ["sh", "-c", "npx prisma generate --schema prisma/schema.prisma && npm run start"]
