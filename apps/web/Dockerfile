FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY apps/web/package.json ./apps/web/
COPY services/api/package.json ./services/api/
RUN npm install --workspace=apps/web --include-workspace-root=false
COPY apps/web ./apps/web
WORKDIR /app/apps/web
RUN npm run build

FROM node:22-alpine AS runner
ENV NODE_ENV=production
RUN addgroup -S nextjs && adduser -S nextjs -G nextjs
WORKDIR /app
COPY --from=builder /app/apps/web ./
COPY --from=builder /app/node_modules ./node_modules
RUN chown -R nextjs:nextjs /app
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ || exit 1
CMD ["npx", "next", "start", "-p", "3000"]
