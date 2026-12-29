# syntax=docker/dockerfile:1
# Node version: package.json only says ">=20"; 24 is what the team runs. Bump here, in one place.
ARG NODE_VERSION=24.21.0

# ── deps: every dependency (Prisma CLI is a dev dependency) ─────────────────
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# postinstall runs `prisma generate`, which needs the schema that isn't copied yet; it runs in `build`.
RUN npm pkg delete scripts.postinstall && npm ci

# ── build: generate the Prisma client ────────────────────────────────────────
FROM deps AS build
COPY prisma ./prisma
COPY prisma.config.js ./
# prisma.config.js requires DATABASE_URL, but generate never connects: a dummy value is enough.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate

# ── migrate: one-off `prisma migrate deploy` (needs the CLI, so it keeps dev deps) ─
FROM build AS migrate
RUN chown -R node:node /app
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# ── prod-deps: runtime dependencies only ─────────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# The Prisma CLI still lands here (~200 MB): it is an optional peer of @prisma/client, which --omit=dev keeps.
# --omit=optional would remove it but also sharp's native binaries, so it stays.
RUN npm pkg delete scripts.postinstall && npm ci --omit=dev && npm cache clean --force

# ── runtime ─────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# Generated Prisma client (prisma-client-js writes it into node_modules/.prisma)
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --chown=node:node package.json prisma.config.js ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node src ./src
# Local uploads (employee photos; customer documents go to S3 in production). Mounted as a volume.
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 5000
# busybox wget ships with alpine
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/health/live || exit 1
CMD ["node", "src/server.js"]
