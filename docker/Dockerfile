# Production images for the self-hosted deployment (docker/compose.prod.yaml).
# Build context: repository root.

FROM node:24-slim AS base
RUN npm install -g pnpm@11.22.0
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/iot-worker/package.json apps/iot-worker/
COPY apps/fire-runner/package.json apps/fire-runner/
COPY packages/contracts/package.json packages/contracts/
COPY packages/weather/package.json packages/weather/
RUN pnpm install --frozen-lockfile

FROM deps AS source
COPY . .

# API, fire runner, IoT worker and migrations. Workspace packages export
# TypeScript source, so processes run through tsx instead of compiled output.
FROM source AS app
ENV NODE_ENV=production
USER node

FROM source AS web-build
# Public, baked into the bundle at build time.
ARG VITE_MAP_STYLE_URL=
ENV VITE_MAP_STYLE_URL=$VITE_MAP_STYLE_URL
RUN pnpm --filter @spyro/web build

FROM caddy:2.10-alpine AS web
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv
