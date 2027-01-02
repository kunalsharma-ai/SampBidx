# SampBidX: one multi-stage Dockerfile for every service.
#   docker build --target api     -t registry.sampledge.com/samp-bidx/api:1.0.0 .
#   docker build --target web     -t registry.sampledge.com/samp-bidx/web:1.0.0 .
#   docker build --target gateway -t registry.sampledge.com/samp-bidx/gateway:1.0.0 .
#   docker build --target db      -t registry.sampledge.com/samp-bidx/db:1.0.0 .
#
# No "# syntax=" line on purpose: Docker's built-in Dockerfile frontend is used,
# so a build never has to pull docker/dockerfile from Docker Hub first.

# Exact versions, so that an older image in the cache of the build machine is never used.
# Raise them when a security release appears: nginx.org/en/security_advisories.html, nodejs.org, postgresql.org/support/security
ARG NODE_VERSION=22.24.0
ARG NGINX_VERSION=1.30.9
ARG POSTGRES_VERSION=16.16

# ---------- base: Node + pnpm ----------
FROM node:${NODE_VERSION}-alpine AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

# ---------- manifests: only what pnpm needs to resolve dependencies ----------
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json

# ---------- api-build: install api + core dependencies, compile both ----------
FROM manifests AS api-build
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@sampbidx/api..."
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/api apps/api
RUN pnpm --filter @sampbidx/core build \
 && pnpm --filter @sampbidx/api build \
 && rm -rf apps/api/src apps/api/test packages/core/src

# ---------- web-build: install web + core dependencies, build the standalone server ----------
FROM manifests AS web-build
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@sampbidx/web..."
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/web apps/web
# In Docker the gateway sends /api to the API directly; this is only the fallback rewrite target.
ARG API_URL=http://api:4000
ENV API_URL=${API_URL} NEXT_STANDALONE=1
RUN pnpm --filter @sampbidx/core build \
 && pnpm --filter @sampbidx/web build

# ---------- api: NestJS API ----------
FROM base AS api
ENV NODE_ENV=production \
    PORT=4000 \
    BACKUP_DIR=/data/backups
WORKDIR /app
COPY --from=api-build /app ./
RUN mkdir -p /data/backups && chown -R node:node /data
WORKDIR /app/apps/api
COPY docker/api-entrypoint.sh /usr/local/bin/api-entrypoint.sh
RUN chmod 755 /usr/local/bin/api-entrypoint.sh
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/local/bin/api-entrypoint.sh"]
CMD ["node", "dist/main.js"]

# ---------- web: Next.js standalone server ----------
FROM base AS web
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

# ---------- gateway: nginx reverse proxy ----------
FROM nginx:${NGINX_VERSION}-alpine AS gateway
RUN rm -f /etc/nginx/conf.d/default.conf
COPY docker/nginx/nginx.conf /etc/nginx/nginx.conf
COPY docker/nginx/conf.d/ /etc/nginx/conf.d/
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/gateway-health || exit 1

# ---------- db: PostgreSQL, pinned and published under the project registry ----------
FROM postgres:${POSTGRES_VERSION}-alpine AS db
