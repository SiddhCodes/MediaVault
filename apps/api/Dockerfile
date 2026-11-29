# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS builder
WORKDIR /app

RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/edge-worker/package.json ./apps/edge-worker/
COPY apps/studio/package.json ./apps/studio/
COPY packages/node-sdk/package.json ./packages/node-sdk/
COPY packages/react-sdk/package.json ./packages/react-sdk/

RUN pnpm install --frozen-lockfile

COPY apps/api ./apps/api

RUN pnpm --filter @mediavault/api build
RUN pnpm deploy --filter @mediavault/api --prod /prod/api

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000

COPY --from=builder --chown=node:node /prod/api ./
COPY --from=builder --chown=node:node /app/apps/api/dist ./dist

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
