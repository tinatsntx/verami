FROM node:20-bullseye

WORKDIR /usr/src/app

ENV NODE_ENV=development

COPY . .

RUN npm ci
RUN npm run build --workspace apps/backend
RUN npm prune --omit=dev

WORKDIR /usr/src/app/apps/backend

ENV NODE_ENV=production

EXPOSE 4000

CMD ["npm", "run", "start"]
