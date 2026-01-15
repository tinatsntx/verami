FROM node:20-bullseye

WORKDIR /usr/src/app

ENV NODE_ENV=production

COPY . .

RUN npm ci
RUN npm run build --workspace apps/backend

WORKDIR /usr/src/app/apps/backend

EXPOSE 4000

CMD ["npm", "run", "start"]
