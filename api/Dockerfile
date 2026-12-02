# The API as a container image (decision 077). Built and tested only in
# GitHub Actions (the api-docker job); Render still runs it with its own Node
# runtime, so this file doesn't change production.

# ---- Build stage: everything needed to compile ----
# Same Node version as Render's NODE_VERSION (decision 054). An exact tag, so
# a rebuild next month gets the same Node. Changed by hand, together with
# Render's NODE_VERSION and the CI workflow's NODE_VERSION.
FROM node:22.23.5-slim AS build
WORKDIR /app

# Dependencies first, in their own layer: Docker reuses it on the next build
# as long as package.json and the lockfile haven't changed
COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma7.config.ts tsconfig.json ./
COPY src ./src

# The Prisma client is generated, not committed (src/generated is ignored).
# It needs no database: the schema file is enough. Then compile, then remove
# dev dependencies (TypeScript, Jest, the Prisma CLI...) so the final stage
# can copy a production-only node_modules.
# --omit=optional too: @prisma/client lists `prisma` and `typescript` as
# OPTIONAL peer dependencies, so npm marks them (and ~120 packages they pull
# in, ~260 MB) "devOptional", and --omit=dev alone keeps them. Nothing in
# @prisma/client's runtime imports them. The only real optional dependency
# of a production package today is pg-cloudflare (Cloudflare Workers only).
# If a future package needs an optional dependency at runtime, the CI smoke
# step that loads the app inside the container should catch it (decision 077).
RUN npx prisma generate --config prisma7.config.ts \
  && npm run build \
  && npm prune --omit=dev --omit=optional

# ---- Final stage: only what runs in production ----
FROM node:22.23.5-slim
ENV NODE_ENV=production
WORKDIR /app

# Copied as root and left owned by root: the app can read its code but
# can't change it, even if someone finds a way to run code inside it
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

# The node image comes with an unprivileged "node" user. Running as root
# would make any bug that runs code a bug with root rights in the container.
USER node

EXPOSE 4000

# Docker asks /health every 30 s; 3 failures in a row mark the container
# unhealthy. Plain Node (fetch is built in), because the slim image has no
# curl. The first 30 s don't count: pg-boss starts before the API listens.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# node directly, never "npm start" (decision 085): on Render, with
# "npm start", SIGTERM never reached the app, so the graceful shutdown
# (decision 080) never ran; with node directly it does. --import loads
# error monitoring before the app (decision 085). The same command as
# Render's start command and package.json's "start" script.
CMD ["node", "--import", "./dist/instrument.js", "dist/index.js"]
