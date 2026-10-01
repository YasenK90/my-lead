# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

FROM base AS build
# next build evaluates route modules whose imports (db.ts) read env eagerly;
# runtime config comes from compose — these placeholders only satisfy the build.
ENV DATABASE_URL=postgres://placeholder:placeholder@localhost:5432/placeholder \
  AUTH_SECRET=build-placeholder-secret \
  AUTH_PASSWORD=build-placeholder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY apps/web ./apps/web
COPY package.json pnpm-workspace.yaml ./
RUN pnpm --filter web exec prisma generate \
  && pnpm --filter web build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app ./apps/web/
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["pnpm", "start"]
