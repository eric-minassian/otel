FROM node:20-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
COPY packages/telemetry-node/package.json packages/telemetry-node/
RUN pnpm install --frozen-lockfile --filter @otel-ref/api...

FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app /app
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/telemetry-node packages/telemetry-node
COPY apps/api apps/api
RUN pnpm --filter @otel-ref/api build

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
EXPOSE 3001
CMD ["node", "--import", "@otel-ref/telemetry-node/register", "apps/api/dist/server.js"]
