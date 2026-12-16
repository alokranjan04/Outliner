# syntax=docker/dockerfile:1

# ---- Build the static web app ------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

# Install dependencies first so this layer is cached until manifests change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
COPY packages/storage/package.json packages/storage/
COPY packages/search/package.json packages/search/
COPY packages/files/package.json packages/files/
RUN corepack pnpm install --frozen-lockfile

COPY apps ./apps
COPY packages ./packages
RUN corepack pnpm --filter @outliner/web build

# ---- Serve it with nginx (non-root, port 8080 for Cloud Run) ----------------
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
