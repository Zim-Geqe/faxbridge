FROM node:22-slim

WORKDIR /app

# Dependencies first for layer caching (dev dependencies are needed: tsx runs the server, vite builds the web app).
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build -w web

RUN mkdir -p /data/blobs /data/received && chown -R node:node /data
USER node

ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "--import", "tsx", "server/src/main.ts"]
