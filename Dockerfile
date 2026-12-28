FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    CACHE_FILE=/app/data/cache.json

WORKDIR /app

COPY package.json server.mjs ./
COPY src ./src
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 3000

CMD ["node", "server.mjs"]
