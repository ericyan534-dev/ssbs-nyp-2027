FROM node:22.20.0-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
FROM base AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY infrastructure/production/package*.json ./infrastructure/production/
RUN npm --prefix infrastructure/production ci --no-audit --no-fund
COPY . .
RUN infrastructure/production/node_modules/.bin/prisma generate --schema infrastructure/production/prisma/schema.prisma
RUN npm run check && npm run build && npm prune --omit=dev
FROM base
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/.data/media && chown -R node:node /app/.data
USER node
CMD ["node","--experimental-strip-types","apps/api/start.ts"]
