FROM node:22-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json ./
COPY services/api/package.json ./services/api/
COPY apps/web/package.json ./apps/web/
RUN npm install --workspace=services/api --include-workspace-root=false

FROM base AS runner
ENV NODE_ENV=production
RUN addgroup -S fincore && adduser -S fincore -G fincore
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY services/api ./services/api
COPY docs/api ./docs/api
RUN chown -R fincore:fincore /app
USER fincore
WORKDIR /app/services/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/health || exit 1
CMD ["npx", "tsx", "src/server.ts"]
